import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// jsdom has no layout: the <pre> rect is stubbed at (100, 100) with zero
// padding, and the measured metrics fall back to a 16px font, so cell
// (row, column) is clicked inside its first-cell bounds.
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

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name });
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function moveButtons(): HTMLElement[] {
  return [
    screen.getByRole("button", { name: "Move up" }),
    screen.getByRole("button", { name: "Move down" }),
    screen.getByRole("button", { name: "Move left" }),
    screen.getByRole("button", { name: "Move right" }),
  ];
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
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

async function generateDiagram(container: HTMLElement): Promise<void> {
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
}

describe("App selection and editing (spec 0008)", () => {
  it("0008-A1: clicking an owned cell selects its shape and displays its id; an unowned cell clears it", () => {
    render(<App openSession={openSampleSession} />);

    expect(selectedText()).toBe("No shape selected");

    // The initial drawing's first box owns cell (0, 0).
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    // Cell (0, 10) belongs to no shape in the initial drawing.
    clickCell(0, 10);
    expect(selectedText()).toBe("No shape selected");
  });

  it("0008-A2: the four direction controls are disabled with no selection and enabled with one", () => {
    render(<App openSession={openSampleSession} />);

    for (const button of moveButtons()) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
    clickCell(0, 0);
    for (const button of moveButtons()) {
      expect(button.hasAttribute("disabled")).toBe(false);
    }
    clickCell(0, 10);
    for (const button of moveButtons()) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
  });

  it("0008-A3: moving updates the rendered picture through session.perform", () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    const original = pictureText();

    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));

    expect(performSpy).toHaveBeenCalledWith({ kind: "move", id: 1, by: { dx: 1, dy: 0 } });
    expect(pictureText()).not.toBe(original);
    expect(selectedText()).toBe("Selected shape: 1");
  });

  it("0008-A3: the four direction controls dispatch one-cell moves in their cardinal direction", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      onPerform: (command) =>
        command.kind === "move" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Move up" }));
    fireEvent.click(screen.getByRole("button", { name: "Move down" }));
    fireEvent.click(screen.getByRole("button", { name: "Move left" }));
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));

    expect(fake.commands).toEqual([
      { kind: "move", id: 1, by: { dx: 0, dy: -1 } },
      { kind: "move", id: 1, by: { dx: 0, dy: 1 } },
      { kind: "move", id: 1, by: { dx: -1, dy: 0 } },
      { kind: "move", id: 1, by: { dx: 1, dy: 0 } },
    ]);
    expect(selectedText()).toBe("Selected shape: 1");
  });

  it("0008-A4 0008-A5: a null perform is a no-op and availability follows canUndo/canRedo exactly", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);

    clickCell(0, 0);
    const before = pictureText();
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));

    expect(fake.commands).toEqual([{ kind: "move", id: 1, by: { dx: 1, dy: 0 } }]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);
  });

  it("0008-A6: a throwing move shows the error as an alert and leaves the picture and selection unchanged", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      onPerform: () => {
        throw new Error("move refused for test");
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    const before = pictureText();
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));

    expect(screen.getByRole("alert").textContent).toContain("move refused for test");
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(false);
  });

  it("0008-A7: a recorded move clears the generation telemetry badge", async () => {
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
    const { container } = render(<App openSession={openSampleSession} />);

    await generateDiagram(container);
    clickCell(0, 0);
    expect(selectedText()).not.toBe("No shape selected");
    const before = pictureText();
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));

    expect(pictureText()).not.toBe(before);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });

  it("0008-A5: undo restores the picture and redo reapplies it, with availability from the session", () => {
    render(<App openSession={openSampleSession} />);
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(true);
    const original = pictureText();

    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    const moved = pictureText();
    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);

    fireEvent.click(namedButton("Undo"));
    expect(pictureText()).toBe(original);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(false);

    fireEvent.click(namedButton("Redo"));
    expect(pictureText()).toBe(moved);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);
  });

  it("0008-A6: a throwing undo shows the error as an alert and leaves the picture and availability unchanged", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      onUndo: () => {
        throw new Error("undo refused for test");
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    const before = pictureText();
    fireEvent.click(namedButton("Undo"));

    expect(screen.getByRole("alert").textContent).toContain("undo refused for test");
    expect(pictureText()).toBe(before);
    expect(namedButton("Undo").disabled).toBe(false);
  });

  it("0008-A5: an undo that returns null clears the selection without an alert", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    const before = pictureText();
    fireEvent.click(namedButton("Undo"));

    expect(fake.undoCalls).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("No shape selected");
  });

  it("0008-A7 0008-A5: a recorded redo clears the badge and moves the selection to the returned shape", async () => {
    let label = "before redo";
    let redoAvailable = true;
    const initial = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canRedo: () => redoAvailable,
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import" || command.kind === "batch"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
      onRedo: () => {
        redoAvailable = false;
        label = "after redo";
        return 2;
      },
    });
    const candidate = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
    });
    const queue: FakeSession[] = [initial, candidate];
    const openSession: OpenSession = () => queue.shift() ?? new FakeSession();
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
    const { container } = render(<App openSession={openSession} />);

    await generateDiagram(container);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Redo").disabled).toBe(false);

    fireEvent.click(namedButton("Redo"));

    expect(pictureText()).toContain("after redo");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 2");
    expect(namedButton("Redo").disabled).toBe(true);
    expect(initial.redoCalls).toBe(1);
  });

  it("0008-A5 0008-A6: when describe fails after a successful undo, the new picture stays, the error alerts, and the selection clears", () => {
    let label = "before undo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 1, 2]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canUndo: true,
      onUndo: () => {
        label = "after undo";
        return 1;
      },
      onDescribe: () => {
        throw new Error("describe refused for test");
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 1);
    expect(selectedText()).toBe("Selected shape: 2");

    fireEvent.click(namedButton("Undo"));

    expect(pictureText()).toContain("after undo");
    expect(screen.getByRole("alert").textContent).toContain("describe refused for test");
    expect(selectedText()).toBe("No shape selected");
  });

  it("0008-A7: replacing the session through generation clears the selection", async () => {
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
    const { container } = render(<App openSession={openSampleSession} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    await generateDiagram(container);

    expect(selectedText()).toBe("No shape selected");
    for (const button of moveButtons()) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
  });

  it("0012-A7: undo answering whole clears the selection and re-renders the picture", () => {
    let label = "before undo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canUndo: true,
      onUndo: () => {
        label = "after undo";
        return "whole";
      },
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(namedButton("Undo"));

    expect(pictureText()).toContain("after undo");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0012-A7: redo answering whole clears the selection and re-renders the picture", () => {
    let label = "before redo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canRedo: true,
      onRedo: () => {
        label = "after redo";
        return "whole";
      },
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(namedButton("Redo"));

    expect(pictureText()).toContain("after redo");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0008-A3: a move answering whole clears the selection and re-renders the picture", () => {
    let label = "before move";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind === "move") {
          label = "after move";
          return { kind: "applied", affected: "whole" };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(namedButton("Move right"));

    expect(pictureText()).toContain("after move");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0041-A5: an invalid move surfaces result.reason without re-rendering or mutating selection/history", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
      onPerform: () => ({ kind: "invalid", reason: "shape 1 does not exist" }),
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    const before = pictureText();
    const rendersBefore = fake.renderCalls.length;
    fireEvent.click(namedButton("Move right"));

    expect(screen.getByRole("alert").textContent).toContain("shape 1 does not exist");
    expect(pictureText()).toBe(before);
    expect(fake.renderCalls).toHaveLength(rendersBefore);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);
  });
});
