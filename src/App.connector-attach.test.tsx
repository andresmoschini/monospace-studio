import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import type {
  Command,
  Description,
  DescriptionConnectorShape,
  OpenSession,
} from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { openSampleSession } from "./test/support/sample-session.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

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

async function flushStartup(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function cellOwnedBy(description: Description, id: number): { row: number; column: number } {
  const session = openWasmSession(description);
  try {
    const picture = session.render({ x: 0, y: 0, width: 40, height: 20 });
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

function openDescription(description: Description): OpenSession {
  return () => openWasmSession(description);
}

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

const FREE_CONNECTOR_ONLY: Description = {
  next_id: 2,
  shapes: [
    {
      kind: "connector",
      id: 1,
      from: { at: { kind: "point", x: 2, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 10, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const FREE_CONNECTOR_WITH_LINE: Description = {
  next_id: 3,
  shapes: [
    {
      kind: "line",
      id: 1,
      at: { x: 12, y: 0 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    },
    {
      kind: "connector",
      id: 2,
      from: { at: { kind: "point", x: 2, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 8, y: 2 },
        leaving: "right",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const SINGLE_BOX_ATTACHED: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "connector",
      id: 2,
      from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 10, y: 1 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const BOX_LINE_AND_CONNECTOR: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "line",
      id: 2,
      at: { x: 14, y: 0 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    },
    {
      kind: "connector",
      id: 3,
      from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 10, y: 1 },
        leaving: "right",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const TWO_BOXES_AND_LINE: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 12, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "line",
      id: 3,
      at: { x: 24, y: 0 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    },
  ],
};

describe("App connector attach and retarget controls (spec 0038)", () => {
  it("0038-A1: disables Attach when no box or line exists and toggles pick mode when a line exists", async () => {
    const first = render(<App openSession={openDescription(FREE_CONNECTOR_ONLY)} />);
    await flushStartup();
    selectShape(1, FREE_CONNECTOR_ONLY);

    expect(namedButton("Attach From endpoint").disabled).toBe(true);
    expect(namedButton("Attach To endpoint").disabled).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    first.unmount();

    render(<App openSession={openDescription(FREE_CONNECTOR_WITH_LINE)} />);
    await flushStartup();
    selectShape(2, FREE_CONNECTOR_WITH_LINE);

    const attachFrom = namedButton("Attach From endpoint");
    const attachTo = namedButton("Attach To endpoint");
    expect(attachFrom.disabled).toBe(false);
    expect(attachTo.disabled).toBe(false);
    expect(attachFrom.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(attachFrom);
    expect(attachFrom.getAttribute("aria-pressed")).toBe("true");
    expect(attachTo.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("status").textContent).toMatch(/box or line.*Esc/i);

    fireEvent.click(attachTo);
    expect(attachFrom.getAttribute("aria-pressed")).toBe("false");
    expect(attachTo.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toMatch(/box or line.*To.*Esc/i);

    fireEvent.click(attachTo);
    expect(attachTo.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("0038-A1: disables Change target when no other box or line exists and toggles pick mode otherwise", async () => {
    const first = render(<App openSession={openDescription(SINGLE_BOX_ATTACHED)} />);
    await flushStartup();
    selectShape(2, SINGLE_BOX_ATTACHED);

    expect(namedButton("Change From target").disabled).toBe(true);
    expect(namedButton("Attach To endpoint").disabled).toBe(false);
    first.unmount();

    render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    selectShape(3, BOX_LINE_AND_CONNECTOR);

    const changeFrom = namedButton("Change From target");
    expect(changeFrom.disabled).toBe(false);
    expect(changeFrom.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(changeFrom);
    expect(changeFrom.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toMatch(/different box or line.*From.*Esc/i);

    fireEvent.click(changeFrom);
    expect(changeFrom.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("0038-A1: disables Attach and Change target while generation is in flight", async () => {
    let resolvePending: ((response: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolvePending = resolve;
          }),
      ),
    );
    render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    selectShape(3, BOX_LINE_AND_CONNECTOR);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a box" } },
    );
    fireEvent.click(namedButton("Generate diagram"));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    expect(namedButton("Change From target").disabled).toBe(true);
    expect(namedButton("Attach To endpoint").disabled).toBe(true);

    if (resolvePending !== null) {
      (resolvePending as (response: Response) => void)(
        new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Rate limit exceeded");
    });
    expect(namedButton("Change From target").disabled).toBe(false);
    expect(namedButton("Attach To endpoint").disabled).toBe(false);
  });

  it("0038-A6: Add connector stays box-only even when lines exist", async () => {
    const first = render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    expect(namedButton("Add connector").disabled).toBe(true);
    first.unmount();

    render(<App openSession={openDescription(TWO_BOXES_AND_LINE)} />);
    await flushStartup();
    const addConnector = namedButton("Add connector");
    expect(addConnector.disabled).toBe(false);
    fireEvent.click(addConnector);
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    selectShape(3, TWO_BOXES_AND_LINE);
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");
    expect(namedButton("Undo").disabled).toBe(true);
  });

  it("0038-A2: Attach pick mode hangs a free endpoint onto a box or line in one undoable step and ignores empty cells and connectors", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    selectShape(3, BOX_LINE_AND_CONNECTOR);

    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status").textContent).toMatch(/box or line/i);

    // Empty cell and connector clicks are ignored without mutating or leaving pick mode.
    clickCell(10, 25);
    selectShape(3, BOX_LINE_AND_CONNECTOR);
    expect(performSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeTruthy();

    // Clicking the vertical line attaches To using defaultAttachAnchor("right") -> "left".
    selectShape(2, BOX_LINE_AND_CONNECTOR);
    expect(performSpy).toHaveBeenCalledTimes(1);
    expect(performSpy).toHaveBeenCalledWith({
      kind: "hang",
      id: 3,
      end: "to",
      target: 2,
      anchor: "left",
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
    expect(screen.getByText("Attached · shape 2")).toBeTruthy();

    // Single Undo restores the free point.
    fireEvent.click(namedButton("Undo"));
    expect(screen.getByText(/Free point \(/)).toBeTruthy();
    expect(namedButton("Attach To endpoint")).toBeTruthy();

    // Attaching to a box also works in one step.
    fireEvent.click(namedButton("Attach To endpoint"));
    selectShape(1, BOX_LINE_AND_CONNECTOR);
    expect(performSpy).toHaveBeenLastCalledWith({
      kind: "hang",
      id: 3,
      end: "to",
      target: 1,
      anchor: "left",
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
    expect(screen.getAllByText("Attached · shape 1")).toHaveLength(2);
  });

  it("0038-A3: Change target moves an attached endpoint to a different box or line via detach+hang preserving anchor and ignores current target, connector, and empty cells", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    const description: Description = {
      next_id: 5,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 12, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "line",
          id: 4,
          at: { x: 22, y: 0 },
          len: 5,
          orientation: "vertical",
          stroke: "light",
        },
        {
          kind: "connector",
          id: 3,
          from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
          to: {
            at: { kind: "reference", shape: 2, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    };
    render(<App openSession={openDescription(description)} />);
    await flushStartup();
    selectShape(3, description);

    fireEvent.click(namedButton("Change From target"));
    expect(screen.getByRole("status").textContent).toMatch(/different box or line/i);

    // Current target (box 1), connector (3), and empty cell are ignored.
    selectShape(1, description);
    selectShape(3, description);
    clickCell(12, 30);
    expect(performSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeTruthy();

    // Retarget From from box 1 to line 4; current anchor ("right") is preserved.
    selectShape(4, description);
    expect(performSpy).toHaveBeenNthCalledWith(1, { kind: "detachEndpoint", id: 3, end: "from" });
    expect(performSpy).toHaveBeenNthCalledWith(2, {
      kind: "hang",
      id: 3,
      end: "from",
      target: 4,
      anchor: "right",
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
    expect(screen.getByText("Attached · shape 4")).toBeTruthy();

    // Two Undo steps revert hang then detachEndpoint; two Redo steps restore shape 4.
    fireEvent.click(namedButton("Undo"));
    expect(screen.getByText(/Free point \(/)).toBeTruthy();
    fireEvent.click(namedButton("Undo"));
    expect(screen.getByText("Attached · shape 1")).toBeTruthy();
    fireEvent.click(namedButton("Redo"));
    expect(screen.getByText(/Free point \(/)).toBeTruthy();
    fireEvent.click(namedButton("Redo"));
    expect(screen.getByText("Attached · shape 4")).toBeTruthy();
  });

  it("0038-A4: Change target rolls back on hang null or throw without clearing telemetry badge or #d= hash", async () => {
    const owners = (window: { width: number; height: number }): (number | null)[][] =>
      Array.from({ length: window.height }, (_, row) =>
        Array.from({ length: window.width }, (_, column) => {
          if (row === 0 && column === 0) return 1;
          if (row === 0 && column === 5) return 2;
          if (row === 0 && column === 10) return 3;
          return null;
        }),
      );

    function createRetargetFake(hangBehavior: "null" | "throw") {
      let current: Description = structuredClone(BOX_LINE_AND_CONNECTOR);
      const past: Description[] = [];
      const future: Description[] = [];
      return new FakeSession({
        description: BOX_LINE_AND_CONNECTOR,
        owners,
        onDescribe: () => structuredClone(current),
        canUndo: () => past.length > 0,
        canRedo: () => future.length > 0,
        onPerform: (command: Command) => {
          if (command.kind === "detachEndpoint" && command.id === 3) {
            const connector = current.shapes.find(
              (shape): shape is DescriptionConnectorShape =>
                shape.kind === "connector" && shape.id === 3,
            );
            if (connector === undefined) {
              return { kind: "noop" };
            }
            past.push(structuredClone(current));
            future.length = 0;
            connector[command.end] = {
              at: { kind: "point", x: 4, y: 1 },
              leaving: "right",
              terminal: connector[command.end].terminal,
            };
            return { kind: "applied", affected: 3 };
          }
          if (command.kind === "hang") {
            if (hangBehavior === "throw") {
              throw new Error("retarget hang failed");
            }
            return { kind: "noop" };
          }
          return { kind: "noop" };
        },
        onUndo: () => {
          const previous = past.pop();
          if (previous === undefined) {
            return null;
          }
          future.push(structuredClone(current));
          current = previous;
          return 3;
        },
      });
    }

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidate: JSON.stringify(BOX_LINE_AND_CONNECTOR),
            telemetry: {
              model: "test-model",
              latencyMs: 42,
              tokensPerSec: 50,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const hashOnlyFake = createRetargetFake("null");
    window.history.replaceState(null, "", "#d=keep-null");
    const first = render(<App openSession={() => hashOnlyFake} />);
    await flushStartup();
    clickCell(0, 10);
    fireEvent.click(namedButton("Change From target"));
    clickCell(0, 5);
    expect(hashOnlyFake.commands).toEqual([
      { kind: "detachEndpoint", id: 3, end: "from" },
      { kind: "hang", id: 3, end: "from", target: 2, anchor: "right" },
    ]);
    expect(hashOnlyFake.undoCalls).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Attached · shape 1")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-null");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(false);
    first.unmount();

    const throwFake = createRetargetFake("throw");
    window.history.replaceState(null, "", "#d=keep-throw");
    const second = render(<App openSession={() => throwFake} />);
    await flushStartup();
    clickCell(0, 10);
    fireEvent.click(namedButton("Change From target"));
    clickCell(0, 5);
    expect(throwFake.undoCalls).toBe(1);
    expect(screen.getByRole("alert").textContent).toContain("retarget hang failed");
    expect(screen.getByText("Attached · shape 1")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-throw");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(false);
    second.unmount();

    // Verify telemetry badge and #d= hash survive both null and throwing hang on a real wasm session.
    let hangMode: "null" | "throw" = "null";
    const performSpy = vi.fn();
    const wrappedOpen: OpenSession = (input) => {
      const inner = openSampleSession(input);
      return {
        footprint: () => inner.footprint(),
        render: (window) => inner.render(window),
        geometry: () => inner.geometry(),
        describe: () => inner.describe(),
        serialize: () => inner.serialize(),
        perform: (command) => {
          performSpy(command);
          if (command.kind === "hang") {
            if (hangMode === "throw") {
              throw new Error("wasm hang exploded");
            }
            return { kind: "noop" };
          }
          return inner.perform(command);
        },
        preview: (command, window) => inner.preview(command, window),
        undo: () => inner.undo(),
        redo: () => inner.redo(),
        canUndo: () => inner.canUndo(),
        canRedo: () => inner.canRedo(),
        free: () => inner.free(),
      };
    };
    render(<App openSession={wrappedOpen} />);
    await flushStartup();
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw connector" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    window.history.replaceState(null, "", "#d=keep-badge");
    selectShape(3, BOX_LINE_AND_CONNECTOR);
    const attachedBefore = screen.getByText(/^Attached · shape \d+$/).textContent;
    fireEvent.click(namedButton("Change From target"));
    performSpy.mockClear();
    selectShape(2, BOX_LINE_AND_CONNECTOR);
    expect(performSpy).toHaveBeenCalledWith(expect.objectContaining({ kind: "hang" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-badge");
    expect(screen.getByText(/^Attached · shape \d+$/).textContent).toBe(attachedBefore);

    hangMode = "throw";
    performSpy.mockClear();
    selectShape(2, BOX_LINE_AND_CONNECTOR);
    expect(performSpy).toHaveBeenCalledWith(expect.objectContaining({ kind: "hang" }));
    expect(screen.getByRole("alert").textContent).toContain("wasm hang exploded");
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-badge");
    expect(screen.getByText(/^Attached · shape \d+$/).textContent).toBe(attachedBefore);
  });

  it("0038-A5: endpoint pick mode is mutually exclusive with Add connector, blocks shortcuts, respects Escape precedence, and cancels on generation, clear, and session replacement", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    const description: Description = {
      next_id: 5,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 12, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "line",
          id: 4,
          at: { x: 22, y: 0 },
          len: 5,
          orientation: "vertical",
          stroke: "light",
        },
        {
          kind: "connector",
          id: 3,
          from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
          to: {
            at: { kind: "point", x: 9, y: 1 },
            leaving: "right",
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    };
    render(<App openSession={openDescription(description)} />);
    await flushStartup();
    selectShape(3, description);

    // Mutual exclusion: Attach cancels Add connector and vice versa.
    fireEvent.click(namedButton("Add connector"));
    expect(namedButton("Add connector").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(namedButton("Add connector").getAttribute("aria-pressed")).toBe("false");
    expect(namedButton("Attach To endpoint").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(namedButton("Add connector"));
    expect(namedButton("Attach To endpoint").getAttribute("aria-pressed")).toBe("false");
    expect(namedButton("Add connector").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(namedButton("Change From target"));
    expect(namedButton("Add connector").getAttribute("aria-pressed")).toBe("false");
    expect(namedButton("Change From target").getAttribute("aria-pressed")).toBe("true");

    // Canvas keyboard mutation shortcuts are blocked while endpoint pick mode is active.
    for (const init of [
      { key: "ArrowRight" },
      { key: "ArrowRight", shiftKey: true },
      { key: "Delete" },
      { key: "Backspace" },
      { key: "Enter" },
      { key: "r" },
    ]) {
      expect(fireEvent.keyDown(window, init)).toBe(true);
    }
    expect(performSpy).not.toHaveBeenCalled();

    // Escape precedence: New diagram modal > endpoint pick mode > RoadmapDrawer > deselect.
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    fireEvent.click(namedButton("New diagram"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(namedButton("Change From target").getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(namedButton("Change From target").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("selected-shape").textContent).toContain("No shape selected");

    // Generation flight start cancels endpoint pick mode.
    let resolvePending: ((response: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolvePending = resolve;
          }),
      ),
    );
    selectShape(3, description);
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "add a box" } },
    );
    fireEvent.click(namedButton("Generate diagram"));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expect(screen.queryByText(/box or line/i)).toBeNull();
    expect(namedButton("Attach To endpoint").getAttribute("aria-pressed")).toBe("false");
    if (resolvePending !== null) {
      (resolvePending as (response: Response) => void)(
        new Response(JSON.stringify({ error: "Cancelled" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Cancelled");
    });

    // Clear cancels endpoint pick mode.
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(namedButton("Clear"));
    expect(screen.queryByRole("status")).toBeNull();

    // Undo restores shapes; session replacement via New diagram cancels endpoint pick mode.
    fireEvent.click(namedButton("Undo"));
    selectShape(3, description);
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(namedButton("New diagram"));
    fireEvent.click(namedButton("Start empty diagram"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("0038-A5: cancels endpoint pick mode on prompt submission, candidate application, and selection change away from the connector", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidate: JSON.stringify(TWO_BOXES_AND_LINE),
          telemetry: {
            model: "test-model",
            latencyMs: 18,
            tokensPerSec: 60,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    selectShape(3, BOX_LINE_AND_CONNECTOR);

    // Prompt submission cancels endpoint pick mode even when the prompt is empty and no request starts.
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(screen.queryByRole("status")).toBeNull();
    expect(namedButton("Attach To endpoint").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Selection change away from the connector (Add box selects the new box via settleRecordedStep) cancels endpoint pick mode.
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(namedButton("Add box"));
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 4");
    expect(screen.queryByRole("status")).toBeNull();

    // Candidate application leaves endpoint pick mode cancelled and clears selection.
    // Re-selecting connector 3 also confirms endpointPick was cleared, not merely hidden.
    selectShape(3, BOX_LINE_AND_CONNECTOR);
    expect(namedButton("Attach To endpoint").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(namedButton("Attach To endpoint"));
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "replace with two boxes" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toContain("No shape selected");
  });
});
