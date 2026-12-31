import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import { clickDiagramCell, readRenderedOrigin } from "./test/support/stage-hit-test.ts";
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

const CONNECTOR_DESCRIPTION: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 10, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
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
  ],
};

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

function openConnectorDescription(): OpenSession {
  return () => openWasmSession(CONNECTOR_DESCRIPTION);
}

function selectShape(id: number, description = CONNECTOR_DESCRIPTION): void {
  const cell = cellOwnedBy(description, id);
  clickCell(cell.row, cell.column);
}

function connectorEditor(): HTMLElement {
  return screen.getByTestId("connector-editor");
}

function showEndpointTab(label: "From" | "To"): void {
  fireEvent.click(within(connectorEditor()).getByRole("tab", { name: label }));
}

function anchorSelect(label: "From anchor" | "To anchor"): HTMLSelectElement {
  showEndpointTab(label.startsWith("To") ? "To" : "From");
  return screen.getByLabelText(label) as unknown as HTMLSelectElement;
}

function exitSelect(label: "From exit" | "To exit"): HTMLSelectElement {
  showEndpointTab(label.startsWith("To") ? "To" : "From");
  return screen.getByLabelText(label) as unknown as HTMLSelectElement;
}

function tipSelect(label: "From tip" | "To tip"): HTMLSelectElement {
  showEndpointTab(label.startsWith("To") ? "To" : "From");
  return screen.getByLabelText(label) as unknown as HTMLSelectElement;
}

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function optionValues(select: HTMLSelectElement): string[] {
  return Array.from(select.options).map((option) => option.value);
}

describe("App connector endpoint editor (spec 0033)", () => {
  it("0033-A1: renders the From/To editor inside Properties after Stroke only for a selected connector", async () => {
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();

    expect(screen.queryByTestId("connector-editor")).toBeNull();
    selectShape(1);
    expect(screen.getByTestId("status-selection").textContent).toContain("#1 ·");
    expect(screen.queryByTestId("connector-editor")).toBeNull();

    selectShape(3);
    const editor = connectorEditor();
    expect(screen.getByTestId("status-selection").textContent).toContain("#3 ·");
    const selected = screen.getByTestId("status-selection");
    const stroke = screen.getByLabelText("Stroke").closest(".stroke-control");
    if (stroke === null) {
      throw new Error("stroke control not found");
    }
    expect(
      editor.compareDocumentPosition(selected) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(stroke.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const swap = within(editor).getByRole("button", { name: /Swap ends/u });
    const tablist = within(editor).getByRole("tablist", { name: "Connector endpoints" });
    expect(swap.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(editor).getByRole("tab", { name: "From" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(within(editor).getByRole("tab", { name: "To" }).getAttribute("aria-selected")).toBe(
      "false",
    );
    expect(within(editor).queryByRole("group", { name: "To" })).toBeNull();

    const fromFieldset = within(editor).getByRole("group", { name: "From" });
    expect(within(fromFieldset).getByText("Attached · shape 1")).toBeTruthy();

    const fromAnchor = anchorSelect("From anchor");
    expect(fromAnchor.value).toBe("right");
    expect(optionValues(fromAnchor)).toEqual(["top", "right", "bottom", "left"]);
    expect(Array.from(fromAnchor.options).map((option) => option.textContent)).toEqual([
      "Top",
      "Right",
      "Bottom",
      "Left",
    ]);

    showEndpointTab("To");
    const toFieldset = within(editor).getByRole("group", { name: "To" });
    expect(within(toFieldset).getByText("Attached · shape 2")).toBeTruthy();
    expect(within(editor).queryByRole("group", { name: "From" })).toBeNull();
    expect(within(editor).getByRole("tab", { name: "To" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(anchorSelect("To anchor").value).toBe("left");
    expect(within(editor).queryByLabelText(/shape/i)).toBeNull();

    clickCell(0, 0);
    expect(screen.queryByTestId("connector-editor")).toBeNull();

    const lineDescription: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "line",
          id: 4,
          at: { x: 0, y: 0 },
          len: 4,
          orientation: "horizontal",
          stroke: "light",
        },
      ],
    };
    const lineFake = new FakeSession({
      description: lineDescription,
      owners: (window) =>
        Array.from({ length: window.height }, (_, row) =>
          Array.from({ length: window.width }, (_, column) =>
            row === 0 && column === 0 ? 4 : null,
          ),
        ),
    });
    cleanup();
    render(<App openSession={() => lineFake} />);
    await flushStartup();
    clickCell(0, 0);
    expect(screen.getByTestId("status-selection").textContent).toContain("#4 ·");
    expect(screen.queryByTestId("connector-editor")).toBeNull();
  });

  it("0046-A1: omits Attach and Change target buttons while keeping all direct fine-editing controls", async () => {
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);

    const editor = connectorEditor();
    expect(within(editor).queryByRole("button", { name: /Attach/i })).toBeNull();
    expect(within(editor).queryByRole("button", { name: /Change .* target/i })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();

    for (const end of ["From", "To"] as const) {
      showEndpointTab(end);
      expect(anchorSelect(`${end} anchor`).value).toBe(end === "From" ? "right" : "left");
      expect(within(editor).getByRole("group", { name: `Offset ${end} endpoint` })).toBeTruthy();
      expect(within(editor).getByRole("group", { name: `${end} standoff` })).toBeTruthy();
      expect(within(editor).getByRole("button", { name: `Reset ${end} endpoint` })).toBeTruthy();
      expect(
        within(editor).getByRole("button", { name: `Make ${end} endpoint a free point` }),
      ).toBeTruthy();
      expect(tipSelect(`${end} tip`)).toBeTruthy();
    }
    expect(within(editor).getByRole("button", { name: /Swap ends/u })).toBeTruthy();

    showEndpointTab("From");
    fireEvent.click(
      within(editor).getByRole("button", { name: "Make From endpoint a free point" }),
    );
    expect(exitSelect("From exit")).toBeTruthy();
    expect(within(editor).getByRole("group", { name: "Move From endpoint" })).toBeTruthy();
    fireEvent.change(tipSelect("From tip"), { target: { value: "glyph" } });
    expect(within(editor).getByLabelText("From custom glyph")).toBeTruthy();
  });

  it("0033-A2 0041-A7: changes a reference anchor with a single relaxed hang and records one atomic undo step", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);

    fireEvent.change(anchorSelect("From anchor"), { target: { value: "bottom" } });

    expect(performSpy).toHaveBeenCalledTimes(1);
    expect(performSpy).toHaveBeenCalledWith({
      kind: "hang",
      id: 3,
      end: "from",
      target: 1,
      anchor: "bottom",
    });
    expect(anchorSelect("From anchor").value).toBe("bottom");
    expect(screen.getByTestId("status-selection").textContent).toContain("#3 ·");
    expect(screen.getByTestId("canvas-dimensions")).toBeTruthy();

    fireEvent.click(namedButton("Undo"));
    expect(anchorSelect("From anchor").value).toBe("right");
    expect(screen.getByText("Attached · shape 1")).toBeTruthy();

    fireEvent.click(namedButton("Redo"));
    expect(anchorSelect("From anchor").value).toBe("bottom");
    expect(screen.getByTestId("status-selection").textContent).toContain("#3 ·");
  });

  it("0033-A2: Make free point detaches the endpoint and exit changes dispatch setEndpointLeaving", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);

    fireEvent.click(namedButton("Make From endpoint a free point"));
    expect(performSpy).toHaveBeenCalledWith({ kind: "detachEndpoint", id: 3, end: "from" });
    expect(screen.getByText(/Free point \(/)).toBeTruthy();
    expect(screen.queryByLabelText("From anchor")).toBeNull();
    expect(within(connectorEditor()).queryByLabelText(/shape/i)).toBeNull();
    expect(anchorSelect("To anchor").value).toBe("left");

    const exit = exitSelect("From exit");
    expect(optionValues(exit)).toEqual(["up", "right", "down", "left"]);
    expect(Array.from(exit.options).map((option) => option.textContent)).toEqual([
      "Up",
      "Right",
      "Down",
      "Left",
    ]);
    fireEvent.change(exit, { target: { value: "left" } });
    expect(performSpy).toHaveBeenCalledWith({
      kind: "setEndpointLeaving",
      id: 3,
      end: "from",
      leaving: "left",
    });
    expect(exitSelect("From exit").value).toBe("left");

    fireEvent.click(namedButton("Undo"));
    expect(exitSelect("From exit").value).not.toBe("left");
    fireEvent.click(namedButton("Undo"));
    expect(anchorSelect("From anchor").value).toBe("right");
  });

  it("0033-A3: arm and symbol tip selects list exact options, dispatch setEndpointTerminal and round-trip Undo/Redo", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);

    const fromTip = tipSelect("From tip");
    expect(fromTip.value).toBe("arm");
    expect(Array.from(fromTip.options).map((option) => [option.value, option.textContent])).toEqual(
      [
        ["arm", "None / Arm"],
        ["symbol:solid", "Solid"],
        ["symbol:outline", "Outline"],
        ["symbol:arrow", "Arrow"],
        ["symbol:ascii", "ASCII"],
        ["symbol:solid-pointer", "Solid pointer"],
        ["symbol:small-solid", "Small solid"],
        ["symbol:small-outline", "Small outline"],
        ["glyph", "Custom glyph"],
      ],
    );
    expect(tipSelect("To tip").value).toBe("symbol:solid");

    fireEvent.change(tipSelect("From tip"), { target: { value: "symbol:arrow" } });
    expect(performSpy).toHaveBeenCalledWith({
      kind: "setEndpointTerminal",
      id: 3,
      end: "from",
      terminal: { kind: "symbol", style: "arrow" },
    });
    expect(tipSelect("From tip").value).toBe("symbol:arrow");

    fireEvent.change(tipSelect("To tip"), { target: { value: "symbol:small-outline" } });
    expect(performSpy).toHaveBeenCalledWith({
      kind: "setEndpointTerminal",
      id: 3,
      end: "to",
      terminal: { kind: "symbol", style: "small-outline" },
    });
    expect(tipSelect("To tip").value).toBe("symbol:small-outline");

    fireEvent.change(tipSelect("From tip"), { target: { value: "arm" } });
    expect(performSpy).toHaveBeenCalledWith({
      kind: "setEndpointTerminal",
      id: 3,
      end: "from",
      terminal: { kind: "arm" },
    });
    expect(tipSelect("From tip").value).toBe("arm");

    fireEvent.click(namedButton("Undo"));
    expect(tipSelect("From tip").value).toBe("symbol:arrow");
    fireEvent.click(namedButton("Undo"));
    expect(tipSelect("To tip").value).toBe("symbol:solid");
    expect(tipSelect("From tip").value).toBe("symbol:arrow");
    fireEvent.click(namedButton("Undo"));
    expect(tipSelect("From tip").value).toBe("arm");
    fireEvent.click(namedButton("Redo"));
    expect(tipSelect("From tip").value).toBe("symbol:arrow");
  });

  it("0033-A1 0033-A3: shows an unknown symbol style as a selected disabled fallback and still applies a known style", async () => {
    const unknownDescription: Description = {
      next_id: 4,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 10, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right" },
            terminal: { kind: "symbol", style: "weird" },
          },
          to: {
            at: { kind: "reference", shape: 2, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    };
    const current: Description = structuredClone(unknownDescription);
    const owners = (window: { width: number; height: number }): (number | null)[][] =>
      Array.from({ length: window.height }, (_, row) =>
        Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 3 : null)),
      );
    const fake = new FakeSession({
      description: unknownDescription,
      owners,
      onDescribe: () => structuredClone(current),
      onPerform: (command) => {
        if (command.kind === "setEndpointTerminal" && command.id === 3) {
          const connector = current.shapes.find(
            (shape): shape is DescriptionConnectorShape =>
              shape.kind === "connector" && shape.id === 3,
          );
          if (connector !== undefined) {
            connector[command.end].terminal = command.terminal;
            return { kind: "applied", affected: 3 };
          }
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => fake} />);
    await flushStartup();
    clickCell(0, 0);

    const fromTip = tipSelect("From tip");
    expect(fromTip.value).toBe("symbol:weird");
    expect(fromTip.options[0]?.value).toBe("symbol:weird");
    expect(fromTip.options[0]?.textContent).toBe("Unknown: weird");
    expect(fromTip.options[0]?.disabled).toBe(true);
    expect(fromTip.options[0]?.selected).toBe(true);

    fireEvent.change(fromTip, { target: { value: "symbol:arrow" } });
    expect(fake.commands).toEqual([
      {
        kind: "setEndpointTerminal",
        id: 3,
        end: "from",
        terminal: { kind: "symbol", style: "arrow" },
      },
    ]);
    expect(tipSelect("From tip").value).toBe("symbol:arrow");
  });

  it("0033-A3: Custom glyph validates one grapheme, applies with Apply and Enter, and round-trips Undo/Redo", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);

    fireEvent.change(tipSelect("From tip"), { target: { value: "glyph" } });
    expect(tipSelect("From tip").value).toBe("glyph");
    const fromFieldset = within(connectorEditor()).getByRole("group", { name: "From" });
    const fromInput = within(fromFieldset).getByLabelText(
      "From custom glyph",
    ) as unknown as HTMLInputElement;
    expect(fromInput.value).toBe("");
    expect(within(connectorEditor()).getByRole("alert").textContent).toBe(
      "Enter exactly one glyph.",
    );
    const apply = within(fromFieldset).getByRole("button", {
      name: "Apply glyph",
    }) as unknown as HTMLButtonElement;
    expect(apply.disabled).toBe(true);

    fireEvent.change(fromInput, { target: { value: "ab" } });
    expect(apply.disabled).toBe(true);
    expect(within(connectorEditor()).getByRole("alert").textContent).toBe(
      "Enter exactly one glyph.",
    );

    fireEvent.change(fromInput, { target: { value: "@" } });
    expect(within(connectorEditor()).queryByRole("alert")).toBeNull();
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(performSpy).toHaveBeenCalledWith({
      kind: "setEndpointTerminal",
      id: 3,
      end: "from",
      terminal: { kind: "glyph", glyph: "@" },
    });
    expect(tipSelect("From tip").value).toBe("glyph");
    expect(
      (within(connectorEditor()).getByLabelText("From custom glyph") as unknown as HTMLInputElement)
        .value,
    ).toBe("@");

    fireEvent.click(namedButton("Undo"));
    expect(tipSelect("From tip").value).toBe("arm");
    expect(within(connectorEditor()).queryByLabelText("From custom glyph")).toBeNull();
    fireEvent.click(namedButton("Redo"));
    expect(tipSelect("From tip").value).toBe("glyph");
    expect(
      (within(connectorEditor()).getByLabelText("From custom glyph") as unknown as HTMLInputElement)
        .value,
    ).toBe("@");

    fireEvent.change(tipSelect("To tip"), { target: { value: "glyph" } });
    const toFieldset = within(connectorEditor()).getByRole("group", { name: "To" });
    const toInput = within(toFieldset).getByLabelText(
      "To custom glyph",
    ) as unknown as HTMLInputElement;
    expect(toInput.value).toBe("");
    fireEvent.change(toInput, { target: { value: "#" } });
    fireEvent.keyDown(toInput, { key: "Enter" });
    expect(performSpy).toHaveBeenCalledWith({
      kind: "setEndpointTerminal",
      id: 3,
      end: "to",
      terminal: { kind: "glyph", glyph: "#" },
    });
    expect(tipSelect("To tip").value).toBe("glyph");
  });

  it("0033-A3: a failed glyph command leaves the prior terminal selected", async () => {
    const owners = (window: { width: number; height: number }): (number | null)[][] =>
      Array.from({ length: window.height }, (_, row) =>
        Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 3 : null)),
      );
    const nullFake = new FakeSession({
      description: CONNECTOR_DESCRIPTION,
      owners,
      onPerform: () => ({ kind: "noop" }),
    });
    const first = render(<App openSession={() => nullFake} />);
    await flushStartup();
    clickCell(0, 0);
    fireEvent.change(tipSelect("From tip"), { target: { value: "glyph" } });
    const fromFieldset = within(connectorEditor()).getByRole("group", { name: "From" });
    const fromInput = within(fromFieldset).getByLabelText(
      "From custom glyph",
    ) as unknown as HTMLInputElement;
    fireEvent.change(fromInput, { target: { value: "@" } });
    fireEvent.click(within(fromFieldset).getByRole("button", { name: "Apply glyph" }));
    expect(nullFake.commands).toEqual([
      {
        kind: "setEndpointTerminal",
        id: 3,
        end: "from",
        terminal: { kind: "glyph", glyph: "@" },
      },
    ]);
    expect(tipSelect("From tip").value).toBe("arm");
    expect(within(connectorEditor()).queryByLabelText("From custom glyph")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();

    const throwFake = new FakeSession({
      description: CONNECTOR_DESCRIPTION,
      owners,
      onPerform: () => {
        throw new Error("glyph refused");
      },
    });
    render(<App openSession={() => throwFake} />);
    await flushStartup();
    clickCell(0, 0);
    fireEvent.change(tipSelect("From tip"), { target: { value: "glyph" } });
    const secondFieldset = within(connectorEditor()).getByRole("group", { name: "From" });
    const secondInput = within(secondFieldset).getByLabelText(
      "From custom glyph",
    ) as unknown as HTMLInputElement;
    fireEvent.change(secondInput, { target: { value: "@" } });
    fireEvent.click(within(secondFieldset).getByRole("button", { name: "Apply glyph" }));
    expect(screen.getByRole("alert").textContent).toContain("glyph refused");
    expect(tipSelect("From tip").value).toBe("arm");
    expect(within(connectorEditor()).queryByLabelText("From custom glyph")).toBeNull();
  });

  it("0033-A4: Swap ends dispatches invertTerminals, swaps only the tips and updates both selects", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);
    const originBefore = readRenderedOrigin();
    const swap = namedButton("Swap ends");
    expect(swap.title).toBe("Swap the tips of both ends");

    fireEvent.click(swap);

    expect(performSpy).toHaveBeenCalledWith({ kind: "invertTerminals", id: 3 });
    expect(tipSelect("From tip").value).toBe("symbol:solid");
    expect(tipSelect("To tip").value).toBe("arm");
    expect(anchorSelect("From anchor").value).toBe("right");
    expect(anchorSelect("To anchor").value).toBe("left");
    expect(readRenderedOrigin()).toEqual(originBefore);
    expect(screen.getByTestId("status-selection").textContent).toContain("#3 ·");

    fireEvent.click(namedButton("Undo"));
    expect(tipSelect("From tip").value).toBe("arm");
    expect(tipSelect("To tip").value).toBe("symbol:solid");

    fireEvent.click(namedButton("Redo"));
    expect(tipSelect("From tip").value).toBe("symbol:solid");
    expect(tipSelect("To tip").value).toBe("arm");
  });

  it("0033-A4: an accepted connector edit clears badge and hash, preserves origin, and edits after Undo/Redo clear the hash again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidate: JSON.stringify(CONNECTOR_DESCRIPTION),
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
    render(<App openSession={openSampleSession} />);
    await flushStartup();
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a connector" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    selectShape(3);
    window.history.replaceState(null, "", "#d=fake");
    const originBefore = readRenderedOrigin();

    fireEvent.click(namedButton("Swap ends"));

    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");
    expect(readRenderedOrigin()).toEqual(originBefore);
    expect(screen.getByTestId("status-selection").textContent).toMatch(/^#\d+ · Connector/u);
    expect(tipSelect("From tip").value).toBe("symbol:solid");

    fireEvent.click(namedButton("Undo"));
    expect(tipSelect("From tip").value).toBe("arm");
    fireEvent.click(namedButton("Redo"));
    expect(tipSelect("From tip").value).toBe("symbol:solid");

    window.history.replaceState(null, "", "#d=fake-again");
    fireEvent.change(tipSelect("From tip"), { target: { value: "symbol:arrow" } });
    expect(window.location.hash).toBe("");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(tipSelect("From tip").value).toBe("symbol:arrow");
  });

  it("0033-A5: null command is silent and snaps the select back; thrown command shows an alert and keeps state", async () => {
    const owners = (window: { width: number; height: number }): (number | null)[][] =>
      Array.from({ length: window.height }, (_, row) =>
        Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 3 : null)),
      );
    const nullFake = new FakeSession({
      description: CONNECTOR_DESCRIPTION,
      owners,
      onPerform: () => ({ kind: "noop" }),
    });
    const first = render(<App openSession={() => nullFake} />);
    await flushStartup();
    clickCell(0, 0);
    const rendersBefore = nullFake.renderCalls.length;
    fireEvent.change(anchorSelect("From anchor"), { target: { value: "bottom" } });
    expect(anchorSelect("From anchor").value).toBe("right");
    expect(nullFake.commands).toEqual([
      { kind: "hang", id: 3, end: "from", target: 1, anchor: "bottom" },
    ]);
    expect(nullFake.renderCalls.length).toBe(rendersBefore);
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();

    const throwFake = new FakeSession({
      description: CONNECTOR_DESCRIPTION,
      owners,
      onPerform: () => {
        throw new Error("anchor refused");
      },
    });
    render(<App openSession={() => throwFake} />);
    await flushStartup();
    clickCell(0, 0);
    fireEvent.change(anchorSelect("From anchor"), { target: { value: "bottom" } });
    expect(screen.getByRole("alert").textContent).toContain("anchor refused");
    expect(anchorSelect("From anchor").value).toBe("right");
    expect(throwFake.undoCalls).toBe(0);
  });

  it("0033-A5 0041-A7: invalid single-step re-anchor surfaces reason, snaps back, and leaves history untouched", async () => {
    const owners = (window: { width: number; height: number }): (number | null)[][] =>
      Array.from({ length: window.height }, (_, row) =>
        Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 3 : null)),
      );
    const fake = new FakeSession({
      description: CONNECTOR_DESCRIPTION,
      owners,
      canUndo: false,
      canRedo: false,
      onPerform: (command: Command) => {
        if (command.kind === "hang") {
          return { kind: "invalid", reason: "hang target invalid" };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => fake} />);
    await flushStartup();
    clickCell(0, 0);
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(true);

    fireEvent.change(anchorSelect("From anchor"), { target: { value: "bottom" } });

    expect(fake.commands).toEqual([
      { kind: "hang", id: 3, end: "from", target: 1, anchor: "bottom" },
    ]);
    expect(fake.undoCalls).toBe(0);
    expect(screen.getByRole("alert").textContent).toContain("hang target invalid");
    expect(anchorSelect("From anchor").value).toBe("right");
    expect(screen.getByTestId("status-selection").textContent).toContain("#3 ·");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(true);
  });

  it("0033-A5: connector controls are disabled while generation is in flight and run no command", async () => {
    const performSpy = vi.spyOn(
      (await import("monospace-wasm")).MonospaceSession.prototype,
      "perform",
    );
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
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    fireEvent.click(namedButton("Generate diagram"));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    for (const end of ["From", "To"] as const) {
      showEndpointTab(end);
      expect(anchorSelect(`${end} anchor`).disabled).toBe(true);
      expect(namedButton(`Make ${end} endpoint a free point`).disabled).toBe(true);
      expect(tipSelect(`${end} tip`).disabled).toBe(true);
    }
    expect(namedButton("Swap ends").disabled).toBe(true);
    fireEvent.change(anchorSelect("From anchor"), { target: { value: "bottom" } });
    fireEvent.change(tipSelect("From tip"), { target: { value: "symbol:arrow" } });
    fireEvent.click(namedButton("Swap ends"));
    expect(performSpy).not.toHaveBeenCalled();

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
    expect(anchorSelect("From anchor").disabled).toBe(false);
  });

  it("0049-A9: arrow keys on the From/To tabs move selection and focus between the tabs", async () => {
    render(<App openSession={openConnectorDescription()} />);
    await flushStartup();
    selectShape(3);

    const editor = connectorEditor();
    const fromTab = within(editor).getByRole("tab", {
      name: "From",
    }) as unknown as HTMLButtonElement;
    const toTab = within(editor).getByRole("tab", { name: "To" }) as unknown as HTMLButtonElement;

    fromTab.focus();
    fireEvent.keyDown(fromTab, { key: "ArrowRight" });
    expect(toTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(toTab);

    fireEvent.keyDown(toTab, { key: "ArrowLeft" });
    expect(fromTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(fromTab);

    expect(fireEvent.keyDown(fromTab, { key: "Enter" })).toBe(true);
    expect(fromTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(fromTab);
  });

  it("0033-A1: connector editor has the desktop styles and the mobile horizontal rail layout", () => {
    const desktop = readFileSync(join(process.cwd(), "src/styles/toolbar.css"), "utf8");
    const mobile = readFileSync(join(process.cwd(), "src/styles/responsive.css"), "utf8");
    expect(desktop).toContain(".connector-editor {");
    expect(desktop).toContain("grid-template-columns: 4.25rem minmax(0, 1fr);");
    expect(desktop).toContain(".connector-inline-error {");
    expect(desktop).toContain(".endpoint-tabs {");
    expect(desktop).toContain(".endpoint-tab {");
    expect(desktop).toContain(".connector-field-glyph {");
    expect(desktop).toContain(".connector-field-glyph label {");
    expect(desktop).toMatch(/\.connector-button\s*\{[^}]*width:\s*100%;/);
    expect(mobile).toContain("flex-direction: row;");
    expect(mobile).toContain("min-width: 7.5rem;");
    expect(mobile).toContain("white-space: nowrap;");
  });
});
