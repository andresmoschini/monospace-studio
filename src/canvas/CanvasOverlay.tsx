import type { ReactElement } from "react";
import type { PictureGeometry } from "../session/diagram-session.ts";
import type { Camera, ScreenPoint, StageSize } from "./camera.ts";
import { cellToScreen } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";
import {
  HANDLE_SIZE_PX,
  connectorAnchorRings,
  connectorTerminalHandles,
  overlayDragFrame,
  placeBadge,
  pointerOverlaySelection,
} from "./pointer-overlay.ts";
import type { DragFrame } from "./pointer-overlay.ts";
import { dragBadgeForState, pointerPointForState } from "./pointer-machine.ts";
import type { PointerState } from "./pointer-machine.ts";
import type { ConnectorHoverPreview } from "./connector-snap.ts";

export interface CanvasOverlayProps {
  camera: Camera;
  metrics: CellMetrics;
  stageSize: StageSize;
  geometry: PictureGeometry | null;
  selectedShapeId: number | null;
  pointerState: PointerState;
  connectorHover?: ConnectorHoverPreview | null;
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

function cellCenter(
  cell: { x: number; y: number },
  camera: Camera,
  metrics: CellMetrics,
): ScreenPoint {
  const origin = cellToScreen(cell, camera, metrics);
  return { x: origin.x + metrics.charWidth / 2, y: origin.y + metrics.lineHeight / 2 };
}

interface NearbyAnchorView {
  key: string;
  cx: number;
  cy: number;
  snap: boolean;
}

function snapKeysForState(pointerState: PointerState, invalid: boolean): Set<string> {
  if (invalid) {
    return new Set<string>();
  }
  if (pointerState.kind === "draggingTerminal") {
    const snap = pointerState.snap;
    return new Set(snap === null ? [] : [`${String(snap.targetId)}-${snap.anchor}`]);
  }
  if (pointerState.kind === "draggingCreate" && pointerState.connectorPlan !== null) {
    const { fromSnap, toSnap } = pointerState.connectorPlan;
    const keys = new Set<string>();
    for (const snap of [fromSnap, toSnap]) {
      if (snap !== null) {
        keys.add(`${String(snap.targetId)}-${snap.anchor}`);
      }
    }
    return keys;
  }
  return new Set<string>();
}

function hoverSnapKeys(connectorHover: ConnectorHoverPreview): Set<string> {
  const snap = connectorHover.snap;
  return new Set<string>(snap === null ? [] : [`${String(snap.targetId)}-${snap.anchor}`]);
}

function nearbyAnchorViews(
  pointerState: PointerState,
  connectorHover: ConnectorHoverPreview | null,
  camera: Camera,
  metrics: CellMetrics,
): NearbyAnchorView[] {
  let nearby: readonly { targetId: number; anchor: string; cell: { x: number; y: number } }[];
  let snapKeys: Set<string>;
  if (pointerState.kind === "idle") {
    if (connectorHover === null) {
      return [];
    }
    nearby = connectorHover.nearby;
    snapKeys = hoverSnapKeys(connectorHover);
  } else if (pointerState.kind === "draggingTerminal") {
    nearby = pointerState.nearby;
    snapKeys = snapKeysForState(pointerState, pointerState.status === "invalid");
  } else if (pointerState.kind === "draggingCreate" && pointerState.connectorPlan !== null) {
    nearby = pointerState.connectorPlan.nearby;
    snapKeys = snapKeysForState(pointerState, pointerState.status === "invalid");
  } else {
    return [];
  }
  return nearby.map((anchor) => {
    const center = cellCenter(anchor.cell, camera, metrics);
    const key = `${String(anchor.targetId)}-${anchor.anchor}`;
    return {
      key,
      cx: center.x,
      cy: center.y,
      snap: snapKeys.has(key),
    };
  });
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
  connectorHover = null,
}: CanvasOverlayProps): ReactElement | null {
  if (geometry === null) {
    return null;
  }
  const selectedGeometry =
    selectedShapeId === null ? null : (geometry.get(selectedShapeId) ?? null);
  const selection = pointerOverlaySelection(selectedGeometry);
  const frame = selection === null ? null : overlayDragFrame(selection);
  const badge = badgeView(pointerState, stageSize);
  const terminals = connectorTerminalHandles(selectedGeometry);
  const anchorRings = connectorAnchorRings(selectedGeometry);
  const nearbyAnchors = nearbyAnchorViews(pointerState, connectorHover, camera, metrics);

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
        {terminals.map((terminal) => {
          const center = cellCenter(terminal.cell, camera, metrics);
          return (
            <circle
              key={terminal.end}
              className={
                terminal.filled
                  ? "canvas-overlay-terminal is-filled"
                  : "canvas-overlay-terminal is-hollow"
              }
              data-terminal={terminal.end}
              data-filled={terminal.filled ? "true" : "false"}
              cx={center.x}
              cy={center.y}
              r={5}
            />
          );
        })}
        {anchorRings.map((ring) => {
          const center = cellCenter(ring.anchorCell, camera, metrics);
          return (
            <circle
              key={`ring-${ring.end}`}
              className="canvas-overlay-anchor-ring"
              data-anchor-ring={ring.end}
              cx={center.x}
              cy={center.y}
              r={7}
            />
          );
        })}
        {nearbyAnchors.map((anchor) => (
          <circle
            key={anchor.key}
            className={
              anchor.snap
                ? "canvas-overlay-anchor is-near is-snap"
                : "canvas-overlay-anchor is-near"
            }
            data-near-anchor={anchor.key}
            data-snap-anchor={anchor.snap ? anchor.key : undefined}
            cx={anchor.cx}
            cy={anchor.cy}
            r={anchor.snap ? 5 : 3}
          />
        ))}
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
