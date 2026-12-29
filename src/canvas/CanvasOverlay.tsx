import type { ReactElement } from "react";
import type { PictureGeometry } from "../session/diagram-session.ts";
import type { Camera, ScreenPoint, StageSize } from "./camera.ts";
import { cellToScreen } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";
import {
  HANDLE_SIZE_PX,
  overlayDragFrame,
  placeBadge,
  pointerOverlaySelection,
} from "./pointer-overlay.ts";
import type { DragFrame } from "./pointer-overlay.ts";
import { dragBadgeForState, pointerPointForState } from "./pointer-machine.ts";
import type { PointerState } from "./pointer-machine.ts";

export interface CanvasOverlayProps {
  camera: Camera;
  metrics: CellMetrics;
  stageSize: StageSize;
  geometry: PictureGeometry | null;
  selectedShapeId: number | null;
  pointerState: PointerState;
}

interface FrameRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function frameRect(frame: DragFrame, camera: Camera, metrics: CellMetrics): FrameRect {
  const origin = cellToScreen({ x: frame.bounds.x, y: frame.bounds.y }, camera, metrics);
  return {
    left: origin.x,
    top: origin.y,
    width: frame.bounds.width * metrics.charWidth,
    height: frame.bounds.height * metrics.lineHeight,
  };
}

function handleRect(
  cell: { x: number; y: number },
  camera: Camera,
  metrics: CellMetrics,
): FrameRect {
  const origin = cellToScreen(cell, camera, metrics);
  return {
    left: origin.x + metrics.charWidth / 2 - HANDLE_SIZE_PX / 2,
    top: origin.y + metrics.lineHeight / 2 - HANDLE_SIZE_PX / 2,
    width: HANDLE_SIZE_PX,
    height: HANDLE_SIZE_PX,
  };
}

interface EdgeZone {
  id: "n" | "e" | "s" | "w";
  rect: FrameRect;
}

function edgeZones(frame: DragFrame, camera: Camera, metrics: CellMetrics): EdgeZone[] {
  const box = frameRect(frame, camera, metrics);
  const thickness = HANDLE_SIZE_PX;
  return [
    {
      id: "n",
      rect: { left: box.left, top: box.top - thickness / 2, width: box.width, height: thickness },
    },
    {
      id: "e",
      rect: {
        left: box.left + box.width - thickness / 2,
        top: box.top,
        width: thickness,
        height: box.height,
      },
    },
    {
      id: "s",
      rect: {
        left: box.left,
        top: box.top + box.height - thickness / 2,
        width: box.width,
        height: thickness,
      },
    },
    {
      id: "w",
      rect: { left: box.left - thickness / 2, top: box.top, width: thickness, height: box.height },
    },
  ];
}

interface BadgeView {
  text: string;
  invalid: boolean;
  placement: { x: number; y: number; flipX: boolean; flipY: boolean };
}

function badgeView(pointerState: PointerState, stageSize: StageSize): BadgeView | null {
  const badge = dragBadgeForState(pointerState);
  const point: ScreenPoint | null = pointerPointForState(pointerState);
  if (badge === null || point === null) {
    return null;
  }
  return {
    text: badge.text,
    invalid: badge.invalid,
    placement: placeBadge(point, stageSize),
  };
}

// Spec 0043: presentational screen-space SVG overlay and floating drag badge, rendered as a
// sibling of <pre> outside any translate3d/scale transform. No state and no effects.
export function CanvasOverlay({
  camera,
  metrics,
  stageSize,
  geometry,
  selectedShapeId,
  pointerState,
}: CanvasOverlayProps): ReactElement | null {
  if (geometry === null) {
    return null;
  }
  const selectedGeometry =
    selectedShapeId === null ? null : (geometry.get(selectedShapeId) ?? null);
  const selection = pointerOverlaySelection(selectedGeometry);
  const frame = selection === null ? null : overlayDragFrame(selection);
  const badge = badgeView(pointerState, stageSize);

  return (
    <>
      <svg
        aria-hidden="true"
        className="canvas-overlay"
        data-testid="canvas-overlay"
        width={stageSize.width}
        height={stageSize.height}
      >
        {frame !== null ? (
          <>
            {(() => {
              const box = frameRect(frame, camera, metrics);
              return (
                <rect
                  className="canvas-overlay-frame"
                  data-overlay-frame={selection?.kind}
                  x={box.left}
                  y={box.top}
                  width={box.width}
                  height={box.height}
                />
              );
            })()}
            {selection?.kind === "box"
              ? edgeZones(frame, camera, metrics).map((zone) => (
                  <rect
                    key={zone.id}
                    className="canvas-overlay-edge"
                    data-edge={zone.id}
                    x={zone.rect.left}
                    y={zone.rect.top}
                    width={zone.rect.width}
                    height={zone.rect.height}
                  />
                ))
              : null}
            {frame.handles.map((handle) => {
              const rect = handleRect(handle.cell, camera, metrics);
              return (
                <rect
                  key={handle.id}
                  className="canvas-overlay-handle"
                  data-handle={handle.id}
                  x={rect.left}
                  y={rect.top}
                  width={rect.width}
                  height={rect.height}
                />
              );
            })}
          </>
        ) : null}
      </svg>
      {badge !== null ? (
        <div
          className={badge.invalid ? "canvas-drag-badge is-invalid" : "canvas-drag-badge"}
          data-testid="drag-badge"
          data-flip-x={badge.placement.flipX ? "true" : undefined}
          data-flip-y={badge.placement.flipY ? "true" : undefined}
          style={{ left: badge.placement.x, top: badge.placement.y }}
        >
          {badge.text}
        </div>
      ) : null}
    </>
  );
}
