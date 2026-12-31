import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command, Description, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { createPictureGeometry } from "./session/picture-geometry.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { createPointerEvent, setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import {
  clientPointForCell,
  readRenderedOffsetPx,
  readRenderedOrigin,
  stubStageRect,
} from "./test/support/stage-hit-test.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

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
import { submitAiPrompt } from "./test/support/ai-modal.ts";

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

function boxOne(): Description["shapes"][number] {
  return { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" };
}

function boxTwo(): Description["shapes"][number] {
  return {
    kind: "box",
    id: 2,
    at: { x: 14, y: 0 },
    size: { width: 6, height: 3 },
    stroke: "light",
  };
}

function attachedConnectorDiagram(): Description {
  return {
    next_id: 4,
    shapes: [
      boxOne(),
      boxTwo(),
      {
        kind: "connector",
        id: 3,
        from: {
          at: { kind: "reference", shape: 1, anchor: "right" },
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 10, y: 1 },
          leaving: "left",
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      },
    ],
  };
}

function offsetAttachedDiagram(): Description {
  return {
    next_id: 4,
    shapes: [
      boxOne(),
      {
        kind: "connector",
        id: 3,
        from: {
          at: {
            kind: "reference",
            shape: 1,
            anchor: "right",
            offset: { dx: 1, dy: 0 },
            out: 1,
          },
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 12, y: 1 },
          leaving: "left",
          terminal: { kind: "arm" },
        },
        stroke: "light",
      },
    ],
  };
}

function freeConnectorDiagram(): Description {
  return {
    next_id: 4,
    shapes: [
      boxOne(),
      {
        kind: "connector",
        id: 3,
        from: {
          at: { kind: "point", x: 8, y: 1 },
          leaving: "right",
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 11, y: 1 },
          leaving: "left",
          terminal: { kind: "arm" },
        },
        stroke: "light",
      },
    ],
  };
}

function cellOwnedBy(description: Description, id: number): { row: number; column: number } {
  const session = openWasmSession(description);
  try {
    const picture = session.render({ x: -10, y: -10, width: 60, height: 30 });
    for (let localRow = 0; localRow < picture.owners.length; localRow += 1) {
      const cells = picture.owners[localRow] ?? [];
      for (let localCol = 0; localCol < cells.length; localCol += 1) {
        if (cells[localCol] === id) {
          return { row: -10 + localRow, column: -10 + localCol };
        }
      }
    }
  } finally {
    session.free();
  }
  throw new Error(`No cell owned by shape ${String(id)}`);
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

interface Point {
  clientX: number;
  clientY: number;
}

function down(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointerdown", {
        pointerId,
        button: buttonValue,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function move(stage: HTMLElement, pointerId: number, point: Point): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointermove", {
        pointerId,
        button: 0,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function up(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointerup", {
        pointerId,
        button: buttonValue,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function clickCell(stage: HTMLElement, row: number, column: number): void {
  const point = clientPointForCell(row, column);
  down(stage, 1, point);
  up(stage, 1, point);
  fireEvent.click(stage, point);
}

function submitPrompt(_container: HTMLElement, prompt: string): void {
  submitAiPrompt(prompt);
}

function stubDeferredFetch(): { reject: (error: unknown) => void } {
  const deferred: { reject: ((error: unknown) => void) | null } = { reject: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((_resolve, reject) => {
          deferred.reject = reject;
        }),
    ),
  );
  return {
    reject: (error) => {
      deferred.reject?.(error);
    },
  };
}

function showEndpointTab(label: "From" | "To"): void {
  const editor = screen.getByTestId("connector-editor");
  fireEvent.click(within(editor).getByRole("tab", { name: label }));
}

function connectorEditorFieldGroup(label: string): HTMLElement {
  if (label === "From" || label === "To") {
    showEndpointTab(label);
  }
  const editor = screen.getByTestId("connector-editor");
  return within(editor).getByRole("group", { name: label });
}

function anchorSelect(label: string): HTMLSelectElement {
  showEndpointTab(label.startsWith("To") ? "To" : "From");
  return screen.getByLabelText(label) as unknown as HTMLSelectElement;
}

function fakeInvalidConnectorSession(perform: (command: Command) => void): FakeSession {
  const description: Description = {
    next_id: 4,
    shapes: [
      boxOne(),
      {
        kind: "connector",
        id: 3,
        from: {
          at: { kind: "reference", shape: 1, anchor: "right" },
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 10, y: 1 },
          leaving: "left",
          terminal: { kind: "arm" },
        },
        stroke: "light",
      },
    ],
  };
  const geometry = createPictureGeometry([
    {
      id: 1,
      kind: "box",
      bounds: { x: 0, y: 0, width: 6, height: 3 },
      anchors: [] as never,
    },
    {
      id: 3,
      kind: "connector",
      from: { terminalCell: { x: 5, y: 1 }, anchorCell: { x: 5, y: 1 }, leaving: "right" },
      to: { terminalCell: { x: 10, y: 1 }, anchorCell: null, leaving: "left" },
    },
  ]);
  return new FakeSession({
    description,
    footprint: { min: { x: 0, y: 0 }, max: { x: 10, y: 2 } },
    geometry: geometry.all(),
    renderText: (window: WindowRect) =>
      Array.from({ length: window.height }, () => " ".repeat(window.width)).join("\n"),
    owners: (window: WindowRect) =>
      Array.from({ length: window.height }, (_row, rowIndex) =>
        Array.from({ length: window.width }, (_col, colIndex) => {
          const x = window.x + colIndex;
          const y = window.y + rowIndex;
          if (y === 1 && x >= 5 && x <= 10) {
            return 3;
          }
          return x >= 0 && x <= 5 && y >= 0 && y <= 2 ? 1 : null;
        }),
      ),
    onPreview: () => ({ kind: "invalid", reason: "cannot place endpoint" }),
    onPerform: (command: Command) => {
      perform(command);
      return { kind: "applied", affected: 0 };
    },
  });
}

describe("App direct pointer connectors (spec 0044)", () => {
  setupPointerEventsSupport();

  it("0044-A1: selecting a connector draws terminal handles without a frame and highlights a shifted anchorCell", () => {
    const diagram = attachedConnectorDiagram();
    const connectorCell = cellOwnedBy(diagram, 3);
    render(<App openSession={() => openWasmSession(diagram)} />);
    const stage = stubStageRect();
    clickCell(stage, connectorCell.row, connectorCell.column);
    expect(selectedText()).toBe("Selected shape: 3");
    const overlay = screen.getByTestId("canvas-overlay");
    expect(overlay.querySelector("[data-overlay-frame]")).toBeNull();
    expect(overlay.querySelector("[data-handle]")).toBeNull();
    expect(overlay.querySelector('[data-terminal="from"]')?.getAttribute("data-filled")).toBe(
      "true",
    );
    expect(overlay.querySelector('[data-terminal="to"]')?.getAttribute("data-filled")).toBe(
      "false",
    );
    expect(overlay.querySelector("[data-anchor-ring]")).toBeNull();
    expect(screen.getByTestId("connector-editor")).toBeTruthy();

    cleanup();
    const offsetDiagram = offsetAttachedDiagram();
    render(<App openSession={() => openWasmSession(offsetDiagram)} />);
    const offsetStage = stubStageRect();
    const offsetConnectorCell = cellOwnedBy(offsetDiagram, 3);
    clickCell(offsetStage, offsetConnectorCell.row, offsetConnectorCell.column);
    const offsetOverlay = screen.getByTestId("canvas-overlay");
    const ring = offsetOverlay.querySelector('[data-anchor-ring="from"]');
    expect(ring).not.toBeNull();
    const origin = readRenderedOrigin();
    const offset = readRenderedOffsetPx();
    expect(ring?.getAttribute("cx")).toBe(String(offset.x + (5 - origin.x) * 10 + 5));
    expect(ring?.getAttribute("cy")).toBe(String(offset.y + (1 - origin.y) * 20 + 10));
    expect(offsetOverlay.querySelector('[data-terminal="from"]')?.getAttribute("cx")).toBe(
      String(offset.x + (7 - origin.x) * 10 + 5),
    );
  });

  it("0050-A5: uses terminal cursors only for draggable terminals and gives pan priority", () => {
    render(<App openSession={() => openWasmSession(attachedConnectorDiagram())} />);
    const stage = stubStageRect();
    const from = clientPointForCell(1, 5);
    move(stage, 1, from);
    expect(stage.style.cursor).toBe("default");
    clickCell(stage, 1, 5);
    expect(selectedText()).toBe("Selected shape: 3");

    move(stage, 1, from);
    expect(stage.style.cursor).toBe("grab");
    down(stage, 1, from);
    expect(stage.style.cursor).toBe("grabbing");
    up(stage, 1, from);

    const to = clientPointForCell(1, 10);
    move(stage, 2, to);
    expect(stage.style.cursor).toBe("grab");
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    down(stage, 2, to);
    expect(stage.style.cursor).toBe("grabbing");
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    up(stage, 2, to);
    fireEvent.keyUp(window, { key: " ", code: "Space" });
  });

  it("0044-A5 0044-A9: dragging a terminal onto a new anchor previews live, commits one hang step, and syncs the editor", () => {
    render(<App openSession={() => openWasmSession(attachedConnectorDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    clickCell(stage, 1, 5);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(within(connectorEditorFieldGroup("To")).getByText(/Free point/)).toBeTruthy();

    const start = clientPointForCell(1, 10);
    const adjacent = clientPointForCell(1, 13);
    const end = clientPointForCell(1, 14);
    down(stage, 1, start);
    // Crossing through anchor.cell + leaving onto anchor.cell keeps the live preview and commits.
    move(stage, 1, adjacent);
    expect(screen.getByTestId("drag-badge").textContent).toBe("to → #2 left");
    const overlay = screen.getByTestId("canvas-overlay");
    expect(overlay.querySelector('[data-snap-anchor="2-left"]')).not.toBeNull();
    // 0050-A6: the terminal drag highlights the destination alongside the live preview.
    expect(overlay.querySelector('[data-snap-target-outline="2"]')).not.toBeNull();
    expect(overlay.querySelectorAll("[data-near-anchor]")).toHaveLength(4);
    const previewed = pictureText();
    expect(previewed).not.toBe(before);

    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").textContent).toBe("to → #2 left");
    expect(overlay.querySelector('[data-snap-anchor="2-left"]')).not.toBeNull();
    expect(pictureText()).toBe(previewed);

    up(stage, 1, end);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(overlay.querySelector("[data-snap-target-outline]")).toBeNull();
    expect(pictureText()).toBe(previewed);
    expect(within(connectorEditorFieldGroup("To")).getByText("Attached · shape 2")).toBeTruthy();
    expect(anchorSelect("To anchor").value).toBe("left");
    expect(button("Undo").disabled).toBe(false);

    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
    expect(within(connectorEditorFieldGroup("To")).getByText(/Free point/)).toBeTruthy();
  });

  it("0044-A6: dragging a terminal into free space commits setEndpointPoint and one Undo restores it", () => {
    render(<App openSession={() => openWasmSession(attachedConnectorDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    clickCell(stage, 1, 5);

    const start = clientPointForCell(1, 10);
    const end = clientPointForCell(1, 8);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").textContent).toBe("to (8, 1)");
    const overlay = screen.getByTestId("canvas-overlay");
    expect(overlay.querySelector("[data-snap-anchor]")).toBeNull();
    const previewed = pictureText();
    expect(previewed).not.toBe(before);

    up(stage, 1, end);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(pictureText()).toBe(previewed);
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
  });

  it("0044-A6: an invalid preview shows the invalid badge and emits zero perform calls on release", () => {
    const performSpy = vi.fn();
    const fake = fakeInvalidConnectorSession(performSpy);
    render(<App openSession={() => fake} />);
    const stage = stubStageRect();
    const before = pictureText();
    clickCell(stage, 1, 10);
    expect(selectedText()).toBe("Selected shape: 3");

    const start = clientPointForCell(1, 10);
    const end = clientPointForCell(1, 8);
    down(stage, 1, start);
    move(stage, 1, end);
    // 0050-A7: preserve the session's specific refusal in the invalid badge.
    expect(screen.getByTestId("drag-badge").textContent).toBe("to · cannot place endpoint");
    expect(screen.getByTestId("drag-badge").className).toContain("is-invalid");
    const overlay = screen.getByTestId("canvas-overlay");
    expect(overlay.querySelector("[data-snap-anchor]")).toBeNull();
    up(stage, 1, end);
    expect(performSpy).not.toHaveBeenCalled();
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
  });

  it("0044-A4: dropping an attached terminal onto its original anchor emits no perform and keeps offset and out", () => {
    const diagram = offsetAttachedDiagram();
    render(<App openSession={() => openWasmSession(diagram)} />);
    const stage = stubStageRect();
    const before = pictureText();
    const connectorCell = cellOwnedBy(diagram, 3);
    clickCell(stage, connectorCell.row, connectorCell.column);
    expect(selectedText()).toBe("Selected shape: 3");

    const start = clientPointForCell(1, 7);
    const end = clientPointForCell(1, 5);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").textContent).toBe("from → #1 right");
    expect(pictureText()).toBe(before);
    up(stage, 1, end);
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
    const fromFieldset = connectorEditorFieldGroup("From");
    expect(within(fromFieldset).getByText("Attached · shape 1")).toBeTruthy();
    expect(within(fromFieldset).getByText("Offset (1, 0) · Out 1")).toBeTruthy();
    const overlay = screen.getByTestId("canvas-overlay");
    expect(overlay.querySelector('[data-anchor-ring="from"]')).not.toBeNull();
  });

  it("0044-A7: a free connector body drags with a signed delta badge and one move step; attached bodies only select", () => {
    render(<App openSession={() => openWasmSession(freeConnectorDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(1, 9);
    const end = clientPointForCell(1, 11);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(screen.getByTestId("drag-badge").textContent).toBe("(+2, 0)");
    const previewed = pictureText();
    expect(previewed).not.toBe(before);
    up(stage, 1, end);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(pictureText()).toBe(previewed);
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);

    cleanup();
    render(<App openSession={() => openWasmSession(attachedConnectorDiagram())} />);
    const attachedStage = stubStageRect();
    const attachedBefore = pictureText();
    const bodyStart = clientPointForCell(1, 8);
    const bodyEnd = clientPointForCell(1, 10);
    down(attachedStage, 2, bodyStart);
    move(attachedStage, 2, bodyEnd);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(pictureText()).toBe(attachedBefore);
    up(attachedStage, 2, bodyEnd);
    fireEvent.click(attachedStage, bodyEnd);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(button("Undo").disabled).toBe(true);
  });

  it("0044-A8: middle-button pan and Escape/blur/right-click cancellation leave connector history untouched", () => {
    render(<App openSession={() => openWasmSession(attachedConnectorDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    clickCell(stage, 1, 5);
    expect(selectedText()).toBe("Selected shape: 3");

    const initialOrigin = readRenderedOrigin();
    const terminalPoint = clientPointForCell(1, 10);
    down(stage, 1, terminalPoint, 1);
    move(stage, 1, { clientX: terminalPoint.clientX + 30, clientY: terminalPoint.clientY });
    up(stage, 1, { clientX: terminalPoint.clientX + 30, clientY: terminalPoint.clientY }, 1);
    expect(readRenderedOrigin().x).toBe(initialOrigin.x - 3);
    const panned = pictureText();
    expect(panned).not.toBe(before);
    expect(button("Undo").disabled).toBe(true);
    expect(screen.queryByTestId("drag-badge")).toBeNull();

    const startPoint = clientPointForCell(1, 10);
    const endPoint = clientPointForCell(1, 12);
    down(stage, 2, startPoint);
    move(stage, 2, endPoint);
    expect(pictureText()).not.toBe(panned);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(pictureText()).toBe(panned);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(button("Undo").disabled).toBe(true);
    up(stage, 2, endPoint);

    down(stage, 3, startPoint);
    move(stage, 3, endPoint);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(pictureText()).toBe(panned);
    expect(button("Undo").disabled).toBe(true);
    up(stage, 3, endPoint);

    down(stage, 4, startPoint);
    move(stage, 4, endPoint);
    down(stage, 4, endPoint, 2);
    expect(pictureText()).toBe(panned);
    expect(button("Undo").disabled).toBe(true);
    up(stage, 4, endPoint);
  });

  it("0044-A9: AI flight blocks connector drags while pan stays live", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(
      <App openSession={() => openWasmSession(attachedConnectorDiagram())} />,
    );
    const stage = stubStageRect();
    const before = pictureText();
    clickCell(stage, 1, 5);
    expect(selectedText()).toBe("Selected shape: 3");

    const start = clientPointForCell(1, 10);
    const end = clientPointForCell(1, 14);
    submitPrompt(container, "draw a login box");
    await waitFor(() => {
      expect(screen.getByTestId("prompt-spinner")).toBeTruthy();
    });
    down(stage, 1, start);
    move(stage, 1, end);
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    up(stage, 1, end);

    const lockedOrigin = readRenderedOrigin();
    const emptyPoint = clientPointForCell(10, 10);
    down(stage, 2, emptyPoint);
    move(stage, 2, { clientX: emptyPoint.clientX - 40, clientY: emptyPoint.clientY });
    up(stage, 2, { clientX: emptyPoint.clientX - 40, clientY: emptyPoint.clientY });
    expect(readRenderedOrigin().x).toBe(lockedOrigin.x + 4);

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("could not reach the generation");
    });
  });
});
