import type { ReactElement } from "react";
import type {
  DescriptionShape,
  PictureGeometry,
  ShapeGeometry,
} from "../session/diagram-session.ts";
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
  projectAnchorGuide,
  projectBounds,
  projectConnectorTerminal,
  projectResizeHandles,
  projectSnapTargetOutline,
} from "./pointer-overlay.ts";
import type { OverlayRect } from "./pointer-overlay.ts";
import { connectorDropSnap, dragBadgeForState, pointerPointForState } from "./pointer-machine.ts";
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
  maxWidth?: number;
  placement: { x: number; y: number; flipX: boolean; flipY: boolean };
}

interface NearbyAnchorView {
  key: string;
  cx: number;
  cy: number;
  snap: boolean;
}

function snapKeysForState(pointerState: PointerState): Set<string> {
  const destination = connectorDropSnap(pointerState);
  const origin =
    pointerState.kind === "draggingCreate" && pointerState.status !== "invalid"
      ? (pointerState.connectorPlan?.fromSnap ?? null)
      : null;
  const keys = new Set<string>();
  for (const snap of [origin, destination]) {
    if (snap !== null) {
      keys.add(`${String(snap.targetId)}-${snap.anchor}`);
    }
  }
  return keys;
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
    snapKeys = snapKeysForState(pointerState);
  } else if (pointerState.kind === "draggingCreate" && pointerState.connectorPlan !== null) {
    nearby = pointerState.connectorPlan.nearby;
    snapKeys = snapKeysForState(pointerState);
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
  const descriptive =
    badge.invalid &&
    (pointerState.kind === "draggingTerminal" ||
      (pointerState.kind === "draggingCreate" && pointerState.connectorPlan !== null));
  const maxWidth = descriptive ? Math.max(1, Math.min(288, stageSize.width - 24)) : undefined;
  return {
    ...badge,
    maxWidth,
    placement: placeBadge(
      point,
      stageSize,
      maxWidth === undefined ? undefined : { width: maxWidth, height: 48 },
    ),
  };
}

function ConnectorHandles({
  geometry,
  camera,
  metrics,
}: {
  geometry: ShapeGeometry | null;
  camera: Camera;
  metrics: CellMetrics;
}): ReactElement {
  return (
    <>
      {connectorAnchorRings(geometry).map((ring) => {
        const guide = projectAnchorGuide(ring, camera, metrics);
        return (
          <g key={ring.end}>
            <line
              className="canvas-overlay-anchor-guide"
              data-anchor-guide={ring.end}
              strokeDasharray="2 2"
              {...guide}
            />
            <circle
              className="canvas-overlay-anchor-ring"
              data-anchor-ring={ring.end}
              cx={guide.x1}
              cy={guide.y1}
              r={7}
            />
          </g>
        );
      })}
      {connectorTerminalHandles(geometry).map((terminal) => {
        const { center, label } = projectConnectorTerminal(terminal, camera, metrics);
        return (
          <g key={terminal.end}>
            <circle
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
            <text
              className="canvas-overlay-terminal-label"
              data-terminal-label={terminal.end}
              x={label.x}
              y={label.y}
              dominantBaseline="central"
            >
              {label.text}
            </text>
          </g>
        );
      })}
    </>
  );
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
  const nearbyAnchors = nearbyAnchorViews(pointerState, connectorHover, camera, metrics);
  const snapOutline = projectSnapTargetOutline(
    connectorDropSnap(pointerState),
    geometry,
    camera,
    metrics,
  );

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
        {snapOutline !== null ? (
          <rect
            className="canvas-snap-target-outline"
            data-snap-target-outline={snapOutline.targetId}
            {...snapOutline.bounds}
          />
        ) : null}
        {selection !== null && frame !== null ? (
          <rect className="canvas-overlay-frame" data-overlay-frame={selection.kind} {...frame} />
        ) : null}
        {handles.map(({ id, ...square }) => (
          <rect key={id} className="canvas-overlay-handle" data-handle={id} {...square} />
        ))}
        <ConnectorHandles geometry={selectedGeometry} camera={camera} metrics={metrics} />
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
          style={{ left: badge.placement.x, top: badge.placement.y, maxWidth: badge.maxWidth }}
        >
          {badge.text}
        </div>
      ) : null}
    </>
  );
}
