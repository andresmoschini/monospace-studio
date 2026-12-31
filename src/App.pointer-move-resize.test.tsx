import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Command,
  Description,
  DiagramSession,
  ShapeGeometry,
  WindowRect,
} from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { createPictureGeometry } from "./session/picture-geometry.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { createPointerEvent, setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import {
  clickDiagramCell,
  clientPointForCell,
  panViewportByWheel,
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

// cspell:words nwse nesw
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

function boxAndLineDiagram(): Description {
  return {
    next_id: 3,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
      {
        kind: "line",
        id: 2,
        at: { x: 10, y: 5 },
        len: 4,
        orientation: "horizontal",
        stroke: "light",
      },
    ],
  };
}

function boxDiagram(): Description {
  return {
    next_id: 2,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
    ],
  };
}

function twoBoxesDiagram(): Description {
  return {
    next_id: 3,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
      { kind: "box", id: 2, at: { x: 12, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
    ],
  };
}

function lineDiagram(): Description {
  return {
    next_id: 2,
    shapes: [
      {
        kind: "line",
        id: 1,
        at: { x: 10, y: 5 },
        len: 4,
        orientation: "horizontal",
        stroke: "light",
      },
    ],
  };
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

function resizeHandles(overlay: HTMLElement): (string | null)[] {
  return Array.from(overlay.querySelectorAll("[data-handle]"), (handle) =>
    handle.getAttribute("data-handle"),
  );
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

function dragCells(
  stage: HTMLElement,
  from: { row: number; column: number },
  to: { row: number; column: number },
  pointerId = 1,
): void {
  const start = clientPointForCell(from.row, from.column);
  const end = clientPointForCell(to.row, to.column);
  down(stage, pointerId, start);
  move(stage, pointerId, end);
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

function fakeGeometry(): readonly ShapeGeometry[] {
  return [
    {
      id: 1,
      kind: "box",
      bounds: { x: 0, y: 0, width: 6, height: 3 },
      anchors: [] as never,
    },
  ];
}

function ownerGrid(window: WindowRect): (number | null)[][] {
  return Array.from({ length: window.height }, (_row, rowIndex) =>
    Array.from({ length: window.width }, (_col, colIndex) => {
      const x = window.x + colIndex;
      const y = window.y + rowIndex;
      return x >= 0 && x <= 5 && y >= 0 && y <= 2 ? 1 : null;
    }),
  );
}

function blankText(window: WindowRect): string {
  return Array.from({ length: window.height }, () => " ".repeat(window.width)).join("\n");
}

function fakeDragSession(options: {
  onPreview?: (command: Command, window: WindowRect) => ReturnType<DiagramSession["preview"]>;
  onPerform?: (command: Command) => ReturnType<DiagramSession["perform"]>;
}): FakeSession {
  return new FakeSession({
    description: boxDiagram(),
    footprint: { min: { x: 0, y: 0 }, max: { x: 5, y: 2 } },
    geometry: fakeGeometry(),
    renderText: blankText,
    owners: ownerGrid,
    onPreview:
      options.onPreview ??
      (() => ({
        kind: "applied",
        affected: 1,
        picture: { text: "preview!", owners: [] },
        geometry: createPictureGeometry(fakeGeometry()),
      })),
    onPerform: options.onPerform ?? (() => ({ kind: "applied", affected: 1 })),
  });
}

describe("App direct pointer move and resize (spec 0043)", () => {
  setupPointerEventsSupport();

  it("0016-A1 0043-A1 0050-A1 0050-A4: selecting a box or line shows handles and a pill while retaining the inline mark", () => {
    render(<App openSession={() => openWasmSession(boxAndLineDiagram())} />);
    clickDiagramCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    const pre = screen.getByTestId("diagram-output");
    const overlay = screen.getByTestId("canvas-overlay");
    expect(overlay.parentElement).toBe(pre.parentElement);
    expect(pre.querySelector("mark.diagram-selection")).not.toBeNull();
    expect(resizeHandles(overlay)).toEqual(["nw", "ne", "sw", "se", "n", "e", "s", "w"]);
    expect(overlay.querySelectorAll("[data-edge], .canvas-overlay-edge")).toHaveLength(0);
    expect(overlay.querySelectorAll("[data-anchor], [data-terminal]")).toHaveLength(0);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(screen.getByTestId("selection-pill").textContent).toBe("Box #1 · 6×3");

    clickDiagramCell(5, 10);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(resizeHandles(overlay)).toEqual(["w", "e"]);
    const pill = screen.getByTestId("selection-pill");
    expect(pill.textContent).toBe("Line #2 · len 4");
    expect(pill.getAttribute("data-above")).toBe("true");
    expect(Number.parseFloat(pill.style.top)).toBe(
      Number(overlay.querySelector("[data-overlay-frame]")?.getAttribute("y")) - 8,
    );
  });

  it("0050-A1: a 4×3 box hides north/south at 100% and both midpoint pairs at 75%", () => {
    const diagram: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    render(<App openSession={() => openWasmSession(diagram)} />);
    clickDiagramCell(0, 1);
    const overlay = screen.getByTestId("canvas-overlay");
    expect(resizeHandles(overlay)).toEqual(["nw", "ne", "sw", "se", "e", "w"]);
    fireEvent.click(button("Zoom out"));
    expect(resizeHandles(overlay)).toEqual(["nw", "ne", "sw", "se", "e", "w"]);
    fireEvent.click(button("Zoom out"));
    expect(resizeHandles(overlay)).toEqual(["nw", "ne", "sw", "se"]);
  });

  it("0050-A2: dragging the remaining box border or hollow interior moves instead of resizing", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    clickDiagramCell(0, 1);
    const stage = stubStageRect();
    const border = clientPointForCell(0, 1);
    const interior = clientPointForCell(1, 2);
    const before = pictureText();
    for (const [pointerId, start] of [border, interior].entries()) {
      const end = { ...start, clientX: start.clientX + 20 };
      move(stage, pointerId, start);
      expect(stage.style.cursor).toBe("move");
      down(stage, pointerId, start);
      move(stage, pointerId, end);
      expect(stage.style.cursor).toBe("move");
      expect(screen.getByTestId("drag-badge").textContent).toBe("(2, 0)");
      expect(screen.getByTestId("selection-pill").textContent).toBe("Box #1 · 6×3");
      up(stage, pointerId, end);
      expect(pictureText()).not.toBe(before);
      fireEvent.click(button("Undo"));
      expect(pictureText()).toBe(before);
    }
  });

  it("0050-A4: selects attached and free connectors and restores the pill after changing tools", () => {
    const diagram = boxAndLineDiagram();
    const end = { terminal: { kind: "arm" } } as const;
    diagram.next_id = 5;
    diagram.shapes.push(
      {
        id: 3,
        kind: "connector",
        from: { ...end, at: { kind: "reference", shape: 1, anchor: "right" } },
        to: { ...end, at: { kind: "reference", shape: 2, anchor: "left" } },
        stroke: "light",
      },
      {
        id: 4,
        kind: "connector",
        from: { ...end, at: { kind: "point", x: 4, y: 8 }, leaving: "right" },
        to: { ...end, at: { kind: "point", x: 12, y: 8 }, leaving: "left" },
        stroke: "light",
      },
    );
    render(<App openSession={() => openWasmSession(diagram)} />);
    clickDiagramCell(1, 6);
    expect(screen.getByTestId("selection-pill").textContent).toBe("Connector #3 · #1 → #2");
    clickDiagramCell(8, 8);
    expect(screen.getByTestId("selection-pill").textContent).toBe("Connector #4 · free");
    const stage = stubStageRect();
    for (const tool of ["Box", "Line", "Connector"]) {
      fireEvent.click(button(tool));
      expect(stage.style.cursor).toBe("crosshair");
      expect(
        stage.querySelector("[data-overlay-frame], [data-handle], [data-terminal]"),
      ).toBeNull();
      expect(screen.queryByTestId("selection-pill")).toBeNull();
      expect(stage.querySelector("mark.diagram-selection")).not.toBeNull();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByTestId("selection-pill").textContent).toBe("Connector #4 · free");
    }
    expect(button("Undo").disabled).toBe(true);
  });

  it("0043-A2: dragging an unselected box past 4px selects it, previews live, and commits one move on release", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(0, 2);
    const end = clientPointForCell(0, 4);

    down(stage, 1, start);
    move(stage, 1, end);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByTestId("drag-badge").textContent).toBe("(2, 0)");
    const previewed = pictureText();
    expect(previewed).not.toBe(before);
    const overlay = screen.getByTestId("canvas-overlay");
    expect(resizeHandles(overlay)).toHaveLength(8);

    up(stage, 1, end);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(pictureText()).toBe(previewed);

    // The synthetic click after a drag is suppressed: selection stays box 1.
    fireEvent.click(stage, end);
    expect(selectedText()).toBe("Selected shape: 1");

    // One Undo step restores the pre-drag picture.
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
  });

  it("0043-A2 0043-A6: suppresses the synthetic click after a shrinking resize and after a Space pan", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    clickDiagramCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const start = clientPointForCell(1, 0);
    const end = clientPointForCell(1, 10);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").textContent).toBe("2 × 3");
    up(stage, 1, end);
    expect(selectedText()).toBe("Selected shape: 1");
    // The pointerup cell is outside the shrunken box; the synthetic click must not deselect it.
    fireEvent.click(stage, end);
    expect(selectedText()).toBe("Selected shape: 1");

    // If a drag finishes without emitting a synthetic click, a new pointerdown clears stale
    // suppression so a fresh click on the empty cell deselects normally.
    const nextStart = clientPointForCell(1, 5);
    const nextEnd = clientPointForCell(1, 0);
    down(stage, 2, nextStart);
    move(stage, 2, nextEnd);
    up(stage, 2, nextEnd);
    down(stage, 3, nextEnd);
    up(stage, 3, nextEnd);
    fireEvent.click(stage, nextEnd);
    expect(selectedText()).toBe("No shape selected");

    cleanup();
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const panStage = stubStageRect();
    const panStart = clientPointForCell(1, 2);
    const panEnd = { clientX: panStart.clientX - 40, clientY: panStart.clientY - 20 };
    const main = screen.getByRole("main", { name: "Diagram canvas" });
    fireEvent.keyDown(main, { code: "Space", key: " " });
    down(panStage, 1, panStart);
    move(panStage, 1, panEnd);
    up(panStage, 1, panEnd);
    fireEvent.keyUp(main, { code: "Space", key: " " });
    expect(selectedText()).toBe("No shape selected");
    // The end point still projects onto box 1; camera-only click suppression must keep selection empty.
    fireEvent.click(panStage, panEnd);
    expect(selectedText()).toBe("No shape selected");
  });

  it("0043-A3: a short click below 4px keeps native click and double-click intact", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const stage = stubStageRect();
    const captureSpy = vi.spyOn(Element.prototype, "setPointerCapture");
    const before = pictureText();
    const point = clientPointForCell(0, 2);

    down(stage, 1, point);
    move(stage, 1, { clientX: point.clientX + 2, clientY: point.clientY });
    up(stage, 1, { clientX: point.clientX + 2, clientY: point.clientY });
    expect(captureSpy).not.toHaveBeenCalled();
    fireEvent.click(stage, point);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);

    // Double-click on the box still opens the text editor dialog.
    const corner = clientPointForCell(0, 0);
    down(stage, 2, corner);
    up(stage, 2, corner);
    down(stage, 2, corner);
    up(stage, 2, corner);
    fireEvent.doubleClick(stage, corner);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Box text")).toBeTruthy();
    fireEvent.click(button("Cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("0043-A3: dropping a drag back at delta (0, 0) emits zero perform calls", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(0, 2);
    const far = clientPointForCell(0, 4);

    down(stage, 1, start);
    move(stage, 1, far);
    expect(pictureText()).not.toBe(before);
    move(stage, 1, start);
    up(stage, 1, start);
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(button("Undo").disabled).toBe(true);
  });

  it("0043-A4 0043-A5 0050-A2: resizing corners and midpoints uses directional cursors, clamps, and commits atomically", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    clickDiagramCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();

    // South-east corner widens and grows: resize from origin-fixed edge.
    move(stage, 1, clientPointForCell(2, 5));
    expect(stage.style.cursor).toBe("nwse-resize");
    dragCells(stage, { row: 2, column: 5 }, { row: 3, column: 7 });
    expect(stage.style.cursor).toBe("nwse-resize");
    expect(screen.getByTestId("drag-badge").textContent).toBe("8 × 4");
    const previewed = pictureText();
    expect(previewed).not.toBe(before);
    up(stage, 1, clientPointForCell(3, 7));
    expect(pictureText()).toBe(previewed);
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);

    // North-west corner emits batch([move, resize]) as one Undo step.
    dragCells(stage, { row: 0, column: 0 }, { row: -1, column: -1 });
    expect(screen.getByTestId("drag-badge").textContent).toBe("7 × 4");
    up(stage, 1, clientPointForCell(-1, -1));
    expect(pictureText()).not.toBe(before);
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);

    // West edge dragged past minWidth clamps at width 2 and keeps the east edge fixed, even when
    // dragging further into cells that produce the same clamped command.
    move(stage, 1, clientPointForCell(1, 0));
    expect(stage.style.cursor).toBe("ew-resize");
    dragCells(stage, { row: 1, column: 0 }, { row: 1, column: 10 });
    expect(stage.style.cursor).toBe("ew-resize");
    expect(screen.getByTestId("drag-badge").textContent).toBe("2 × 3");
    const clampedPreview = pictureText();
    expect(clampedPreview).not.toBe(before);
    move(stage, 1, clientPointForCell(2, 11));
    expect(pictureText()).toBe(clampedPreview);
    expect(screen.getByTestId("drag-badge").textContent).toBe("2 × 3");
    up(stage, 1, clientPointForCell(2, 11));
    expect(pictureText()).toBe(clampedPreview);
    expect(button("Undo").disabled).toBe(false);
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
  });

  it("0043-A4: resizing a line endpoint previews len N along its active axis and commits one step", () => {
    render(<App openSession={() => openWasmSession(lineDiagram())} />);
    clickDiagramCell(5, 10);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();
    dragCells(stage, { row: 5, column: 13 }, { row: 8, column: 15 });
    expect(screen.getByTestId("drag-badge").textContent).toBe("len 6");
    const previewed = pictureText();
    expect(previewed).not.toBe(before);
    up(stage, 1, clientPointForCell(8, 15));
    expect(pictureText()).toBe(previewed);
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
  });

  it("0043-A6: clamps the pointer to the visible stage and captures/releases the pointer defensively", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const stage = stubStageRect();
    const setCapture = vi.spyOn(Element.prototype, "setPointerCapture");
    const releaseCapture = vi.spyOn(Element.prototype, "releasePointerCapture");
    const before = pictureText();
    const start = clientPointForCell(0, 2);
    down(stage, 1, start);
    move(stage, 1, { clientX: -500, clientY: -500 });
    expect(setCapture).toHaveBeenCalledWith(1);
    expect(screen.getByTestId("drag-badge")).toBeTruthy();
    expect(pictureText()).not.toBe(before);
    up(stage, 1, { clientX: -500, clientY: -500 });
    expect(releaseCapture).toHaveBeenCalledWith(1);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
  });

  it("0043-A6: cancels an active drag when the camera or metrics change mid-drag", () => {
    const fake = new FakeSession({
      description: boxDiagram(),
      footprint: { min: { x: 0, y: 0 }, max: { x: 5, y: 2 } },
      geometry: fakeGeometry(),
      renderText: () => "CONFIRMED",
      owners: ownerGrid,
      onPreview: () => ({
        kind: "applied",
        affected: 1,
        picture: { text: "PREVIEW", owners: [] },
        geometry: createPictureGeometry(fakeGeometry()),
      }),
      onPerform: () => ({ kind: "applied", affected: 1 }),
    });
    render(<App openSession={() => fake} />);
    const stage = stubStageRect();
    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    const releaseCapture = vi.spyOn(Element.prototype, "releasePointerCapture");
    expect(pictureText()).toBe("CONFIRMED");

    const start = clientPointForCell(1, 2);
    const end = clientPointForCell(1, 4);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingMove");
    expect(pictureText()).toBe("PREVIEW");
    expect(screen.getByTestId("drag-badge")).toBeTruthy();

    fireEvent.click(button("Zoom in"));
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    expect(pictureText()).toBe("CONFIRMED");
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(releaseCapture).toHaveBeenCalledWith(1);
    expect(stage.hasPointerCapture(1)).toBe(false);
    up(stage, 1, end);
    expect(pictureText()).toBe("CONFIRMED");

    const startPan = clientPointForCell(1, 2);
    const endPan = clientPointForCell(1, 4);
    down(stage, 2, startPan);
    move(stage, 2, endPan);
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingMove");
    expect(pictureText()).toBe("PREVIEW");

    act(() => {
      panViewportByWheel(viewport, 120, 0);
    });
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    expect(pictureText()).toBe("CONFIRMED");
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(releaseCapture).toHaveBeenCalledWith(2);
    expect(stage.hasPointerCapture(2)).toBe(false);
    up(stage, 2, endPan);
    expect(pictureText()).toBe("CONFIRMED");
    expect(fake.commands).toHaveLength(0);
  });

  it("0043-A6: removes pointer window listeners on unmount and keeps a single subscription across renders", () => {
    const trackedTypes = new Set([
      "pointermove",
      "pointerup",
      "pointercancel",
      "blur",
      "contextmenu",
    ]);
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const trackedAdds = () => addSpy.mock.calls.filter(([type]) => trackedTypes.has(type));
    const initialAdds = trackedAdds();

    clickDiagramCell(0, 2);
    expect(trackedAdds().length).toBe(initialAdds.length);

    unmount();
    for (const [type, listener] of trackedAdds()) {
      expect(
        removeSpy.mock.calls.some(
          ([removedType, removedListener]) => removedType === type && removedListener === listener,
        ),
      ).toBe(true);
    }
  });

  it("0043-A7 0050-A2: Space and middle-button pan override resize handles and use pan cursors", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    clickDiagramCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();
    const initialOrigin = readRenderedOrigin();
    const handlePoint = clientPointForCell(2, 5);

    fireEvent.keyDown(screen.getByRole("main", { name: "Diagram canvas" }), {
      code: "Space",
      key: " ",
    });
    expect(stage.style.cursor).toBe("grab");
    down(stage, 1, handlePoint);
    move(stage, 1, { clientX: handlePoint.clientX - 40, clientY: handlePoint.clientY - 20 });
    expect(stage.style.cursor).toBe("grabbing");
    up(stage, 1, { clientX: handlePoint.clientX - 40, clientY: handlePoint.clientY - 20 });
    fireEvent.keyUp(screen.getByRole("main", { name: "Diagram canvas" }), {
      code: "Space",
      key: " ",
    });
    expect(readRenderedOrigin()).toEqual({ x: initialOrigin.x + 4, y: initialOrigin.y + 1 });
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Undo").disabled).toBe(true);
    expect(screen.queryByTestId("drag-badge")).toBeNull();

    // Middle-button drag over the same handle also pans.
    const beforeMiddle = readRenderedOrigin();
    const movedHandlePoint = clientPointForCell(2, 5);
    down(stage, 2, movedHandlePoint, 1);
    move(stage, 2, { clientX: movedHandlePoint.clientX + 30, clientY: movedHandlePoint.clientY });
    expect(stage.style.cursor).toBe("grabbing");
    up(stage, 2, { clientX: movedHandlePoint.clientX + 30, clientY: movedHandlePoint.clientY }, 1);
    expect(readRenderedOrigin().x).toBe(beforeMiddle.x - 3);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Undo").disabled).toBe(true);
    expect(before.length).toBeGreaterThan(0);
  });

  it("0043-A8: Escape, window blur, right-click, and contextmenu cancel an active drag without touching history", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const stage = stubStageRect();
    const releaseCapture = vi.spyOn(Element.prototype, "releasePointerCapture");
    const before = pictureText();

    // Escape cancels an unselected-body move drag and keeps the new selection.
    const start = clientPointForCell(0, 2);
    const end = clientPointForCell(0, 4);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(pictureText()).not.toBe(before);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Undo").disabled).toBe(true);
    expect(releaseCapture).toHaveBeenCalledWith(1);
    expect(stage.hasPointerCapture(1)).toBe(false);
    up(stage, 1, end);

    // Window blur cancels a selected-box resize drag.
    const edge = clientPointForCell(0, 2);
    const below = clientPointForCell(1, 2);
    down(stage, 2, edge);
    move(stage, 2, below);
    expect(pictureText()).not.toBe(before);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
    expect(releaseCapture).toHaveBeenCalledWith(2);
    expect(stage.hasPointerCapture(2)).toBe(false);
    up(stage, 2, below);

    // Right-button pointerdown during a drag cancels.
    down(stage, 3, edge);
    move(stage, 3, below);
    down(stage, 3, below, 2);
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
    expect(releaseCapture).toHaveBeenCalledWith(3);
    expect(stage.hasPointerCapture(3)).toBe(false);
    up(stage, 3, below);

    // A contextmenu event during a drag is prevented and cancels.
    down(stage, 4, edge);
    move(stage, 4, below);
    const contextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => {
      stage.dispatchEvent(contextMenu);
    });
    expect(contextMenu.defaultPrevented).toBe(true);
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
    expect(releaseCapture).toHaveBeenCalledWith(4);
    expect(stage.hasPointerCapture(4)).toBe(false);
    up(stage, 4, below);
  });

  it("0043-A8: Escape cancels a drag on an already selected shape with maximum precedence", () => {
    render(<App openSession={() => openWasmSession(boxDiagram())} />);
    clickDiagramCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(0, 2);
    const end = clientPointForCell(1, 2);

    down(stage, 1, start);
    move(stage, 1, end);
    expect(pictureText()).not.toBe(before);
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("Undo").disabled).toBe(true);
    up(stage, 1, end);
  });

  it("0043-A8 0043-A10: an AI generation flight cancels an active drag and blocks new drags while pan stays live", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={() => openWasmSession(boxDiagram())} />);
    const stage = stubStageRect();
    const releaseCapture = vi.spyOn(Element.prototype, "releasePointerCapture");
    const before = pictureText();
    const start = clientPointForCell(0, 2);
    const end = clientPointForCell(0, 4);

    down(stage, 1, start);
    move(stage, 1, end);
    expect(pictureText()).not.toBe(before);
    submitPrompt(container, "draw a login box");
    await waitFor(() => {
      expect(screen.getByTestId("prompt-spinner")).toBeTruthy();
    });
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(button("Undo").disabled).toBe(true);
    expect(releaseCapture).toHaveBeenCalledWith(1);
    expect(stage.hasPointerCapture(1)).toBe(false);
    up(stage, 1, end);

    // A drag started while locked does nothing.
    down(stage, 2, start);
    move(stage, 2, end);
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    up(stage, 2, end);

    // Pan still works while the mutation lock is engaged.
    const lockedOrigin = readRenderedOrigin();
    const emptyPoint = clientPointForCell(10, 10);
    down(stage, 3, emptyPoint);
    move(stage, 3, { clientX: emptyPoint.clientX - 40, clientY: emptyPoint.clientY });
    up(stage, 3, { clientX: emptyPoint.clientX - 40, clientY: emptyPoint.clientY });
    expect(readRenderedOrigin().x).toBe(lockedOrigin.x + 4);

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("could not reach the generation");
    });
  });

  it("0043-A9: an invalid preview discards the preview and emits zero perform calls on release", () => {
    const fake = fakeDragSession({
      onPreview: () => ({ kind: "invalid", reason: "cannot move there" }),
    });
    render(<App openSession={() => fake} />);
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(1, 2);
    const end = clientPointForCell(1, 4);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").className).toContain("is-invalid");
    expect(pictureText()).toBe(before);
    up(stage, 1, end);
    expect(fake.commands).toHaveLength(0);
    expect(fake.previewCalls.length).toBeGreaterThan(0);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
  });

  it("0043-A9: an invalid or throwing perform on release restores the pre-drag view and shows an alert", () => {
    const invalidFake = fakeDragSession({
      onPerform: () => ({ kind: "invalid", reason: "target is blocked" }),
    });
    render(<App openSession={() => invalidFake} />);
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(1, 2);
    const end = clientPointForCell(1, 4);
    down(stage, 1, start);
    move(stage, 1, end);
    up(stage, 1, end);
    expect(pictureText()).toBe(before);
    expect(screen.getByRole("alert").textContent).toContain("target is blocked");
    expect(invalidFake.commands).toHaveLength(1);
    cleanup();

    const throwingFake = new FakeSession({
      description: boxDiagram(),
      footprint: { min: { x: 0, y: 0 }, max: { x: 5, y: 2 } },
      geometry: fakeGeometry(),
      renderText: blankText,
      owners: ownerGrid,
      onPreview: () => ({
        kind: "applied",
        affected: 1,
        picture: { text: "preview!", owners: [] },
        geometry: createPictureGeometry(fakeGeometry()),
      }),
      onPerform: () => {
        throw new Error("drop exploded");
      },
    });
    render(<App openSession={() => throwingFake} />);
    const stage2 = stubStageRect();
    const before2 = pictureText();
    const start2 = clientPointForCell(1, 2);
    const end2 = clientPointForCell(1, 4);
    down(stage2, 1, start2);
    move(stage2, 1, end2);
    up(stage2, 1, end2);
    expect(pictureText()).toBe(before2);
    expect(screen.getByRole("alert").textContent).toContain("drop exploded");
    expect(throwingFake.commands).toHaveLength(1);
  });

  it("0043-A10 0045-A9: active creation tool blocks move/resize drags while pan stays live", () => {
    render(<App openSession={() => openWasmSession(twoBoxesDiagram())} />);
    const stage = stubStageRect();
    const before = pictureText();
    clickDiagramCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    fireEvent.click(button("Box"));
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");

    // Starting on a selected box does not move or resize it; it starts a box creation drag.
    const start = clientPointForCell(0, 2);
    down(stage, 1, start);
    expect(stage.getAttribute("data-pointer-state")).toBe("pendingCreate");
    move(stage, 1, clientPointForCell(0, 4));
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingCreate");
    expect(selectedText()).toBe("Selected shape: 1");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);

    // Pan still works while a creation tool is active.
    fireEvent.click(button("Box"));
    const initialOrigin = readRenderedOrigin();
    const emptyPoint = clientPointForCell(10, 10);
    down(stage, 2, emptyPoint, 1);
    move(stage, 2, { clientX: emptyPoint.clientX - 40, clientY: emptyPoint.clientY });
    up(stage, 2, { clientX: emptyPoint.clientX - 40, clientY: emptyPoint.clientY }, 1);
    expect(readRenderedOrigin().x).toBe(initialOrigin.x + 4);
  });
});
