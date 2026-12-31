import type { ReactElement } from "react";
import type { DescriptionShape, PictureGeometry } from "../session/diagram-session.ts";
import type { Camera, ScreenPoint, StageSize } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";
import {
  cellCenter,
  connectorAnchorRings,
  connectorTerminalHandles,
  formatSelectionPill,
  placeBadge,
  placeSelectionPill,
  pointerOverlaySelection,
  projectBounds,
  projectResizeHandles,
} from "./pointer-overlay.ts";
import type { OverlayRect } from "./pointer-overlay.ts";
import { dragBadgeForState, pointerPointForState } from "./pointer-machine.ts";
import type { PointerState } from "./pointer-machine.ts";
import type { CreationTool } from "./pointer-creation.ts";
import type { ConnectorHoverPreview } from "./connector-snap.ts";

export interface CanvasOverlayProps {
  camera: Camera;
  metrics: CellMetrics;
  stageSize: StageSize;
  geometry: PictureGeometry | null;
  selectedShapeId: number | null;
  pointerState: PointerState;
  activeTool?: CreationTool;
  selectedDescription?: DescriptionShape | null;
  hoveredShapeId?: number | null;
  connectorHover?: ConnectorHoverPreview | null;
}

interface BadgeView {
  text: string;
  invalid: boolean;
  placement: { x: number; y: number; flipX: boolean; flipY: boolean };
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

function SelectionPill({
  text,
  bounds,
  stageSize,
}: {
  text: string;
  bounds: OverlayRect | null;
  stageSize: StageSize;
}): ReactElement {
  const { above, ...position } = placeSelectionPill(bounds, stageSize);
  return (
    <div
      className="canvas-selection-pill"
      data-testid="selection-pill"
      data-above={above ? "true" : undefined}
      style={position}
    >
      {text}
    </div>
  );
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
  activeTool = "select",
  selectedDescription = null,
  hoveredShapeId = null,
  connectorHover = null,
}: CanvasOverlayProps): ReactElement | null {
  if (geometry === null) {
    return null;
  }
  const selectionId = activeTool === "select" ? selectedShapeId : null;
  const selectedGeometry = selectionId === null ? null : (geometry.get(selectionId) ?? null);
  const selection = pointerOverlaySelection(selectedGeometry);
  const selectedBounds = selectionId === null ? null : geometry.boundsOf(selectionId);
  const frame = selectedBounds === null ? null : projectBounds(selectedBounds, camera, metrics);
  const handles = selection === null ? [] : projectResizeHandles(selection, camera, metrics);
  const hoverBounds =
    activeTool === "select" && hoveredShapeId !== null && hoveredShapeId !== selectedShapeId
      ? geometry.boundsOf(hoveredShapeId)
      : null;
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
        {hoverBounds !== null ? (
          <rect
            className="canvas-hover-outline"
            data-hover-outline={hoveredShapeId}
            strokeDasharray="3 3"
            {...projectBounds(hoverBounds, camera, metrics)}
          />
        ) : null}
        {selection !== null && frame !== null ? (
          <rect className="canvas-overlay-frame" data-overlay-frame={selection.kind} {...frame} />
        ) : null}
        {handles.map(({ id, ...square }) => (
          <rect key={id} className="canvas-overlay-handle" data-handle={id} {...square} />
        ))}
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
      {selectedGeometry !== null ? (
        <SelectionPill
          text={formatSelectionPill(selectedGeometry, selectedDescription)}
          bounds={frame}
          stageSize={stageSize}
        />
      ) : null}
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
