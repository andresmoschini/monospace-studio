import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { drawing } from "./drawing.ts";
import type {
  Command,
  Description,
  DiagramSession,
  OpenSession,
  WindowRect,
} from "./session/diagram-session.ts";
import { readDiagramDraft } from "./session/diagram-storage.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { encodeDiagramHash } from "./share/url-codec.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { openSampleSession } from "./test/support/sample-session.ts";
import { DIAGRAM_STORAGE_KEY, isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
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
  fireEvent.click(pre, {
    clientX: 100 + (column + 0.5) * (16 * 0.6),
    clientY: 100 + (row + 0.5) * (16 * 1.15),
  });
}

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function cellOwnedBy(description: Description, id: number): { row: number; column: number } {
  const session = openWasmSession(description);
  try {
    const picture = session.render({ x: 0, y: 0, width: 110, height: 35 });
    for (let row = 0; row < picture.owners.length; row += 1) {
      const cells = picture.owners[row] ?? [];
      for (let column = 0; column < cells.length; column += 1) {
        if (cells[column] === id) {
          return { row, column };
        }
      }
    }
  } finally {
    session.free();
  }
  throw new Error(`shape ${String(id)} owns no cell`);
}

function selectShape(id: number, description: Description): void {
  const cell = cellOwnedBy(description, id);
  clickCell(cell.row, cell.column);
}

function wrapWithSpy(base: OpenSession) {
  const commands: Command[] = [];
  const activeSessions: DiagramSession[] = [];
  const openSession: OpenSession = (input) => {
    const inner = base(input);
    const wrapped: DiagramSession = {
      footprint: () => inner.footprint(),
      render: (window) => inner.render(window),
      describe: () => inner.describe(),
      serialize: () => inner.serialize(),
      perform: (command) => {
        commands.push(command);
        return inner.perform(command);
      },
      undo: () => inner.undo(),
      redo: () => inner.redo(),
      canUndo: () => inner.canUndo(),
      canRedo: () => inner.canRedo(),
      free: () => {
        const index = activeSessions.indexOf(wrapped);
        if (index !== -1) {
          activeSessions.splice(index, 1);
        }
        inner.free();
      },
    };
    activeSessions.push(wrapped);
    return wrapped;
  };
  return { openSession, commands, getActiveSession: () => activeSessions.at(-1) ?? null };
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

const OVERLAPPING_BOXES: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 2, y: 2 }, size: { width: 8, height: 4 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 4, y: 2 }, size: { width: 8, height: 4 }, stroke: "heavy" },
    { kind: "box", id: 3, at: { x: 6, y: 2 }, size: { width: 8, height: 4 }, stroke: "double" },
  ],
};

async function generateDiagram(container: HTMLElement, candidate: string): Promise<void> {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidate,
          telemetry: {
            model: "test-model",
            latencyMs: 50,
            tokensPerSec: 40,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ),
  );
  fireEvent.change(
    screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
    { target: { value: "overlapping boxes" } },
  );
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
  expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
}

const Z_ORDER_BUTTONS: ReadonlyArray<{
  name: string;
  kbd: string;
  keyshortcuts: string;
}> = [
  { name: "Bring forward", kbd: "PgUp", keyshortcuts: "PageUp" },
  { name: "Send backward", kbd: "PgDn", keyshortcuts: "PageDown" },
  { name: "Bring to front", kbd: "Home", keyshortcuts: "Home" },
  { name: "Send to back", kbd: "End", keyshortcuts: "End" },
];

describe("App Z-order layering controls (spec 0040)", () => {
  it("0040-A1: renders Z-order buttons disabled when unselected or locked and enabled for box, line, and connector", async () => {
    const { container } = render(<App openSession={openSampleSession} />);

    for (const buttonSpec of Z_ORDER_BUTTONS) {
      const btn = namedButton(buttonSpec.name);
      expect(btn.disabled).toBe(true);
      expect(btn.getAttribute("aria-keyshortcuts")).toBe(buttonSpec.keyshortcuts);
      const kbd = btn.querySelector("kbd.tool-shortcut");
      expect(kbd?.getAttribute("aria-hidden")).toBe("true");
      expect(kbd?.textContent).toBe(buttonSpec.kbd);
    }

    // Box (id 1), Line (id 7), Connector (id 10) in the sample drawing
    for (const shapeId of [1, 7, 10]) {
      selectShape(shapeId, drawing);
      expect(selectedText()).toBe(`Selected shape: ${String(shapeId)}`);
      for (const buttonSpec of Z_ORDER_BUTTONS) {
        expect(namedButton(buttonSpec.name).disabled).toBe(false);
      }
    }

    // Mutations locked while generation is in flight disables all four buttons
    let resolveFetch!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "anything" } },
    );
    const form = container.querySelector("form.prompt-bar");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    await waitFor(() => {
      for (const buttonSpec of Z_ORDER_BUTTONS) {
        expect(namedButton(buttonSpec.name).disabled).toBe(true);
      }
    });
    await act(async () => {
      resolveFetch(
        new Response(JSON.stringify({ error: "aborted" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );
      await Promise.resolve();
    });
    await waitFor(() => {
      for (const buttonSpec of Z_ORDER_BUTTONS) {
        expect(namedButton(buttonSpec.name).disabled).toBe(false);
      }
    });
  });

  it("0040-A2: clicking Z-order buttons updates overlap rendering, keeps selection and scroll, and supports Undo/Redo", () => {
    const spy = wrapWithSpy(() => openWasmSession(OVERLAPPING_BOXES));
    const { container } = render(<App openSession={spy.openSession} />);

    // Select the backmost box (id 1, visible at x=2, y=2)
    selectShape(1, OVERLAPPING_BOXES);
    expect(selectedText()).toBe("Selected shape: 1");

    const viewport = container.querySelector(".canvas-viewport");
    expect(viewport).not.toBeNull();
    if (viewport !== null) {
      viewport.scrollLeft = 24;
      viewport.scrollTop = 12;
    }

    const orderIds = () =>
      spy
        .getActiveSession()
        ?.describe()
        .shapes.map((shape) => shape.id);
    expect(orderIds()).toEqual([1, 2, 3]);
    const initialPicture = pictureText();

    // Bring forward: [1, 2, 3] -> [2, 1, 3]
    fireEvent.click(namedButton("Bring forward"));
    expect(spy.commands).toEqual([{ kind: "forward", id: 1 }]);
    expect(orderIds()).toEqual([2, 1, 3]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(viewport?.scrollLeft).toBe(24);
    expect(viewport?.scrollTop).toBe(12);
    const afterForward = pictureText();
    expect(afterForward).not.toBe(initialPicture);

    // Bring to front: [2, 1, 3] -> [2, 3, 1]
    fireEvent.click(namedButton("Bring to front"));
    expect(spy.commands.at(-1)).toEqual({ kind: "toFront", id: 1 });
    expect(orderIds()).toEqual([2, 3, 1]);
    expect(selectedText()).toBe("Selected shape: 1");
    const afterToFront = pictureText();
    expect(afterToFront).not.toBe(afterForward);

    // Send backward: [2, 3, 1] -> [2, 1, 3]
    fireEvent.click(namedButton("Send backward"));
    expect(spy.commands.at(-1)).toEqual({ kind: "backward", id: 1 });
    expect(orderIds()).toEqual([2, 1, 3]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toBe(afterForward);

    // Send to back: [2, 1, 3] -> [1, 2, 3]
    fireEvent.click(namedButton("Send to back"));
    expect(spy.commands.at(-1)).toEqual({ kind: "toBack", id: 1 });
    expect(orderIds()).toEqual([1, 2, 3]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toBe(initialPicture);

    // Undo and Redo walk back and forth while preserving selection
    fireEvent.click(namedButton("Undo"));
    expect(orderIds()).toEqual([2, 1, 3]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toBe(afterForward);

    fireEvent.click(namedButton("Redo"));
    expect(orderIds()).toEqual([1, 2, 3]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toBe(initialPicture);
    expect(viewport?.scrollLeft).toBe(24);
    expect(viewport?.scrollTop).toBe(12);
  });

  it("0040-A5: boundary null is a silent no-op preserving telemetry and history; thrown error alerts; recorded step clears badge/hash and persists draft", async () => {
    // 1. Boundary null response preserves telemetry badge, history, picture, and selection
    const spy = wrapWithSpy(() => openWasmSession(OVERLAPPING_BOXES));
    const { container } = render(<App openSession={spy.openSession} />);
    await generateDiagram(container, JSON.stringify(OVERLAPPING_BOXES));
    const encodedHash = await encodeDiagramHash(JSON.stringify(OVERLAPPING_BOXES));
    window.history.replaceState(null, "", `/#d=${encodedHash}`);

    const liveIds =
      spy
        .getActiveSession()
        ?.describe()
        .shapes.map((s) => s.id) ?? [];
    expect(liveIds).toHaveLength(3);
    const frontId = liveIds[2];
    selectShape(3, OVERLAPPING_BOXES);
    expect(selectedText()).toBe(`Selected shape: ${String(frontId)}`);

    const beforeNoopPicture = pictureText();
    const undoBeforeNoop = namedButton("Undo").disabled;
    const redoBeforeNoop = namedButton("Redo").disabled;
    const hashBeforeNoop = window.location.hash;

    fireEvent.click(namedButton("Bring to front"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(pictureText()).toBe(beforeNoopPicture);
    expect(selectedText()).toBe(`Selected shape: ${String(frontId)}`);
    expect(namedButton("Undo").disabled).toBe(undoBeforeNoop);
    expect(namedButton("Redo").disabled).toBe(redoBeforeNoop);
    expect(window.location.hash).toBe(hashBeforeNoop);

    // 2. Recorded step clears telemetry badge, clears #d= hash, and persists draft
    fireEvent.click(namedButton("Send to back"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");
    const saved = readDiagramDraft();
    expect(saved).not.toBeNull();
    const parsedSaved = JSON.parse(saved ?? "{}") as Description;
    expect(parsedSaved.shapes.map((s) => s.id)).toEqual([frontId, liveIds[0], liveIds[1]]);
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(saved);

    // 3. Thrown error renders role="alert" leaving picture, selection, and Undo/Redo unchanged
    cleanup();
    const throwingFake = new FakeSession({
      description: OVERLAPPING_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"z-order".padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
      onPerform: () => {
        throw new Error("z-order refused");
      },
    });
    render(<App openSession={() => throwingFake} />);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    const beforeErrorPicture = pictureText();

    fireEvent.click(namedButton("Bring forward"));
    expect(screen.getByRole("alert").textContent).toContain("z-order refused");
    expect(pictureText()).toBe(beforeErrorPicture);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);
  });
});
