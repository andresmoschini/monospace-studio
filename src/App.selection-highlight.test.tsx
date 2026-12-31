import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { clickDiagramCell, panViewportByWheel } from "./test/support/stage-hit-test.ts";

vi.mock("./canvas/measure.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas/measure.ts")>();
  return {
    ...actual,
    measureCellMetrics: (_probeEl: HTMLElement, zoomScale: number) => ({
      charWidth: 10 * zoomScale,
      lineHeight: 20 * zoomScale,
    }),
  };
});

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
}

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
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
      const localRow = row - window.y;
      const localCol = column - window.x;
      const cells = owners[localRow];
      if (cells !== undefined && localCol >= 0 && localCol < window.width) {
        cells[localCol] = id;
      }
    }
    return owners;
  };
}

function renderLinesAtOrigin(window: WindowRect, lines: string[]): string {
  const rows = Array.from({ length: window.height }, () => " ".repeat(window.width));
  for (let rowIndex = 0; rowIndex < lines.length; rowIndex += 1) {
    const localRow = rowIndex - window.y;
    if (localRow < 0 || localRow >= window.height) {
      continue;
    }
    const chars = Array.from(rows[localRow] ?? "");
    const source = lines[rowIndex] ?? "";
    for (let colIndex = 0; colIndex < source.length; colIndex += 1) {
      const localCol = colIndex - window.x;
      if (localCol >= 0 && localCol < window.width) {
        chars[localCol] = source[colIndex] ?? " ";
      }
    }
    rows[localRow] = chars.join("");
  }
  return rows.join("\n");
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
      renderText: (window) => renderLinesAtOrigin(window, ["AB..", "CD.."]),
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
      const assignments: [number, number, number][] = [];
      if (phase === "initial" || phase === "redo") {
        assignments.push([0, 0, 1], [0, 1, 1]);
      }
      if (phase === "initial" || phase === "moved" || phase === "undo") {
        assignments.push([0, 4, 2], [0, 5, 2]);
      }
      if (phase === "moved") {
        assignments.push([0, 1, 1], [0, 2, 1]);
      }
      return ownersWith(assignments)(window);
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
      renderText: (window) => renderLinesAtOrigin(window, [textForPhase()]),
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

    fireEvent.keyDown(window, { key: "ArrowRight" });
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

  it("0016-A3: panning away removes the highlight and panning back restores it", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      footprint: () => ({ min: { x: 0, y: 0 }, max: { x: 199, y: 99 } }),
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 1],
      ]),
      renderText: (window) => renderLinesAtOrigin(window, ["AB"]),
    });
    const { container } = render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(marks()).toEqual(["AB"]);

    const viewport = container.querySelector("main.canvas-viewport");
    if (!(viewport instanceof HTMLElement)) {
      throw new Error("canvas viewport not found");
    }
    act(() => {
      panViewportByWheel(viewport, 500, 300);
    });
    expect(marks()).toEqual([]);

    act(() => {
      panViewportByWheel(viewport, -500, -300);
    });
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
      renderText: (window) => renderLinesAtOrigin(window, [cleared ? "" : "AB"]),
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

    fireEvent.click(screen.getByRole("button", { name: "New" }));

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
      renderText: (window) => renderLinesAtOrigin(window, ["AB"]),
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import" || command.kind === "batch"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({
      description: JSON.parse(validCandidate()) as Description,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => renderLinesAtOrigin(window, ["Login"]),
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
      renderText: (window) => renderLinesAtOrigin(window, ["AB"]),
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
