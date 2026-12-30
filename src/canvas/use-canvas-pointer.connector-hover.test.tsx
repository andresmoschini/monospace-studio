import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagramSession, PictureGeometry } from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import type { CanvasCamera } from "./use-canvas-camera.ts";
import { useCanvasPointer } from "./use-canvas-pointer.ts";
import type { CanvasPointer, CanvasPointerOptions } from "./use-canvas-pointer.ts";
import { createPointerEvent, setupPointerEventsSupport } from "../test/support/pointer-events.ts";

const RECT = {
  left: 100,
  top: 100,
  right: 1100,
  bottom: 700,
  width: 1000,
  height: 600,
  x: 100,
  y: 100,
  toJSON: () => ({}),
} as unknown as DOMRect;

function fakeCamera(overrides: Partial<CanvasCamera> = {}): CanvasCamera {
  const camera = { panX: 0, panY: 0, zoomIndex: 0 };
  const metrics = { charWidth: 10, lineHeight: 20 };
  const stageSize = { width: 1000, height: 600 };
  return {
    camera,
    zoomIndex: 0,
    zoomPercent: 100,
    zoomScale: 1,
    canZoomIn: true,
    canZoomOut: true,
    stageSize,
    metrics,
    window: { x: 0, y: 0, width: 100, height: 30 },
    offsetPx: { x: 0, y: 0 },
    isPanning: false,
    isSpacePressed: false,
    getCameraSnapshot: () => ({ camera, stageSize, metrics }),
    commitCamera: () => {},
    consumeSuppressedClick: () => false,
    zoomIn: () => {},
    zoomOut: () => {},
    resetZoom: () => {},
    centerOnFootprint: () => {},
    ensureBoundsVisible: () => {},
    applyAiCamera: () => {},
    projectClientPoint: () => null,
    handlePointerDown: () => {},
    handlePointerMove: () => {},
    handlePointerUp: () => {},
    handlePointerCancel: () => {},
    ...overrides,
  };
}

function fakeSession(geometry: PictureGeometry): DiagramSession {
  return {
    geometry: () => geometry,
    render: () => ({ text: "", owners: [] }),
  } as unknown as DiagramSession;
}

function boxGeometry(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): PictureGeometry {
  const { x, y, width, height } = bounds;
  const midX = x + Math.floor(width / 2);
  const midY = y + Math.floor(height / 2);
  return createPictureGeometry([
    {
      id: 1,
      kind: "box",
      bounds,
      anchors: [
        { anchor: "top", cell: { x: midX, y }, leaving: "up" },
        { anchor: "right", cell: { x: x + width - 1, y: midY }, leaving: "right" },
        { anchor: "bottom", cell: { x: midX, y: y + height - 1 }, leaving: "down" },
        { anchor: "left", cell: { x, y: midY }, leaving: "left" },
      ] as never,
    },
  ]);
}

function pointForCell(row: number, column: number): { clientX: number; clientY: number } {
  return { clientX: 100 + column * 10 + 5, clientY: 100 + row * 20 + 10 };
}

interface HarnessProps {
  options: Omit<CanvasPointerOptions, "stageRef">;
  onRender: (pointer: CanvasPointer) => void;
}

function PointerHarness({ options, onRender }: HarnessProps): ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointer = useCanvasPointer({ ...options, stageRef });
  onRender(pointer);
  return (
    <div
      data-testid="stage"
      ref={(node) => {
        stageRef.current = node;
        if (node !== null) {
          node.getBoundingClientRect = () => RECT;
        }
      }}
      onPointerDown={pointer.handlers.onPointerDown}
      onPointerMove={pointer.handlers.onPointerMove}
      onPointerUp={pointer.handlers.onPointerUp}
      onPointerCancel={pointer.handlers.onPointerCancel}
      onPointerLeave={pointer.handlers.onPointerLeave}
    />
  );
}

function baseOptions(geometry: PictureGeometry): Omit<CanvasPointerOptions, "stageRef"> {
  const session = fakeSession(geometry);
  return {
    camera: fakeCamera(),
    getSession: () => session,
    getOutcome: () => ({ error: null, picture: null, owners: [], window: null }) as never,
    selectedShapeId: null,
    shapesById: new Map(),
    setSelectedShapeId: () => {},
    runUserMutation: () => true,
    settleRecordedStep: () => true,
    showSessionActionError: () => {},
    mutationsLocked: false,
    activeTool: "connector",
  };
}

describe("useCanvasPointer connector hover deduplication (spec 0047)", () => {
  setupPointerEventsSupport();

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("0047-A3: moving within the same cell or between cells with the same hover does not update state", () => {
    // Box 10x10: cells (3,3) and (4,4) are both inside the bounds, far from any anchor or
    // leaving cell, so both yield the same four nearby anchors and a null snap target.
    const options = baseOptions(boxGeometry({ x: 0, y: 0, width: 10, height: 10 }));
    let renders = 0;
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          renders += 1;
          latest = pointer;
        }}
      />,
    );
    const stage = document.querySelector<HTMLElement>('[data-testid="stage"]');
    if (stage === null) {
      throw new Error("stage not found");
    }
    const moveTo = (row: number, column: number): void => {
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(row, column) }),
        );
      });
    };

    moveTo(3, 3);
    expect(latest!.connectorHover).not.toBeNull();
    expect(latest!.connectorHover?.nearby).toHaveLength(4);
    expect(latest!.connectorHover?.snap).toBeNull();
    const afterFirstHover = renders;

    // Same cell with a slightly different pixel point: no recomputation, no re-render.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 1,
          clientX: pointForCell(3, 3).clientX + 2,
          clientY: pointForCell(3, 3).clientY + 2,
        }),
      );
    });
    expect(renders).toBe(afterFirstHover);

    // Different cell with the same nearby set and snap: sameConnectorHover skips the update.
    moveTo(4, 4);
    expect(renders).toBe(afterFirstHover);
    expect(latest!.connectorHover?.nearby).toHaveLength(4);
    expect(latest!.connectorHover?.snap).toBeNull();
  });

  it("0047-A3: hovering over a snap cell computes the preview once and ignores repeated moves", () => {
    const options = baseOptions(boxGeometry({ x: 0, y: 0, width: 6, height: 3 }));
    let renders = 0;
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          renders += 1;
          latest = pointer;
        }}
      />,
    );
    const stage = document.querySelector<HTMLElement>('[data-testid="stage"]');
    if (stage === null) {
      throw new Error("stage not found");
    }
    const point = pointForCell(1, 5);
    act(() => {
      stage.dispatchEvent(createPointerEvent("pointermove", { pointerId: 1, ...point }));
    });
    expect(latest!.connectorHover?.snap).toMatchObject({
      targetId: 1,
      anchor: "right",
      exact: true,
    });
    const afterHover = renders;
    act(() => {
      stage.dispatchEvent(createPointerEvent("pointermove", { pointerId: 1, ...point }));
    });
    expect(renders).toBe(afterHover);
  });
});
