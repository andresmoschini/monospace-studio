import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { encodeDiagramHash } from "./share/url-codec.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { createPointerEvent, setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import {
  clickDiagramCell,
  clientPointForCell,
  panViewportByWheel,
  readRenderedOffsetPx,
  readRenderedOrigin,
  stubStageRect,
} from "./test/support/stage-hit-test.ts";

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

const STAGE_WIDTH = 1000;
const STAGE_HEIGHT = 600;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(STAGE_WIDTH);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(STAGE_HEIGHT);
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function viewportMain(): HTMLElement {
  return screen.getByRole("main", { name: "Diagram canvas" });
}

function twoBoxesDiagram(): Description {
  return {
    next_id: 3,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
      { kind: "box", id: 2, at: { x: 14, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
    ],
  };
}

function connectorAndTargetDiagram(): Description {
  return {
    next_id: 4,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
      { kind: "box", id: 2, at: { x: 14, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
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

describe("App free-camera viewport integration (spec 0042)", () => {
  setupPointerEventsSupport();

  it("0010-A6 0042-A3: enforces zero-padding CSS contract, synchronized dot grid/rulers, and sub-cell pan deduplication", () => {
    const root = process.cwd();
    const css = readFileSync(join(root, "src", "styles", "canvas.css"), "utf8");
    expect(css).not.toContain("0.75rem");
    expect(css).not.toContain("0.9rem");
    expect(css).toMatch(/\.canvas-viewport\s*\{[^}]*overflow:\s*hidden;/s);
    expect(css).toMatch(/\.canvas-viewport\s*\{[^}]*touch-action:\s*none;/s);
    expect(css).toMatch(/pre\.diagram-canvas\s*\{[^}]*padding:\s*0;/s);
    expect(css).toMatch(/pre\.diagram-canvas\s*\{[^}]*background:\s*transparent;/s);
    expect(css).toMatch(/pre\.diagram-canvas\s*\{[^}]*user-select:\s*none;/s);
    expect(css).not.toMatch(/pre\.diagram-canvas\s*\{[^}]*dashed/s);
    expect(css).toMatch(/\.ruler-y-slice\s*\{[^}]*padding:\s*0 0\.42rem;/s);

    const fake = new FakeSession({
      description: twoBoxesDiagram(),
      footprint: { min: { x: 0, y: 0 }, max: { x: 19, y: 2 } },
    });
    const { container } = render(<App openSession={() => fake} />);

    const viewport = viewportMain();
    expect(viewport.tabIndex).toBe(0);
    const stage = screen.getByTestId("diagram-stage");
    expect(stage.classList.contains("has-grid")).toBe(true);
    expect(stage.style.backgroundSize).toBe("10px 20px");

    const pre = screen.getByTestId("diagram-output");
    expect(fake.renderCalls).toHaveLength(1);
    const initialOrigin = readRenderedOrigin();
    expect(container.querySelector(".ruler-corner")?.textContent).toBe(
      `${initialOrigin.x},${initialOrigin.y}`,
    );

    // First sub-cell pan from exact 0 X-offset exposes the +1 partial trailing edge (0042-A1);
    // initial Y offset is -10px (centered 3-row box in 600px stage), shifting to -14px.
    const bgBefore = stage.style.backgroundPosition;
    act(() => {
      panViewportByWheel(viewport, 3, 4);
    });
    expect(fake.renderCalls).toHaveLength(2);
    expect(pre.style.transform).toMatch(/^translate3d\(-3px, -14px, 0(?:px)?\)$/);
    expect((container.querySelector(".ruler-x-slice") as HTMLElement).style.transform).toMatch(
      /^translate3d\(-3px, 0(?:px)?, 0(?:px)?\)$/,
    );
    expect((container.querySelector(".ruler-y-slice") as HTMLElement).style.transform).toMatch(
      /^translate3d\(0(?:px)?, -14px, 0(?:px)?\)$/,
    );
    expect(stage.style.backgroundPosition).not.toBe(bgBefore);

    // Further sub-cell wheel pan within the same cell keeps the exact same window (0 extra WASM renders).
    act(() => {
      panViewportByWheel(viewport, 2, 3);
    });
    expect(fake.renderCalls).toHaveLength(2);
    expect(pre.style.transform).toMatch(/^translate3d\(-5px, -17px, 0(?:px)?\)$/);

    // Crossing a cell boundary triggers one session.render() with the updated origin and rulers.
    act(() => {
      panViewportByWheel(viewport, 10, 20);
    });
    expect(fake.renderCalls).toHaveLength(3);
    const nextOrigin = readRenderedOrigin();
    expect(nextOrigin).toEqual({ x: initialOrigin.x + 1, y: initialOrigin.y + 1 });
    expect(container.querySelector(".ruler-corner")?.textContent).toBe(
      `${nextOrigin.x},${nextOrigin.y}`,
    );
  });

  it("0042-A5: pans via empty-space drag >= 4px, Space+drag (ignoring inputs/modals), middle-click drag, and delegates short clicks", () => {
    render(<App openSession={() => openWasmSession(twoBoxesDiagram())} />);
    const stage = stubStageRect();
    const initialOrigin = readRenderedOrigin();

    // Short click (< 4px) on empty space via pointer events clears or delegates without panning.
    const box1Point = clientPointForCell(0, 0);
    fireEvent.click(stage, box1Point);
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 1");

    const emptyPoint = clientPointForCell(10, 10);
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", {
          pointerId: 1,
          button: 0,
          clientX: emptyPoint.clientX,
          clientY: emptyPoint.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 1,
          button: 0,
          clientX: emptyPoint.clientX + 2,
          clientY: emptyPoint.clientY + 1,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", {
          pointerId: 1,
          button: 0,
          clientX: emptyPoint.clientX + 2,
          clientY: emptyPoint.clientY + 1,
        }),
      );
    });
    expect(readRenderedOrigin()).toEqual(initialOrigin);
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");

    // Empty-space drag >= 4px pans the camera.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", {
          pointerId: 2,
          button: 0,
          clientX: emptyPoint.clientX,
          clientY: emptyPoint.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 2,
          button: 0,
          clientX: emptyPoint.clientX - 40,
          clientY: emptyPoint.clientY - 60,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", {
          pointerId: 2,
          button: 0,
          clientX: emptyPoint.clientX - 40,
          clientY: emptyPoint.clientY - 60,
        }),
      );
    });
    expect(readRenderedOrigin()).toEqual({ x: initialOrigin.x + 4, y: initialOrigin.y + 3 });

    // Space pressed inside prompt input is ignored; Space on viewport enables Space+drag over a shape.
    const promptInput = screen.getByLabelText(/Describe a diagram/i);
    fireEvent.keyDown(promptInput, { code: "Space", key: " " });
    expect(viewportMain().classList.contains("is-space-pan")).toBe(false);

    fireEvent.keyDown(viewportMain(), { code: "Space", key: " " });
    expect(viewportMain().classList.contains("is-space-pan")).toBe(true);
    const overBoxPoint = clientPointForCell(0, 0);
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", {
          pointerId: 3,
          button: 0,
          clientX: overBoxPoint.clientX,
          clientY: overBoxPoint.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 3,
          button: 0,
          clientX: overBoxPoint.clientX + 20,
          clientY: overBoxPoint.clientY + 20,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", {
          pointerId: 3,
          button: 0,
          clientX: overBoxPoint.clientX + 20,
          clientY: overBoxPoint.clientY + 20,
        }),
      );
    });
    expect(readRenderedOrigin()).toEqual({ x: initialOrigin.x + 2, y: initialOrigin.y + 2 });
    fireEvent.keyUp(viewportMain(), { code: "Space", key: " " });

    // Space is ignored while a modal (New diagram) is open.
    fireEvent.click(screen.getByRole("button", { name: "New diagram" }));
    fireEvent.keyDown(viewportMain(), { code: "Space", key: " " });
    expect(viewportMain().classList.contains("is-space-pan")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Middle-button drag pans immediately even over a shape.
    const beforeMiddle = readRenderedOrigin();
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", {
          pointerId: 4,
          button: 1,
          clientX: overBoxPoint.clientX,
          clientY: overBoxPoint.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 4,
          button: 1,
          clientX: overBoxPoint.clientX - 30,
          clientY: overBoxPoint.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", {
          pointerId: 4,
          button: 1,
          clientX: overBoxPoint.clientX - 30,
          clientY: overBoxPoint.clientY,
        }),
      );
    });
    expect(readRenderedOrigin()).toEqual({ x: beforeMiddle.x + 3, y: beforeMiddle.y });
  });

  it("0042-A4: discrete zoom buttons and Ctrl/Cmd+wheel zoom preserve the cursor-anchored fractional cell", () => {
    render(<App openSession={() => openWasmSession(twoBoxesDiagram())} />);
    const viewport = viewportMain();
    const stage = stubStageRect();

    expect(screen.getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();

    // Ctrl+wheel zooms in (100% -> 115%), prevents default browser zoom, and preserves the
    // fractional cell under the cursor.
    const anchorClientX = 350; // stage-local x = 250
    const anchorClientY = 260; // stage-local y = 160
    const beforeOrigin = readRenderedOrigin();
    const beforeOffset = readRenderedOffsetPx();
    const beforePanX = beforeOffset.x - beforeOrigin.x * 10;
    const beforePanY = beforeOffset.y - beforeOrigin.y * 20;
    const cellBeforeX = (250 - beforePanX) / 10;
    const cellBeforeY = (160 - beforePanY) / 20;

    const wheelEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -120,
      clientX: anchorClientX,
      clientY: anchorClientY,
    });
    act(() => {
      viewport.dispatchEvent(wheelEvent);
    });
    expect(wheelEvent.defaultPrevented).toBe(true);
    expect(screen.getByRole("button", { name: "Reset zoom (115%)" })).toBeTruthy();
    expect(stage.style.backgroundSize).toBe("11.5px 23px");

    const afterOrigin = readRenderedOrigin();
    const afterOffset = readRenderedOffsetPx();
    const afterPanX = afterOffset.x - afterOrigin.x * 11.5;
    const afterPanY = afterOffset.y - afterOrigin.y * 23;
    expect((250 - afterPanX) / 11.5).toBeCloseTo(cellBeforeX, 5);
    expect((160 - afterPanY) / 23).toBeCloseTo(cellBeforeY, 5);

    // Clicking the percentage button resets to 100%, and - / + step through the 8 discrete levels.
    fireEvent.click(screen.getByRole("button", { name: "Reset zoom (115%)" }));
    expect(screen.getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByRole("button", { name: "Reset zoom (85%)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByRole("button", { name: "Reset zoom (75%)" })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" }).disabled).toBe(true);
  });

  it("0042-A6: centers on Open JSON, #d= link, and Center view, and resets to (0, 0) on empty Clear/New", async () => {
    const farDiagram: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 200, y: 120 },
          size: { width: 10, height: 4 },
          stroke: "light",
          text: "Far",
        },
      ],
    };
    const hash = await encodeDiagramHash(JSON.stringify(farDiagram));
    window.history.replaceState(null, "", hash);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).toContain("Far");
    });
    const centeredHashOrigin = readRenderedOrigin();
    expect(centeredHashOrigin.x).toBeGreaterThan(100);
    expect(centeredHashOrigin.y).toBeGreaterThan(80);

    // Pan away, then click Center view to recenter on the diagram.
    act(() => {
      panViewportByWheel(viewportMain(), 300, 200);
    });
    expect(readRenderedOrigin()).not.toEqual(centeredHashOrigin);
    fireEvent.click(screen.getByRole("button", { name: /Center view/i }));
    expect(readRenderedOrigin()).toEqual(centeredHashOrigin);

    // Open JSON centers on the opened diagram's footprint.
    const openedDiagram: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 80, y: 40 },
          size: { width: 8, height: 3 },
          stroke: "light",
          text: "Open",
        },
      ],
    };
    const input = screen.getByLabelText<HTMLInputElement>("Open JSON file");
    fireEvent.change(input, {
      target: {
        files: [
          new File([JSON.stringify(openedDiagram)], "open.json", { type: "application/json" }),
        ],
      },
    });
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).toContain("Open");
    });
    const centeredOpenOrigin = readRenderedOrigin();
    expect(centeredOpenOrigin.x).toBeGreaterThan(20);
    expect(centeredOpenOrigin.y).toBeGreaterThan(15);

    // Clear resets empty canvas to (0, 0).
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(readRenderedOrigin()).toEqual({ x: 0, y: 0 });
    expect(readRenderedOffsetPx()).toEqual({ x: 0, y: 0 });
  });

  it("0042-A7: move, resize, rotate, and add/duplicate pan minimally via ensureBoundsVisible while selection/Z-order/stroke/delete keep camera steady", () => {
    const diagram: Description = {
      next_id: 4,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
        {
          kind: "line",
          id: 2,
          at: { x: 10, y: 0 },
          len: 5,
          orientation: "vertical",
          stroke: "light",
        },
        { kind: "box", id: 3, at: { x: 2, y: 1 }, size: { width: 6, height: 3 }, stroke: "light" },
      ],
    };
    render(<App openSession={() => openWasmSession(diagram)} />);
    const viewport = viewportMain();

    // Select box 1, then pan far away so box 1 is completely off-screen to the left.
    clickDiagramCell(0, 0);
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 1");

    act(() => {
      panViewportByWheel(viewport, 1200, 0);
    });
    const pannedOrigin = readRenderedOrigin();
    expect(pannedOrigin.x).toBeGreaterThan(50);

    // Stroke change and Z-order must NOT move the camera even while the shape is off-screen.
    fireEvent.change(screen.getByLabelText("Stroke"), { target: { value: "heavy" } });
    expect(readRenderedOrigin()).toEqual(pannedOrigin);
    fireEvent.click(screen.getByRole("button", { name: "Bring to front" }));
    expect(readRenderedOrigin()).toEqual(pannedOrigin);

    // Moving via ArrowRight brings box 1 minimally into view via ensureBoundsVisible.
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(readRenderedOrigin().x).toBeLessThanOrEqual(1);

    // Pan far away again, then resize via Shift+ArrowRight -> brings box 1 back into view.
    act(() => {
      panViewportByWheel(viewport, 1200, 0);
    });
    expect(readRenderedOrigin().x).toBeGreaterThan(50);
    fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
    expect(readRenderedOrigin().x).toBeLessThanOrEqual(1);

    // Pan far away, duplicate box 1 -> newly created clone pans into view.
    act(() => {
      panViewportByWheel(viewport, 1200, 0);
    });
    expect(readRenderedOrigin().x).toBeGreaterThan(50);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(readRenderedOrigin().x).toBeLessThanOrEqual(5);

    // Recenter, select line 2, pan away, and press R to rotate -> brings line 2 into view.
    fireEvent.click(screen.getByRole("button", { name: /Center view/i }));
    clickDiagramCell(0, 10);
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 2");
    act(() => {
      panViewportByWheel(viewport, 1500, 0);
    });
    expect(readRenderedOrigin().x).toBeGreaterThan(50);
    fireEvent.keyDown(window, { key: "r" });
    expect(readRenderedOrigin().x).toBeLessThanOrEqual(10);

    // Pan away and delete line 2 -> delete must NOT move the camera.
    act(() => {
      panViewportByWheel(viewport, 1500, 0);
    });
    const beforeDelete = readRenderedOrigin();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(readRenderedOrigin()).toEqual(beforeDelete);
  });

  it("0042-A8 0045-A9: Connector creation tool and endpointPick work under non-zero pan and non-100% zoom", () => {
    const diagram = connectorAndTargetDiagram();
    render(<App openSession={() => openWasmSession(diagram)} />);
    const viewport = viewportMain();

    // Zoom to 150% (index 2 -> 3 -> 4 -> 5) and pan away from initial centered position.
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: "Reset zoom (150%)" })).toBeTruthy();

    act(() => {
      panViewportByWheel(viewport, 45, 35);
    });

    // Attach connector 3's free `to` endpoint to box 2 via endpointPick under pan + 150% zoom.
    const connectorCell = cellOwnedBy(diagram, 3);
    clickDiagramCell(connectorCell.row, connectorCell.column);
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 3");

    fireEvent.click(screen.getByRole("button", { name: "Attach To endpoint" }));
    expect(screen.getByRole("status").textContent).toContain("Click a box or line to attach To");
    clickDiagramCell(0, 14);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 3");

    // Create a second connector via the Connector tool drag under the same pan + 150% zoom.
    const stage = stubStageRect();
    fireEvent.click(screen.getByRole("button", { name: "Connector" }));
    expect(screen.getByRole("button", { name: "Connector" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    const start = clientPointForCell(0, 0);
    const end = clientPointForCell(0, 14);
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", {
          pointerId: 9,
          button: 0,
          clientX: start.clientX,
          clientY: start.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 9,
          button: 0,
          clientX: end.clientX,
          clientY: end.clientY,
        }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", {
          pointerId: 9,
          button: 0,
          clientX: end.clientX,
          clientY: end.clientY,
        }),
      );
    });
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 4");
    expect(screen.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("0042-A3: Copy as Markdown exports full footprintRect independent of pan and zoom, handles null footprint, and alerts on failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const renderedRects: WindowRect[] = [];
    const fake = new FakeSession({
      description: twoBoxesDiagram(),
      footprint: { min: { x: 0, y: 0 }, max: { x: 19, y: 2 } },
      onRender: (rect) => {
        renderedRects.push(rect);
      },
      renderText: (rect) => `rect ${rect.x},${rect.y} ${rect.width}x${rect.height}\n`,
    });
    render(<App openSession={() => fake} />);

    act(() => {
      panViewportByWheel(viewportMain(), 250, 120);
    });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: /Copy as Markdown/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("```text\nrect 0,0 20x3\n```");
    });
    expect(renderedRects.at(-1)).toEqual({ x: 0, y: 0, width: 20, height: 3 });

    // Empty diagram with null footprint copies an empty fenced block without calling render.
    cleanup();
    writeText.mockClear();
    const emptyFake = new FakeSession({
      description: {
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 4, height: 3 },
            stroke: "light",
          },
        ],
      },
      footprint: null,
    });
    render(<App openSession={() => emptyFake} />);
    const rendersBefore = emptyFake.renderCalls.length;
    fireEvent.click(screen.getByRole("button", { name: /Copy as Markdown/i }));
    expect(emptyFake.renderCalls).toHaveLength(rendersBefore);
    expect(writeText).toHaveBeenCalledWith("```text\n\n```");

    // Copy render failure alerts without losing the visible diagram.
    cleanup();
    const failingCopy: OpenSession = () =>
      new FakeSession({
        description: twoBoxesDiagram(),
        footprint: { min: { x: 0, y: 0 }, max: { x: 19, y: 2 } },
        onRender: (_rect, callIndex) => {
          if (callIndex > 1) {
            throw new Error("footprint exceeds u16");
          }
        },
      });
    render(<App openSession={failingCopy} />);
    fireEvent.click(screen.getByRole("button", { name: /Copy as Markdown/i }));
    expect(screen.getByRole("alert").textContent).toContain("footprint exceeds u16");
    expect(screen.getByTestId("diagram-output")).toBeTruthy();
  });

  it("0042-A10: retires native-scroll modules use-frame-scheduler.ts and auto-scroll.ts and removes auto-scroll from PURE_MODULES", () => {
    const root = process.cwd();
    expect(existsSync(join(root, "src", "canvas", "use-frame-scheduler.ts"))).toBe(false);
    expect(existsSync(join(root, "src", "generation", "auto-scroll.ts"))).toBe(false);
    const eslintConfig = readFileSync(join(root, "eslint.config.ts"), "utf8");
    expect(eslintConfig).not.toContain("src/generation/auto-scroll.ts");
  });
});
