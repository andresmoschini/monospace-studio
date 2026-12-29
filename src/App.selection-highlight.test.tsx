import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";

const mock = vi.hoisted(() => ({
  viewport: {
    width: 1000,
    height: 600,
    paddingX: 20,
    paddingY: 20,
    rulerWidth: 40,
    rulerHeight: 30,
  },
}));

vi.mock("./canvas/measure.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas/measure.ts")>();
  return {
    ...actual,
    measureViewport: (input: { showGrid: boolean; zoomScale: number }) => ({
      viewportWidth: mock.viewport.width,
      viewportHeight: mock.viewport.height,
      charWidth: 10 * input.zoomScale,
      lineHeight: 20 * input.zoomScale,
      paddingX: mock.viewport.paddingX,
      paddingY: mock.viewport.paddingY,
      rulerHeight: input.showGrid ? mock.viewport.rulerHeight : 0,
      rootFontSize: 16,
    }),
  };
});

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

let rafCallbacks: Map<number, FrameRequestCallback>;
let nextRafId: number;

function installAnimationFrame(): void {
  rafCallbacks = new Map();
  nextRafId = 1;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextRafId;
    nextRafId += 1;
    rafCallbacks.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    rafCallbacks.delete(id);
  });
}

function flushFrames(): void {
  const callbacks = Array.from(rafCallbacks.values());
  rafCallbacks.clear();
  act(() => {
    for (const callback of callbacks) {
      callback(0);
    }
  });
}

beforeEach(() => {
  installAnimationFrame();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function clickCell(row: number, column: number): void {
  const pre = screen.getByTestId("diagram-output");
  const rect = {
    x: 100,
    y: 100,
    left: 100,
    top: 100,
    width: 1000,
    height: 600,
    right: 1100,
    bottom: 700,
    toJSON: () => ({}),
  } as unknown as DOMRect;
  Object.defineProperty(pre, "getBoundingClientRect", { configurable: true, value: () => rect });
  fireEvent.click(pre, { clientX: 100 + column * 10 + 4, clientY: 100 + row * 20 + 9 });
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function marks(): string[] {
  return Array.from(
    screen.getByTestId("diagram-output").querySelectorAll("mark.diagram-selection"),
    (mark) => mark.textContent ?? "",
  );
}

function emptyGrid(window: WindowRect): (number | null)[][] {
  return Array.from({ length: window.height }, () =>
    Array.from({ length: window.width }, () => null),
  );
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners = emptyGrid(window);
    for (const [row, column, id] of assignments) {
      const cells = owners[row];
      if (cells !== undefined) {
        cells[column] = id;
      }
    }
    return owners;
  };
}

const TWO_BOXES: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 8, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

function validCandidate(): string {
  return JSON.stringify({
    next_id: 2,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 0, y: 0 },
        size: { width: 16, height: 3 },
        stroke: "light",
        text: "Login",
      },
    ],
  });
}

function openJsonFile(contents: string): void {
  const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  const file = new File([contents], "diagram.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
}

describe("App selection highlight (spec 0016)", () => {
  it("0016-A1 0016-A5: selecting highlights owned cells without changing text and unowned clicks clear it", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 1],
        [1, 0, 1],
        [1, 1, 1],
      ]),
      renderText: (window) =>
        ["AB..", "CD.."].map((line) => line.padEnd(window.width, " ")).join("\n"),
    });
    render(<App openSession={() => fake} />);
    const before = pictureText();
    expect(marks()).toEqual([]);

    clickCell(0, 0);

    expect(selectedText()).toBe("Selected shape: 1");
    expect(marks()).toEqual(["AB", "CD"]);
    expect(pictureText()).toBe(before);

    clickCell(0, 5);

    expect(selectedText()).toBe("No shape selected");
    expect(marks()).toEqual([]);
  });

  it("0016-A2: move, undo and redo update the highlight and clearing selection removes it", () => {
    let phase = "initial";
    let undoCount = 0;
    const ownersForPhase = (window: WindowRect): (number | null)[][] => {
      const owners = emptyGrid(window);
      const row = owners[0];
      if (row === undefined) {
        return owners;
      }
      if (phase === "initial" || phase === "redo") {
        row[0] = 1;
        row[1] = 1;
      }
      if (phase === "initial" || phase === "moved" || phase === "undo") {
        row[4] = 2;
        row[5] = 2;
      }
      if (phase === "moved") {
        row[1] = 1;
        row[2] = 1;
      }
      return owners;
    };
    const textForPhase = (): string => {
      if (phase === "initial") return "AB..CD";
      if (phase === "moved") return ".XY.CD";
      if (phase === "undo") return "....CD";
      if (phase === "redo") return "AB....";
      return "......";
    };
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersForPhase,
      renderText: (window) => textForPhase().padEnd(window.width, " "),
      canUndo: true,
      canRedo: true,
      onPerform: (command) => {
        if (command.kind === "move") {
          phase = "moved";
          return { kind: "applied", affected: 1 };
        }
        return { kind: "noop" };
      },
      onUndo: () => {
        undoCount += 1;
        if (undoCount === 1) {
          phase = "undo";
          return 2;
        }
        phase = "cleared";
        return null;
      },
      onRedo: () => {
        phase = "redo";
        return 1;
      },
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    expect(marks()).toEqual(["AB"]);

    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    expect(marks()).toEqual(["XY"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(selectedText()).toBe("Selected shape: 2");
    expect(marks()).toEqual(["CD"]);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(selectedText()).toBe("Selected shape: 1");
    expect(marks()).toEqual(["AB"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(selectedText()).toBe("No shape selected");
    expect(marks()).toEqual([]);
  });

  it("0016-A3: scrolling away removes the highlight and scrolling back restores it", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      footprint: () => ({ min: { x: 0, y: 0 }, max: { x: 199, y: 99 } }),
      owners: (window) => {
        const owners = emptyGrid(window);
        if (window.x === 0 && window.y === 0) {
          const row = owners[0];
          if (row !== undefined) {
            row[0] = 1;
            row[1] = 1;
          }
        }
        return owners;
      },
      renderText: (window) => {
        const lines = Array.from({ length: window.height }, () => " ".repeat(window.width));
        if (window.x === 0 && window.y === 0) {
          lines[0] = "AB" + " ".repeat(Math.max(0, window.width - 2));
        }
        return lines.join("\n");
      },
    });
    const { container } = render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(marks()).toEqual(["AB"]);

    const viewport = container.querySelector("main.canvas-viewport");
    if (viewport === null) {
      throw new Error("canvas viewport not found");
    }
    viewport.scrollLeft = 10 * 10;
    viewport.scrollTop = 5 * 20;
    fireEvent.scroll(viewport);
    flushFrames();
    expect(marks()).toEqual([]);

    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
    fireEvent.scroll(viewport);
    flushFrames();
    expect(marks()).toEqual(["AB"]);
  });

  it("0016-A4: clearing the canvas clears the highlight with the selection", () => {
    let cleared = false;
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: (window) => {
        if (cleared) return emptyGrid(window);
        return ownersWith([
          [0, 0, 1],
          [0, 1, 1],
        ])(window);
      },
      renderText: (window) => (cleared ? "" : "AB").padEnd(window.width, " "),
      canUndo: true,
      onPerform: (command) => {
        if (command.kind === "clear") {
          cleared = true;
          return { kind: "applied", affected: "whole" };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(marks()).toEqual(["AB"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));

    expect(selectedText()).toBe("No shape selected");
    expect(marks()).toEqual([]);
  });

  it("0016-A4: generating into the canvas clears the highlight with the selection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidate: validCandidate(),
            telemetry: {
              model: "test-model",
              latencyMs: 123,
              tokensPerSec: 45,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const initial = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 1],
      ]),
      renderText: (window) => "AB".padEnd(window.width, " "),
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import" || command.kind === "batch"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({
      description: JSON.parse(validCandidate()) as Description,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => "Login".padEnd(window.width, " "),
    });
    const queue: FakeSession[] = [initial, candidate];
    const { container } = render(<App openSession={() => queue.shift() ?? new FakeSession()} />);
    clickCell(0, 0);
    expect(marks()).toEqual(["AB"]);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    const form = container.querySelector("form.prompt-bar");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    expect(selectedText()).toBe("No shape selected");
    expect(marks()).toEqual([]);
  });

  it("0016-A4: replacing the session by opening a file clears the highlight with the selection", async () => {
    const initial = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 1],
      ]),
      renderText: (window) => "AB".padEnd(window.width, " "),
    });
    const replacement = new FakeSession({
      description: { next_id: 1, shapes: [] },
      renderText: () => "",
    });
    let opens = 0;
    const openSession: OpenSession = () => {
      opens += 1;
      return opens === 1 ? initial : replacement;
    };
    render(<App openSession={openSession} />);
    clickCell(0, 0);
    expect(marks()).toEqual(["AB"]);

    openJsonFile(JSON.stringify({ next_id: 1, shapes: [] }));

    await waitFor(() => {
      expect(selectedText()).toBe("No shape selected");
    });
    expect(marks()).toEqual([]);
  });
});
