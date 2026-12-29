import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  DescriptionShape,
  OpenSession,
  ShapeInput,
  WindowRect,
} from "./session/diagram-session.ts";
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

function dispatchCellEvent(kind: "click" | "doubleClick", row: number, column: number): void {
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
  fireEvent[kind](pre, {
    clientX: 100 + (column + 0.5) * (16 * 0.6),
    clientY: 100 + (row + 0.5) * (16 * 1.15),
  });
}

function clickCell(row: number, column: number): void {
  dispatchCellEvent("click", row, column);
}

function doubleClickCell(row: number, column: number): void {
  dispatchCellEvent("doubleClick", row, column);
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function radio(name: string): HTMLInputElement {
  return screen.getByRole("radio", { name }) as unknown as HTMLInputElement;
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

const BOX_ONE: DescriptionShape = {
  kind: "box",
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 6, height: 3 },
  stroke: "light",
  text: "One",
};
const BOX_TWO: DescriptionShape = {
  kind: "box",
  id: 2,
  at: { x: 0, y: 5 },
  size: { width: 6, height: 3 },
  stroke: "light",
  text: "Two",
};

function openJsonFile(contents: string): void {
  const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  const file = new File([contents], "diagram.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App basic manual creation (spec 0025)", () => {
  it("0025-A1: Add box creates a centered 11x3 Box deterministically, selects it, clears telemetry, and is undoable/redoable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate: JSON.stringify({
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
          }),
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      ),
    );
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.click(radio("Replace"));
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    performSpy.mockClear();
    const before = pictureText();

    expect(button("Add box").disabled).toBe(false);
    fireEvent.click(button("Add box"));

    const addIndex = performSpy.mock.calls.findIndex(
      ([command]) => (command as { kind: string }).kind === "add",
    );
    expect(addIndex).toBeGreaterThanOrEqual(0);
    const firstBox = (performSpy.mock.calls[addIndex]?.[0] as { kind: "add"; shape: ShapeInput })
      .shape;
    const firstResult = performSpy.mock.results[addIndex]?.value as {
      kind: string;
      affected?: number;
    };
    expect(firstResult.kind).toBe("applied");
    const firstId = firstResult.affected as number;
    expect(typeof firstId).toBe("number");
    expect(firstBox).toMatchObject({
      kind: "box",
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect("id" in firstBox).toBe(false);
    expect(pictureText()).not.toBe(before);
    expect(selectedText()).toBe(`Selected shape: ${String(firstId)}`);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(button("Undo").disabled).toBe(false);

    fireEvent.click(button("Add box"));
    const secondAddIndex = performSpy.mock.calls.findIndex(
      ([command], index) => index > addIndex && (command as { kind: string }).kind === "add",
    );
    expect(secondAddIndex).toBeGreaterThan(addIndex);
    const secondAddCommand = performSpy.mock.calls[secondAddIndex]?.[0] as {
      kind: "add";
      shape: ShapeInput;
    };
    const secondResult = performSpy.mock.results[secondAddIndex]?.value as {
      kind: string;
      affected?: number;
    };
    expect(secondResult.kind).toBe("applied");
    const secondId = secondResult.affected as number;
    if (firstBox.kind !== "box") {
      throw new Error("expected first added shape to be a box");
    }
    expect(secondAddCommand.shape).toEqual({
      kind: "box",
      at: { x: firstBox.at.x, y: firstBox.at.y + 4 },
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect(secondId).toBeGreaterThan(firstId);
    expect(selectedText()).toBe(`Selected shape: ${String(secondId)}`);

    fireEvent.click(button("Undo"));
    expect(selectedText()).toBe("No shape selected");
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
    expect(button("Redo").disabled).toBe(false);
    fireEvent.click(button("Redo"));
    expect(pictureText()).toContain("Box");
    expect(selectedText()).toBe(`Selected shape: ${String(firstId)}`);
  });

  it("0034-A2: Add box anchors below a selected box and falls back to the viewport center for a selected line", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);

    openJsonFile(
      JSON.stringify({
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 6, height: 3 },
            stroke: "light",
            text: "One",
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(pictureText()).toContain("One");
    });
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    performSpy.mockClear();
    fireEvent.click(button("Add box"));
    const anchored = (
      performSpy.mock.calls.find(
        ([command]) => (command as { kind: string }).kind === "add",
      )?.[0] as { kind: "add"; shape: ShapeInput }
    ).shape;
    expect(anchored).toMatchObject({
      kind: "box",
      at: { x: 0, y: 4 },
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect(selectedText()).toBe("Selected shape: 2");
    fireEvent.click(button("Undo"));
    expect(pictureText()).not.toContain("Box");
    fireEvent.click(button("Redo"));
    expect(pictureText()).toContain("Box");

    openJsonFile(
      JSON.stringify({
        next_id: 2,
        shapes: [
          {
            kind: "line",
            id: 1,
            at: { x: 0, y: 5 },
            len: 8,
            orientation: "horizontal",
            stroke: "light",
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).toContain("─");
    });
    performSpy.mockClear();
    fireEvent.click(button("Add box"));
    const centered = (
      performSpy.mock.calls.find(
        ([command]) => (command as { kind: string }).kind === "add",
      )?.[0] as { kind: "add"; shape: ShapeInput }
    ).shape;
    expect(centered).toMatchObject({ kind: "box", text: "Box" });
    fireEvent.click(button("Undo"));
    clickCell(5, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    performSpy.mockClear();
    fireEvent.click(button("Add box"));
    const fromLine = (
      performSpy.mock.calls.find(
        ([command]) => (command as { kind: string }).kind === "add",
      )?.[0] as { kind: "add"; shape: ShapeInput }
    ).shape;
    expect(fromLine).toEqual(centered);
  });

  it("0025-A1: Add box is disabled when no session is open", () => {
    render(
      <App
        openSession={() => {
          throw new Error("cannot open");
        }}
      />,
    );
    expect(button("Add box").disabled).toBe(true);
  });

  it("0025-A2: Add connector creates an attached connector in two clicks and supports Undo/Redo", () => {
    let shapes: DescriptionShape[] = [BOX_ONE, BOX_TWO];
    let undoAvailable = false;
    let redoAvailable = false;
    let addedShape: DescriptionShape | null = null;
    const active = new FakeSession({
      description: { next_id: 3, shapes },
      owners: ownersWith([
        [0, 0, 1],
        [1, 0, 2],
      ]),
      renderText: (window) => `${"two boxes".padEnd(window.width, " ")}\n`,
      canUndo: () => undoAvailable,
      canRedo: () => redoAvailable,
      onDescribe: () => ({ next_id: 4, shapes }),
      onPerform: (command) => {
        if (command.kind !== "add") {
          return { kind: "noop" };
        }
        addedShape = { ...command.shape, id: 3 };
        shapes = [...shapes, addedShape];
        undoAvailable = true;
        redoAvailable = false;
        return { kind: "applied", affected: 3 };
      },
      onUndo: () => {
        if (!undoAvailable) return null;
        undoAvailable = false;
        redoAvailable = true;
        shapes = shapes.filter((shape) => shape.id !== 3);
        return 3;
      },
      onRedo: () => {
        if (!redoAvailable || addedShape === null) return null;
        redoAvailable = false;
        undoAvailable = true;
        shapes = [...shapes, addedShape];
        return 3;
      },
    });
    render(<App openSession={() => active} />);

    expect(button("Add connector").disabled).toBe(false);
    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    clickCell(0, 0);
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");
    clickCell(1, 0);

    expect(active.commands).toHaveLength(1);
    expect(active.commands[0]).toEqual({
      kind: "add",
      shape: {
        kind: "connector",
        from: {
          at: { kind: "reference", shape: 1, anchor: "bottom" },
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "reference", shape: 2, anchor: "top" },
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      },
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 3");
    expect(button("Undo").disabled).toBe(false);

    fireEvent.click(button("Undo"));
    expect(selectedText()).toBe("No shape selected");
    expect(button("Redo").disabled).toBe(false);
    fireEvent.click(button("Redo"));
    expect(selectedText()).toBe("Selected shape: 3");
  });

  it("0025-A2: Add connector is disabled with fewer than two boxes and enables once two boxes exist", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    openJsonFile(JSON.stringify({ next_id: 2, shapes: [BOX_ONE] }));
    await waitFor(() => {
      expect(pictureText()).toContain("One");
    });
    expect(button("Add connector").disabled).toBe(true);

    performSpy.mockClear();
    fireEvent.click(button("Add box"));
    expect(button("Add connector").disabled).toBe(false);
    const addedBox = (
      performSpy.mock.calls.find(
        ([command]) => (command as { kind: string }).kind === "add",
      )?.[0] as { kind: "add"; shape: Extract<ShapeInput, { kind: "box" }> }
    ).shape;

    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");
    clickCell(0, 0);
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");
    clickCell(addedBox.at.y, addedBox.at.x);
    expect(screen.queryByRole("status")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 3");
    expect(pictureText()).toMatch(/[▼▶▲◀]/);
  });

  it("0025-A3: Escape precedence, toggling, file open, clear, generation, and invalid clicks cancel safely", async () => {
    let shapes: DescriptionShape[] = [
      BOX_ONE,
      BOX_TWO,
      {
        kind: "line",
        id: 3,
        at: { x: 0, y: 10 },
        len: 4,
        orientation: "horizontal",
        stroke: "light",
      },
    ];
    const active = new FakeSession({
      description: { next_id: 4, shapes },
      onDescribe: () => ({ next_id: 4, shapes }),
      owners: ownersWith([
        [0, 0, 1],
        [1, 0, 2],
        [2, 0, 3],
      ]),
      renderText: (window) => `${"two boxes".padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind === "clear") {
          shapes = [];
          return { kind: "applied", affected: "whole" };
        }
        if (command.kind === "import") {
          shapes = command.diagram.shapes;
          return { kind: "applied", affected: "whole" };
        }
        if (command.kind === "batch") {
          for (const step of command.commands) {
            if (step.kind === "clear") {
              shapes = [];
            } else if (step.kind === "import") {
              shapes = step.diagram.shapes;
            }
          }
          return { kind: "applied", affected: "whole" };
        }
        return { kind: "noop" };
      },
    });
    const reopened = new FakeSession({
      description: { next_id: 3, shapes: [BOX_ONE, BOX_TWO] },
      renderText: (window) => `${"reopened".padEnd(window.width, " ")}\n`,
    });
    const openSessionSpy = vi.fn<OpenSession>(() => active);
    render(<App openSession={openSessionSpy} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    // Clicking empty space or a non-box, or double-clicking a box before picking source is a no-op.
    clickCell(5, 30);
    clickCell(2, 0);
    doubleClickCell(0, 0);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(active.commands).toEqual([]);
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    // Picking box 1 sets source; clicking the same box again, empty space, a line, or double-clicking stays modal.
    clickCell(0, 0);
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");
    clickCell(0, 0);
    clickCell(5, 30);
    clickCell(2, 0);
    doubleClickCell(1, 0);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(active.commands).toEqual([]);
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");

    // Text editor modal > Add connector mode > RoadmapDrawer > clear selection
    fireEvent.click(button("Edit text"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText("Box text"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(selectedText()).toBe("No shape selected");

    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(button("Add connector"));
    expect(screen.queryByRole("status")).toBeNull();
    expect(active.commands).toEqual([]);

    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status")).toBeTruthy();
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(screen.queryByText(/Click (source|target) box/i)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    openSessionSpy.mockReturnValueOnce(
      new FakeSession({
        description: { next_id: 3, shapes: [BOX_ONE, BOX_TWO] },
      }),
    );
    fireEvent.click(button("Add connector"));
    expect(screen.getByText("Click source box (Esc to cancel)")).toBeTruthy();
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "two boxes" } },
    );
    fireEvent.click(radio("Replace"));
    fireEvent.submit(form);
    expect(screen.queryByText(/Click (source|target) box/i)).toBeNull();
    expect(button("Add connector").getAttribute("aria-pressed")).toBe("false");
    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(
      jsonResponse({
        candidate: JSON.stringify({ next_id: 3, shapes: [BOX_ONE, BOX_TWO] }),
        telemetry: {
          model: "test-model",
          latencyMs: 10,
          tokensPerSec: 10,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByText(/Click (source|target) box/i)).toBeNull();

    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(button("Clear"));
    expect(screen.queryByRole("status")).toBeNull();

    openSessionSpy.mockReturnValueOnce(reopened);
    openJsonFile(JSON.stringify({ next_id: 3, shapes: [BOX_ONE, BOX_TWO] }));
    await waitFor(() => {
      expect(pictureText()).toContain("reopened");
    });
    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status")).toBeTruthy();

    const third = new FakeSession({
      description: { next_id: 2, shapes: [BOX_ONE] },
      renderText: (window) => `${"third".padEnd(window.width, " ")}\n`,
    });
    openSessionSpy.mockReturnValueOnce(third);
    openJsonFile(JSON.stringify({ next_id: 2, shapes: [BOX_ONE] }));
    await waitFor(() => {
      expect(pictureText()).toContain("third");
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("0025-A3: resolving an async generation exits Add connector pick mode cleanly regardless of remaining box count", async () => {
    const cases: {
      name: string;
      candidateShapes: DescriptionShape[];
      expectConnectorDisabled: boolean;
    }[] = [
      {
        name: "< 2 boxes",
        candidateShapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 10, height: 3 },
            stroke: "light",
            text: "Solo",
          },
        ],
        expectConnectorDisabled: true,
      },
      {
        name: ">= 2 boxes",
        candidateShapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 8, height: 3 },
            stroke: "light",
            text: "Alpha",
          },
          {
            kind: "box",
            id: 2,
            at: { x: 20, y: 0 },
            size: { width: 8, height: 3 },
            stroke: "light",
            text: "Beta",
          },
        ],
        expectConnectorDisabled: false,
      },
    ];

    for (const testCase of cases) {
      const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
      vi.stubGlobal(
        "fetch",
        vi.fn(
          () =>
            new Promise<Response>((resolve) => {
              pending.resolve = resolve;
            }),
        ),
      );
      const rendered = render(<App openSession={openSampleSession} />);
      openJsonFile(JSON.stringify({ next_id: 3, shapes: [BOX_ONE, BOX_TWO] }));
      await waitFor(() => {
        expect(pictureText()).toContain("One");
      });

      // Spec 0029 cancels connector pick mode when a generation flight starts and disables
      // Add connector while it is in flight, so enter pick mode before submitting.
      fireEvent.click(button("Add connector"));
      expect(button("Add connector").getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByText("Click source box (Esc to cancel)")).toBeTruthy();

      clickCell(0, 0);
      expect(screen.getByText("Click target box (Esc to cancel)")).toBeTruthy();

      fireEvent.change(
        screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
        { target: { value: `generate ${testCase.name}` } },
      );
      const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
      if (form === null) {
        throw new Error("prompt form not found");
      }
      fireEvent.click(radio("Replace"));
      fireEvent.submit(form);
      expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

      expect(screen.queryByText(/Click (source|target) box/i)).toBeNull();
      expect(button("Add connector").disabled).toBe(true);

      if (pending.resolve === null) {
        throw new Error("fetch was not called");
      }
      pending.resolve(
        jsonResponse({
          candidate: JSON.stringify({
            next_id: testCase.candidateShapes.length + 1,
            shapes: testCase.candidateShapes,
          }),
          telemetry: {
            model: "test-model",
            latencyMs: 50,
            tokensPerSec: 20,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      );
      expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

      expect(screen.queryByText(/Click (source|target) box/i)).toBeNull();
      expect(screen.queryByRole("status")).toBeNull();
      expect(button("Add connector").getAttribute("aria-pressed")).toBe("false");
      expect(button("Add connector").disabled).toBe(testCase.expectConnectorDisabled);
      expect(selectedText()).toBe("No shape selected");

      if (!testCase.expectConnectorDisabled) {
        clickCell(0, 20);
        expect(selectedText()).toBe("Selected shape: 4");
        expect(pictureText()).not.toMatch(/[▼▶▲◀]/);
      }

      rendered.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("0025-A3: Add connector pick mode ignores Arrow, Delete, and Backspace shortcuts for a prior selection", () => {
    const active = new FakeSession({
      description: { next_id: 3, shapes: [BOX_ONE, BOX_TWO] },
      owners: ownersWith([
        [0, 0, 1],
        [1, 0, 2],
      ]),
      renderText: (window) => `${"two boxes".padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind === "move" || command.kind === "remove") {
          return { kind: "applied", affected: command.id };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => active} />);
    fireEvent.click(button("Close roadmap"));
    expect(screen.queryByTestId("roadmap")).toBeNull();

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Delete", "Backspace"]) {
      expect(fireEvent.keyDown(window, { key })).toBe(true);
    }

    expect(active.commands).toEqual([]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(false);
    expect(active.commands).toEqual([{ kind: "move", id: 1, by: { dx: 1, dy: 0 } }]);
  });

  it("0025-A3: Add connector pick mode ignores Enter shortcut to open Edit text for a prior box selection", () => {
    const active = new FakeSession({
      description: { next_id: 3, shapes: [BOX_ONE, BOX_TWO] },
      owners: ownersWith([
        [0, 0, 1],
        [1, 0, 2],
      ]),
      renderText: (window) => `${"two boxes".padEnd(window.width, " ")}\n`,
    });
    render(<App openSession={() => active} />);
    fireEvent.click(button("Close roadmap"));
    expect(screen.queryByTestId("roadmap")).toBeNull();

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(button("Add connector"));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(false);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("0025-A4: Duplicate clones a selected box shifted by (+2, +1), selects the clone, and is undoable/redoable", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    openJsonFile(
      JSON.stringify({
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 12, height: 3 },
            stroke: "light",
            text: "Single",
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(pictureText()).toContain("Single");
    });
    expect(button("Duplicate").disabled).toBe(true);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Duplicate").disabled).toBe(false);
    const before = pictureText();
    fireEvent.click(button("Duplicate"));

    expect(performSpy).toHaveBeenCalledWith({
      kind: "add",
      shape: {
        kind: "box",
        at: { x: 2, y: 1 },
        size: { width: 12, height: 3 },
        stroke: "light",
        text: "Single",
      },
    });
    expect(selectedText()).toBe("Selected shape: 2");
    expect(pictureText()).not.toBe(before);
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(true);

    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("No shape selected");
    expect(button("Redo").disabled).toBe(false);

    fireEvent.click(button("Redo"));
    expect(selectedText()).toBe("Selected shape: 2");
  });

  it("0025-A4: Duplicate clones a selected line and an unattached point connector shifted by (+2, +1)", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    openJsonFile(
      JSON.stringify({
        next_id: 3,
        shapes: [
          {
            kind: "line",
            id: 1,
            at: { x: 0, y: 0 },
            len: 5,
            orientation: "horizontal",
            stroke: "light",
          },
          {
            kind: "connector",
            id: 2,
            from: {
              at: { kind: "point", x: 0, y: 4 },
              leaving: "right",
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "point", x: 8, y: 4 },
              leaving: "left",
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(pictureText()).toContain("─────");
    });

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Duplicate").disabled).toBe(false);
    fireEvent.click(button("Duplicate"));
    expect(performSpy).toHaveBeenCalledWith({
      kind: "add",
      shape: {
        kind: "line",
        at: { x: 2, y: 1 },
        len: 5,
        orientation: "horizontal",
        stroke: "light",
      },
    });
    expect(selectedText()).toBe("Selected shape: 3");

    clickCell(4, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(button("Duplicate").disabled).toBe(false);
    fireEvent.click(button("Duplicate"));
    expect(performSpy).toHaveBeenCalledWith({
      kind: "add",
      shape: {
        kind: "connector",
        from: {
          at: { kind: "point", x: 2, y: 5 },
          leaving: "right",
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 10, y: 5 },
          leaving: "left",
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      },
    });
    expect(selectedText()).toBe("Selected shape: 4");

    fireEvent.click(button("Undo"));
    expect(selectedText()).toBe("No shape selected");
    fireEvent.click(button("Redo"));
    expect(selectedText()).toBe("Selected shape: 4");
  });

  it("0025-A4: Duplicate is disabled when the selected shape is an attached or partially attached connector", () => {
    const attached = new FakeSession({
      description: {
        next_id: 5,
        shapes: [
          BOX_ONE,
          BOX_TWO,
          {
            kind: "connector",
            id: 3,
            from: {
              at: { kind: "reference", shape: 1, anchor: "right" },
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "reference", shape: 2, anchor: "left" },
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
          {
            kind: "connector",
            id: 4,
            from: {
              at: { kind: "point", x: 10, y: 0 },
              leaving: "right",
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "reference", shape: 2, anchor: "right" },
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
        ],
      },
      owners: ownersWith([
        [0, 0, 3],
        [0, 1, 4],
      ]),
      renderText: (window) => `${"attached".padEnd(window.width, " ")}\n`,
    });
    render(<App openSession={() => attached} />);
    expect(button("Duplicate").disabled).toBe(true);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(button("Duplicate").disabled).toBe(true);
    clickCell(0, 1);
    expect(selectedText()).toBe("Selected shape: 4");
    expect(button("Duplicate").disabled).toBe(true);
  });

  it("0025-A5: a null add is a silent no-op and a thrown add shows an alert without changing picture, selection, or history", () => {
    const singleBox = new FakeSession({
      description: { next_id: 2, shapes: [BOX_ONE] },
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
    });
    const disabledCheck = render(<App openSession={() => singleBox} />);
    expect(button("Add connector").disabled).toBe(true);
    expect(button("Duplicate").disabled).toBe(true);
    disabledCheck.unmount();

    const actions: ("Add box" | "Duplicate" | "Add connector")[] = [
      "Add box",
      "Duplicate",
      "Add connector",
    ];
    const outcomes: ("null" | "throw")[] = ["null", "throw"];

    for (const action of actions) {
      for (const outcome of outcomes) {
        const session = new FakeSession({
          description: { next_id: 3, shapes: [BOX_ONE, BOX_TWO] },
          owners: ownersWith([
            [0, 0, 1],
            [1, 0, 2],
          ]),
          renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
          canUndo: outcome === "throw",
          canRedo: false,
          onPerform: () => {
            if (outcome === "throw") {
              throw new Error("add refused for test");
            }
            return { kind: "noop" };
          },
        });
        const rendered = render(<App openSession={() => session} />);
        expect(button("Duplicate").disabled).toBe(true);

        clickCell(0, 0);
        expect(selectedText()).toBe("Selected shape: 1");
        expect(button("Duplicate").disabled).toBe(false);
        expect(button("Add connector").disabled).toBe(false);

        const before = pictureText();
        const beforeUndoDisabled = button("Undo").disabled;
        const beforeRedoDisabled = button("Redo").disabled;

        if (action === "Add connector") {
          fireEvent.click(button("Add connector"));
          clickCell(0, 0);
          clickCell(1, 0);
        } else {
          fireEvent.click(button(action));
        }

        if (outcome === "null") {
          expect(screen.queryByRole("alert")).toBeNull();
        } else {
          expect(screen.getByRole("alert").textContent).toContain("add refused for test");
        }
        expect(pictureText()).toBe(before);
        expect(selectedText()).toBe("Selected shape: 1");
        expect(button("Undo").disabled).toBe(beforeUndoDisabled);
        expect(button("Redo").disabled).toBe(beforeRedoDisabled);
        rendered.unmount();
      }
    }
  });

  it("0025-A1: the draw-shape ghost tool is retired", () => {
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByRole("button", { name: /Draw Shape/i })).toBeNull();
  });
});
