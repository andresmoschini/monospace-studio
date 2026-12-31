import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import type {
  Command,
  Description,
  DescriptionConnectorShape,
  OpenSession,
} from "./session/diagram-session.ts";
import { readDiagramDraft } from "./session/diagram-storage.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { openSampleSession } from "./test/support/sample-session.ts";
import { clickDiagramCell } from "./test/support/stage-hit-test.ts";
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
  clickDiagramCell(row, column);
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

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function showEndpointTab(label: "From" | "To"): void {
  const editor = screen.getByTestId("connector-editor");
  fireEvent.click(within(editor).getByRole("tab", { name: label }));
}

function wrapWithSpy(base: OpenSession) {
  const commands: Command[] = [];
  const openSession: OpenSession = (input) => {
    const inner = base(input);
    return {
      footprint: () => inner.footprint(),
      render: (window) => inner.render(window),
      geometry: () => inner.geometry(),
      describe: () => inner.describe(),
      serialize: () => inner.serialize(),
      perform: (command) => {
        commands.push(command);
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
  return { openSession, commands };
}

const FREE_CONNECTOR_DESCRIPTION: Description = {
  next_id: 2,
  shapes: [
    {
      kind: "connector",
      id: 1,
      from: { at: { kind: "point", x: 4, y: 3 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 12, y: 3 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const ATTACHED_CONNECTOR_DESCRIPTION: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 14, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "connector",
      id: 3,
      from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
      to: {
        at: { kind: "reference", shape: 2, anchor: "left", offset: { dx: 0, dy: 0 }, out: 0 },
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

function sampleGenerateResponse(description: Description): Response {
  return new Response(
    JSON.stringify({
      candidate: JSON.stringify(description),
      telemetry: {
        model: "test-model",
        latencyMs: 42,
        tokensPerSec: 50,
        profile: "luna-medium",
        effort: "medium",
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

describe("App connector endpoint position controls (spec 0039)", () => {
  it("0039-A1: moves free endpoints in four directions without standoff or reset controls and supports Undo/Redo", async () => {
    const spy = wrapWithSpy(() => openWasmSession(FREE_CONNECTOR_DESCRIPTION));
    render(<App openSession={spy.openSession} />);
    await flushStartup();
    selectShape(1, FREE_CONNECTOR_DESCRIPTION);

    expect(screen.queryByRole("button", { name: /standoff/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reset (From|To) endpoint/i })).toBeNull();
    expect(screen.getByText("Free point (4, 3)")).toBeTruthy();
    showEndpointTab("To");
    expect(screen.getByText("Free point (12, 3)")).toBeTruthy();
    showEndpointTab("From");

    const pre = screen.getByTestId("diagram-output");
    const initialPicture = pre.textContent;

    const moves: readonly [name: string, expectedBy: { dx: number; dy: number }, label: string][] =
      [
        ["Move From endpoint left", { dx: -1, dy: 0 }, "Free point (3, 3)"],
        ["Move From endpoint up", { dx: 0, dy: -1 }, "Free point (3, 2)"],
        ["Move From endpoint right", { dx: 1, dy: 0 }, "Free point (4, 2)"],
        ["Move From endpoint down", { dx: 0, dy: 1 }, "Free point (4, 3)"],
      ];

    for (const [buttonName, expectedBy, expectedLabel] of moves) {
      spy.commands.length = 0;
      fireEvent.click(namedButton(buttonName));
      expect(spy.commands).toEqual([
        { kind: "moveEndpoint", id: 1, end: "from", by: expectedBy, out: 0 },
      ]);
      expect(screen.getByText(expectedLabel)).toBeTruthy();
      expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
    }

    spy.commands.length = 0;
    showEndpointTab("To");
    fireEvent.click(namedButton("Move To endpoint right"));
    expect(spy.commands).toEqual([
      { kind: "moveEndpoint", id: 1, end: "to", by: { dx: 1, dy: 0 }, out: 0 },
    ]);
    expect(screen.getByText("Free point (13, 3)")).toBeTruthy();
    expect(pre.textContent).not.toBe(initialPicture);

    fireEvent.click(namedButton("Undo"));
    expect(screen.getByText("Free point (12, 3)")).toBeTruthy();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");

    fireEvent.click(namedButton("Redo"));
    expect(screen.getByText("Free point (13, 3)")).toBeTruthy();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
  });

  it("0039-A4: disables free-point move controls while mutationsLocked and leaves global Arrow keys moving the shape", async () => {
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
    const spy = wrapWithSpy(() => openWasmSession(FREE_CONNECTOR_DESCRIPTION));
    render(<App openSession={spy.openSession} />);
    await flushStartup();
    selectShape(1, FREE_CONNECTOR_DESCRIPTION);

    // Global ArrowRight still dispatches a whole-shape move, not moveEndpoint.
    spy.commands.length = 0;
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(spy.commands).toEqual([{ kind: "move", id: 1, by: { dx: 1, dy: 0 } }]);
    expect(screen.getByText("Free point (5, 3)")).toBeTruthy();
    showEndpointTab("To");
    expect(screen.getByText("Free point (13, 3)")).toBeTruthy();

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "add a box" } },
    );
    fireEvent.click(namedButton("Generate diagram"));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    for (const end of ["From", "To"] as const) {
      showEndpointTab(end);
      for (const direction of ["left", "up", "right", "down"]) {
        expect(namedButton(`Move ${end} endpoint ${direction}`).disabled).toBe(true);
      }
    }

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
    showEndpointTab("From");
    expect(namedButton("Move From endpoint left").disabled).toBe(false);
  });

  it("0039-A5: handles null no-op, thrown error, and recorded free-point move side effects", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(sampleGenerateResponse(FREE_CONNECTOR_DESCRIPTION))),
    );

    const nullFake = new FakeSession({
      description: FREE_CONNECTOR_DESCRIPTION,
      owners: [[1]],
      renderText: () => "X\n",
      onPerform: () => ({ kind: "noop" }),
      canUndo: false,
      canRedo: false,
    });
    const first = render(<App openSession={() => nullFake} />);
    await flushStartup();
    window.history.replaceState(null, "", "#d=keep-null");
    clickCell(0, 0);
    fireEvent.click(namedButton("Move From endpoint right"));
    expect(nullFake.commands).toEqual([
      { kind: "moveEndpoint", id: 1, end: "from", by: { dx: 1, dy: 0 }, out: 0 },
    ]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.location.hash).toBe("#d=keep-null");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(readDiagramDraft()).toBeNull();
    first.unmount();

    const throwFake = new FakeSession({
      description: FREE_CONNECTOR_DESCRIPTION,
      owners: [[1]],
      renderText: () => "X\n",
      onPerform: () => {
        throw new Error("moveEndpoint boom");
      },
      canUndo: false,
      canRedo: false,
    });
    const second = render(<App openSession={() => throwFake} />);
    await flushStartup();
    window.history.replaceState(null, "", "#d=keep-throw");
    clickCell(0, 0);
    const pictureBeforeThrow = screen.getByTestId("diagram-output").textContent;
    fireEvent.click(namedButton("Move From endpoint right"));
    expect(screen.getByRole("alert").textContent).toContain("moveEndpoint boom");
    expect(screen.getByTestId("diagram-output").textContent).toBe(pictureBeforeThrow);
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
    expect(window.location.hash).toBe("#d=keep-throw");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(true);
    second.unmount();

    // Real wasm session via openSampleSession: verify badge/#d= survive null and throw, then clear and persist on success.
    let mode: "pass" | "null" | "throw" = "null";
    const wrappedOpen: OpenSession = (input) => {
      const inner = openSampleSession(input);
      return {
        footprint: () => inner.footprint(),
        render: (window) => inner.render(window),
        geometry: () => inner.geometry(),
        describe: () => inner.describe(),
        serialize: () => inner.serialize(),
        perform: (command) => {
          if (command.kind === "moveEndpoint") {
            if (mode === "null") {
              return { kind: "noop" };
            }
            if (mode === "throw") {
              throw new Error("wasm moveEndpoint exploded");
            }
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
      { target: { value: "draw free connector" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    window.history.replaceState(null, "", "#d=keep-badge");
    selectShape(1, FREE_CONNECTOR_DESCRIPTION);

    fireEvent.click(namedButton("Move From endpoint right"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-badge");

    mode = "throw";
    fireEvent.click(namedButton("Move From endpoint right"));
    expect(screen.getByRole("alert").textContent).toContain("wasm moveEndpoint exploded");
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-badge");

    mode = "pass";
    fireEvent.click(namedButton("Move From endpoint right"));
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");
    const saved = readDiagramDraft();
    expect(saved).not.toBeNull();
    const savedConnector = (JSON.parse(saved ?? "{}") as Description).shapes.find(
      (shape): shape is DescriptionConnectorShape => shape.kind === "connector",
    );
    expect(savedConnector?.from.at).toEqual({
      kind: "point",
      x: 5,
      y: 3,
    });
  });

  it("0039-A2: displays attached offset and standoff, adjusts both with Out - disabled at 0, and supports Undo/Redo", async () => {
    const spy = wrapWithSpy(() => openWasmSession(ATTACHED_CONNECTOR_DESCRIPTION));
    render(<App openSession={spy.openSession} />);
    await flushStartup();
    selectShape(3, ATTACHED_CONNECTOR_DESCRIPTION);

    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(true);
    expect(namedButton("Reset From endpoint").disabled).toBe(true);
    showEndpointTab("To");
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(namedButton("Out − (Decrease To standoff)").disabled).toBe(true);
    expect(namedButton("Reset To endpoint").disabled).toBe(true);
    showEndpointTab("From");

    const pre = screen.getByTestId("diagram-output");
    const initialPicture = pre.textContent;

    const offsets: readonly [name: string, by: { dx: number; dy: number }, readout: string][] = [
      ["Offset From endpoint down", { dx: 0, dy: 1 }, "Offset (0, 1) · Out 0"],
      ["Offset From endpoint right", { dx: 1, dy: 0 }, "Offset (1, 1) · Out 0"],
      ["Offset From endpoint up", { dx: 0, dy: -1 }, "Offset (1, 0) · Out 0"],
      ["Offset From endpoint left", { dx: -1, dy: 0 }, "Offset (0, 0) · Out 0"],
    ];

    const fromFieldset = screen.getByRole("group", { name: "From" });
    for (const [buttonName, expectedBy, expectedReadout] of offsets) {
      spy.commands.length = 0;
      fireEvent.click(namedButton(buttonName));
      expect(spy.commands).toEqual([
        { kind: "moveEndpoint", id: 3, end: "from", by: expectedBy, out: 0 },
      ]);
      expect(within(fromFieldset).getByText(expectedReadout)).toBeTruthy();
      expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
    }

    spy.commands.length = 0;
    fireEvent.click(namedButton("Out + (Increase From standoff)"));
    expect(spy.commands).toEqual([
      { kind: "moveEndpoint", id: 3, end: "from", by: { dx: 0, dy: 0 }, out: 1 },
    ]);
    expect(screen.getByText("Offset (0, 0) · Out 1")).toBeTruthy();
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(false);
    expect(pre.textContent).not.toBe(initialPicture);

    // Offsetting while standoff is non-zero preserves the current standoff.
    spy.commands.length = 0;
    fireEvent.click(namedButton("Offset From endpoint right"));
    expect(spy.commands).toEqual([
      { kind: "moveEndpoint", id: 3, end: "from", by: { dx: 1, dy: 0 }, out: 0 },
    ]);
    expect(within(fromFieldset).getByText("Offset (1, 0) · Out 1")).toBeTruthy();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");

    fireEvent.click(namedButton("Undo"));
    expect(within(fromFieldset).getByText("Offset (0, 0) · Out 1")).toBeTruthy();

    spy.commands.length = 0;
    fireEvent.click(namedButton("Out − (Decrease From standoff)"));
    expect(spy.commands).toEqual([
      { kind: "moveEndpoint", id: 3, end: "from", by: { dx: 0, dy: 0 }, out: -1 },
    ]);
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(true);

    fireEvent.click(namedButton("Undo"));
    expect(screen.getByText("Offset (0, 0) · Out 1")).toBeTruthy();
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(false);

    fireEvent.click(namedButton("Redo"));
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(true);

    // To endpoint offset buttons dispatch end: "to" and update only the To readout.
    showEndpointTab("To");
    const toFieldset = screen.getByRole("group", { name: "To" });
    spy.commands.length = 0;
    fireEvent.click(namedButton("Offset To endpoint left"));
    expect(spy.commands).toEqual([
      { kind: "moveEndpoint", id: 3, end: "to", by: { dx: -1, dy: 0 }, out: 0 },
    ]);
    expect(within(toFieldset).getByText("Offset (-1, 0) · Out 0")).toBeTruthy();
    showEndpointTab("From");
    expect(
      within(screen.getByRole("group", { name: "From" })).getByText("Offset (0, 0) · Out 0"),
    ).toBeTruthy();
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 3");
  });

  it("0039-A3: enables Reset only for non-zero offset or standoff and resets both with Undo/Redo", async () => {
    const spy = wrapWithSpy(() => openWasmSession(ATTACHED_CONNECTOR_DESCRIPTION));
    render(<App openSession={spy.openSession} />);
    await flushStartup();
    selectShape(3, ATTACHED_CONNECTOR_DESCRIPTION);

    const resetFrom = namedButton("Reset From endpoint");
    expect(resetFrom.disabled).toBe(true);

    // Non-zero offset alone enables Reset.
    fireEvent.click(namedButton("Offset From endpoint down"));
    expect(screen.getByText("Offset (0, 1) · Out 0")).toBeTruthy();
    expect(resetFrom.disabled).toBe(false);

    // Non-zero standoff also keeps Reset enabled.
    fireEvent.click(namedButton("Out + (Increase From standoff)"));
    expect(screen.getByText("Offset (0, 1) · Out 1")).toBeTruthy();
    expect(resetFrom.disabled).toBe(false);

    spy.commands.length = 0;
    fireEvent.click(resetFrom);
    expect(spy.commands).toEqual([{ kind: "resetEndpoint", id: 3, end: "from" }]);
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(resetFrom.disabled).toBe(true);

    fireEvent.click(namedButton("Undo"));
    expect(screen.getByText("Offset (0, 1) · Out 1")).toBeTruthy();
    expect(resetFrom.disabled).toBe(false);

    fireEvent.click(namedButton("Redo"));
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(resetFrom.disabled).toBe(true);

    // Non-zero standoff alone also enables Reset.
    showEndpointTab("To");
    fireEvent.click(namedButton("Out + (Increase To standoff)"));
    expect(screen.getByText("Offset (0, 0) · Out 1")).toBeTruthy();
    expect(namedButton("Reset To endpoint").disabled).toBe(false);
    fireEvent.click(namedButton("Reset To endpoint"));
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    expect(namedButton("Reset To endpoint").disabled).toBe(true);
  });

  it("0039-A4: disables attached offset, standoff, and reset controls while mutationsLocked and leaves global Arrow keys moving the selected shape", async () => {
    const adjusted: Description = {
      next_id: 4,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 14, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right", offset: { dx: 1, dy: 0 }, out: 1 },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 2, anchor: "left", offset: { dx: 0, dy: 1 }, out: 2 },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    };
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
    const spy = wrapWithSpy(() => openWasmSession(adjusted));
    render(<App openSession={spy.openSession} />);
    await flushStartup();

    // Select box 1 and confirm global ArrowRight still moves the box while a connector is present.
    selectShape(1, adjusted);
    spy.commands.length = 0;
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(spy.commands).toEqual([{ kind: "move", id: 1, by: { dx: 1, dy: 0 } }]);
    fireEvent.click(namedButton("Undo"));

    // Select the adjusted connector so Reset and Decrease standoff would be enabled when unlocked.
    selectShape(3, adjusted);
    expect(namedButton("Reset From endpoint").disabled).toBe(false);
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(false);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "add a box" } },
    );
    fireEvent.click(namedButton("Generate diagram"));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    for (const end of ["From", "To"] as const) {
      showEndpointTab(end);
      for (const direction of ["left", "up", "right", "down"]) {
        expect(namedButton(`Offset ${end} endpoint ${direction}`).disabled).toBe(true);
      }
      expect(namedButton(`Out − (Decrease ${end} standoff)`).disabled).toBe(true);
      expect(namedButton(`Out + (Increase ${end} standoff)`).disabled).toBe(true);
      expect(namedButton(`Reset ${end} endpoint`).disabled).toBe(true);
    }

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
    showEndpointTab("From");
    expect(namedButton("Reset From endpoint").disabled).toBe(false);
    expect(namedButton("Out − (Decrease From standoff)").disabled).toBe(false);
  });

  it("0039-A5: handles null no-op, thrown error, badge/#d= clearing, and draft persistence for resetEndpoint", async () => {
    const adjusted: Description = {
      next_id: 4,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 14, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right", offset: { dx: 1, dy: 0 }, out: 1 },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 2, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(sampleGenerateResponse(adjusted))),
    );

    let mode: "pass" | "null" | "throw" = "null";
    const wrappedOpen: OpenSession = (input) => {
      const inner = openSampleSession(input);
      return {
        footprint: () => inner.footprint(),
        render: (window) => inner.render(window),
        geometry: () => inner.geometry(),
        describe: () => inner.describe(),
        serialize: () => inner.serialize(),
        perform: (command) => {
          if (command.kind === "resetEndpoint") {
            if (mode === "null") {
              return { kind: "noop" };
            }
            if (mode === "throw") {
              throw new Error("wasm resetEndpoint exploded");
            }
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
      { target: { value: "draw adjusted connector" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    window.history.replaceState(null, "", "#d=keep-reset");
    selectShape(3, adjusted);
    expect(screen.getByText("Offset (1, 0) · Out 1")).toBeTruthy();

    fireEvent.click(namedButton("Reset From endpoint"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-reset");
    expect(screen.getByText("Offset (1, 0) · Out 1")).toBeTruthy();

    mode = "throw";
    fireEvent.click(namedButton("Reset From endpoint"));
    expect(screen.getByRole("alert").textContent).toContain("wasm resetEndpoint exploded");
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(window.location.hash).toBe("#d=keep-reset");
    expect(screen.getByText("Offset (1, 0) · Out 1")).toBeTruthy();

    mode = "pass";
    fireEvent.click(namedButton("Reset From endpoint"));
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");
    expect(screen.getByText("Offset (0, 0) · Out 0")).toBeTruthy();
    const saved = readDiagramDraft();
    expect(saved).not.toBeNull();
    const savedConnector = (JSON.parse(saved ?? "{}") as Description).shapes.find(
      (shape): shape is DescriptionConnectorShape => shape.kind === "connector",
    );
    expect(savedConnector?.from.at.kind).toBe("reference");
    if (savedConnector?.from.at.kind === "reference") {
      expect(savedConnector.from.at.offset ?? { dx: 0, dy: 0 }).toEqual({ dx: 0, dy: 0 });
      expect(savedConnector.from.at.out ?? 0).toBe(0);
    }
  });
});
