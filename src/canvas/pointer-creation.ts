import type {
  Anchor,
  Direction,
  PictureGeometry,
  Pos,
  ShapeInput,
} from "../session/diagram-session.ts";
import {
  BOX_HEIGHT,
  BOX_WIDTH,
  LINE_LEN,
  MAX_COORDINATE,
  MIN_COORDINATE,
} from "../editing/create-shape.ts";
import { I16_MAX, I16_MIN, U16_MAX } from "./camera.ts";
import { nearbyAnchors, snapTargetForCell } from "./connector-snap.ts";
import type { NearbyAnchor, SnapTarget } from "./connector-snap.ts";

export type CreationTool = "select" | "box" | "line" | "connector";
export type CreationShapeTool = Exclude<CreationTool, "select">;

export type CreationBoxShape = Extract<ShapeInput, { kind: "box" }>;
export type CreationLineShape = Extract<ShapeInput, { kind: "line" }>;
export type CreationConnectorShape = Extract<ShapeInput, { kind: "connector" }>;

export type CreationConnectorEndpoint =
  | { kind: "reference"; shape: number; anchor: Anchor; cell: Pos }
  | { kind: "point"; cell: Pos; leaving: Direction };

export interface ConnectorCreationPlan {
  shape: CreationConnectorShape;
  from: CreationConnectorEndpoint;
  to: CreationConnectorEndpoint;
  fromSnap: SnapTarget | null;
  toSnap: SnapTarget | null;
  nearby: NearbyAnchor[];
  invalid: boolean;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function truncOrZero(value: number): number {
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

function clampI16(value: number): number {
  return clamp(truncOrZero(value), I16_MIN, I16_MAX);
}

function clampCell(cell: Pos): Pos {
  return { x: clampI16(cell.x), y: clampI16(cell.y) };
}

function clampSpan(
  start: number,
  current: number,
  minimum: number,
): { origin: number; size: number } {
  const a = clampI16(start);
  const c = clampI16(current);
  let origin: number;
  let size: number;
  if (c >= a) {
    origin = a;
    size = Math.max(minimum, c - a + 1);
  } else {
    size = Math.max(minimum, a - c + 1);
    origin = a - size + 1;
  }
  size = Math.min(size, U16_MAX);
  origin = Math.max(origin, I16_MIN);
  const maxSize = Math.min(U16_MAX, I16_MAX - origin + 1);
  if (size > maxSize) {
    size = maxSize;
  }
  if (size < minimum) {
    origin = I16_MAX - minimum + 1;
    size = minimum;
  }
  return { origin, size };
}

// Spec 0045: a Box drag spans all four quadrants from the anchor cell, clamping to a 2x2
// minimum and signed 16-bit / unsigned 16-bit bounds.
export function buildDraggedBox(startCell: Pos, currentCell: Pos): CreationBoxShape {
  const horizontal = clampSpan(startCell.x, currentCell.x, 2);
  const vertical = clampSpan(startCell.y, currentCell.y, 2);
  return {
    kind: "box",
    at: { x: horizontal.origin, y: vertical.origin },
    size: { width: horizontal.size, height: vertical.size },
    stroke: "light",
    text: "Box",
  };
}

// Spec 0045: a Box single-click inserts the default 11x3 light box anchored at the cell.
export function buildDefaultBox(cell: Pos): CreationBoxShape {
  const x = clamp(clampI16(cell.x), MIN_COORDINATE, MAX_COORDINATE - BOX_WIDTH + 1);
  const y = clamp(clampI16(cell.y), MIN_COORDINATE, MAX_COORDINATE - BOX_HEIGHT + 1);
  return {
    kind: "box",
    at: { x, y },
    size: { width: BOX_WIDTH, height: BOX_HEIGHT },
    stroke: "light",
    text: "Box",
  };
}

function lineLength(raw: number, origin: number): number {
  const maxLength = Math.min(U16_MAX, I16_MAX - origin + 1);
  return clamp(raw, 1, Math.max(1, maxLength));
}

export interface LineSpan {
  at: Pos;
  len: number;
  orientation: "horizontal" | "vertical";
}

// Spec 0045 0048: a Line span picks the dominant axis, supports reverse drags from the top-left
// cell of the span, enforces a minimum length of 1, and preserves `zeroDeltaOrientation` when the
// current cell equals the pivot.
export function buildDraggedLineSpan(
  pivotCell: Pos,
  currentCell: Pos,
  zeroDeltaOrientation: "horizontal" | "vertical" = "horizontal",
): LineSpan {
  const start = clampCell(pivotCell);
  const current = clampCell(currentCell);
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  if (dx === 0 && dy === 0) {
    return { at: { x: start.x, y: start.y }, len: 1, orientation: zeroDeltaOrientation };
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    const x = Math.min(start.x, current.x);
    const len = lineLength(Math.abs(dx) + 1, x);
    return { at: { x, y: start.y }, len, orientation: "horizontal" };
  }
  const y = Math.min(start.y, current.y);
  const len = lineLength(Math.abs(dy) + 1, y);
  return { at: { x: start.x, y }, len, orientation: "vertical" };
}

// Spec 0045: a Line drag delegates to the shared line-span geometry.
export function buildDraggedLine(startCell: Pos, currentCell: Pos): CreationLineShape {
  const span = buildDraggedLineSpan(startCell, currentCell);
  return { kind: "line", ...span, stroke: "light" };
}

// Spec 0045: a Line single-click inserts the default vertical light line of length 5.
export function buildDefaultLine(cell: Pos): CreationLineShape {
  const x = clampI16(cell.x);
  const y = clamp(clampI16(cell.y), MIN_COORDINATE, MAX_COORDINATE - LINE_LEN + 1);
  return {
    kind: "line",
    at: { x, y },
    len: LINE_LEN,
    orientation: "vertical",
    stroke: "light",
  };
}

function leavingFor(from: Pos, to: Pos): { from: Direction; to: Direction } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { from: "right", to: "left" } : { from: "left", to: "right" };
  }
  return dy >= 0 ? { from: "down", to: "up" } : { from: "up", to: "down" };
}

function referenceEndpoint(snap: SnapTarget): CreationConnectorEndpoint {
  return { kind: "reference", shape: snap.targetId, anchor: snap.anchor, cell: snap.cell };
}

function pointEndpoint(
  cell: Pos,
  leaving: Direction,
  terminal: CreationConnectorShape["from"]["terminal"],
): CreationConnectorShape["from"] {
  const at = clampCell(cell);
  return {
    at: { kind: "point", x: at.x, y: at.y },
    leaving,
    terminal,
  };
}

function creationNearbyAnchors(
  geometry: PictureGeometry,
  fromCell: Pos,
  toCell: Pos,
): NearbyAnchor[] {
  const seen = new Set<string>();
  const combined: NearbyAnchor[] = [];
  for (const anchor of [...nearbyAnchors(geometry, fromCell), ...nearbyAnchors(geometry, toCell)]) {
    const key = `${String(anchor.targetId)}:${anchor.anchor}`;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(anchor);
    }
  }
  return combined;
}

// Spec 0045: one Connector creation plan resolves both endpoints against the S2 snap
// precedence, infers `leaving` from the effective drag vector, and applies default terminals.
export function buildConnectorCreationPlan(
  geometry: PictureGeometry | null,
  fromCell: Pos,
  toCell: Pos,
): ConnectorCreationPlan {
  const fromSnap = geometry === null ? null : snapTargetForCell(geometry, fromCell);
  const toSnap = geometry === null ? null : snapTargetForCell(geometry, toCell);
  const from = fromSnap;
  const effectiveFrom = from === null ? clampCell(fromCell) : from.cell;
  const effectiveTo = toSnap === null ? clampCell(toCell) : toSnap.cell;
  const directions = leavingFor(effectiveFrom, effectiveTo);
  const endpointFrom: CreationConnectorEndpoint =
    from === null
      ? { kind: "point", cell: effectiveFrom, leaving: directions.from }
      : referenceEndpoint(from);
  const endpointTo: CreationConnectorEndpoint =
    toSnap === null
      ? { kind: "point", cell: effectiveTo, leaving: directions.to }
      : referenceEndpoint(toSnap);
  const fromShape =
    from === null
      ? pointEndpoint(effectiveFrom, directions.from, { kind: "arm" })
      : {
          at: { kind: "reference" as const, shape: from.targetId, anchor: from.anchor },
          terminal: { kind: "arm" as const },
        };
  const toShape =
    toSnap === null
      ? pointEndpoint(effectiveTo, directions.to, { kind: "symbol", style: "solid" })
      : {
          at: { kind: "reference" as const, shape: toSnap.targetId, anchor: toSnap.anchor },
          terminal: { kind: "symbol" as const, style: "solid" },
        };
  const sameReference =
    from !== null &&
    toSnap !== null &&
    from.targetId === toSnap.targetId &&
    from.anchor === toSnap.anchor;
  return {
    shape: { kind: "connector", from: fromShape, to: toShape, stroke: "light" },
    from: endpointFrom,
    to: endpointTo,
    fromSnap,
    toSnap,
    nearby: geometry === null ? [] : creationNearbyAnchors(geometry, fromCell, toCell),
    invalid: sameReference,
  };
}

export function formatBoxCreationBadge(shape: CreationBoxShape): string {
  return `${shape.size.width} × ${shape.size.height}`;
}

export function formatLineCreationBadge(shape: CreationLineShape): string {
  return `len ${shape.len}`;
}

function formatConnectorEndpoint(endpoint: CreationConnectorEndpoint): string {
  if (endpoint.kind === "reference") {
    return `#${String(endpoint.shape)} ${endpoint.anchor}`;
  }
  return `(${String(endpoint.cell.x)}, ${String(endpoint.cell.y)})`;
}

export function formatConnectorCreationBadge(plan: ConnectorCreationPlan): string {
  return `from ${formatConnectorEndpoint(plan.from)} → to ${formatConnectorEndpoint(plan.to)}`;
}

export function connectorDropReason(reason?: string): string {
  const message = reason?.trim();
  return message && message.toLowerCase() !== "invalid"
    ? message
    : "Cannot place connector — pick another target";
}

export function connectorCreationInvalidReason(
  plan: ConnectorCreationPlan,
  reason?: string,
): string {
  return plan.invalid ? "Same anchor — pick another target" : connectorDropReason(reason);
}
