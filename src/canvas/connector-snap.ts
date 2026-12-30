import type {
  Anchor,
  Bounds,
  Command,
  DescriptionEndpoint,
  Direction,
  End,
  PictureGeometry,
  Pos,
  ResolvedAnchor,
  ShapeGeometry,
} from "../session/diagram-session.ts";

export const CONNECTOR_SNAP_RADIUS_CELLS = 3;

export interface SnapTarget {
  targetId: number;
  anchor: Anchor;
  /** The anchor's own cell (never the adjacent leaving cell). */
  cell: Pos;
  exact: boolean;
}

export interface NearbyAnchor {
  targetId: number;
  anchor: Anchor;
  cell: Pos;
  leaving: Direction;
}

export interface OriginalEndpointReference {
  target: number;
  anchor: Anchor;
}

export interface TerminalDropPlan {
  command: Command | null;
  snap: SnapTarget | null;
  noop: boolean;
}

export interface ConnectorHoverPreview {
  cell: Pos;
  nearby: NearbyAnchor[];
  snap: SnapTarget | null;
}

interface RankedCandidate extends SnapTarget {
  z: number;
  anchorIndex: number;
}

const CANONICAL_ANCHOR_ORDER: readonly Anchor[] = ["top", "right", "bottom", "left"];

export function leavingVector(leaving: Direction): Pos {
  switch (leaving) {
    case "up":
      return { x: 0, y: -1 };
    case "right":
      return { x: 1, y: 0 };
    case "down":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
  }
}

function axisDistanceOutside(value: number, low: number, high: number): number {
  if (value < low) {
    return low - value;
  }
  if (value > high) {
    return value - high;
  }
  return 0;
}

// 0044-A2: maximum-axis cell distance from a cell to a bounds rectangle (0 when inside).
export function cellDistanceToBounds(cell: Pos, bounds: Bounds): number {
  const dx = axisDistanceOutside(cell.x, bounds.x, bounds.x + bounds.width - 1);
  const dy = axisDistanceOutside(cell.y, bounds.y, bounds.y + bounds.height - 1);
  return Math.max(dx, dy);
}

function isAttachableShape(
  shape: ShapeGeometry,
): shape is Extract<ShapeGeometry, { anchors: ResolvedAnchor[] }> {
  return shape.kind === "box" || shape.kind === "line";
}

function anchorsForShape(
  shape: Extract<ShapeGeometry, { anchors: ResolvedAnchor[] }>,
): NearbyAnchor[] {
  return shape.anchors.map((anchor) => ({
    targetId: shape.id,
    anchor: anchor.anchor,
    cell: { x: anchor.cell.x, y: anchor.cell.y },
    leaving: anchor.leaving,
  }));
}

// 0044-A2: every ResolvedAnchor of every box or line within 3 maximum-axis cells of the pointer
// cell; connectors are excluded.
export function nearbyAnchors(geometry: PictureGeometry, cell: Pos): NearbyAnchor[] {
  const nearby: NearbyAnchor[] = [];
  for (const shape of geometry.all()) {
    if (!isAttachableShape(shape)) {
      continue;
    }
    if (cellDistanceToBounds(cell, shape.bounds) > CONNECTOR_SNAP_RADIUS_CELLS) {
      continue;
    }
    nearby.push(...anchorsForShape(shape));
  }
  return nearby;
}

function samePos(a: Pos, b: Pos): boolean {
  return a.x === b.x && a.y === b.y;
}

function adjacentLeavingCell(anchor: ResolvedAnchor): Pos {
  const vector = leavingVector(anchor.leaving);
  return { x: anchor.cell.x + vector.x, y: anchor.cell.y + vector.y };
}

function candidateForAnchor(
  shapeId: number,
  z: number,
  anchor: ResolvedAnchor,
  anchorIndex: number,
  cell: Pos,
): RankedCandidate | null {
  if (samePos(cell, anchor.cell)) {
    return {
      targetId: shapeId,
      anchor: anchor.anchor,
      cell: { x: anchor.cell.x, y: anchor.cell.y },
      exact: true,
      z,
      anchorIndex,
    };
  }
  if (samePos(cell, adjacentLeavingCell(anchor))) {
    return {
      targetId: shapeId,
      anchor: anchor.anchor,
      cell: { x: anchor.cell.x, y: anchor.cell.y },
      exact: false,
      z,
      anchorIndex,
    };
  }
  return null;
}

// 0044-A3: exact anchor cell > adjacent leaving cell > higher Z-order > top > right > bottom > left.
function isBetterCandidate(candidate: RankedCandidate, best: RankedCandidate | null): boolean {
  if (best === null) {
    return true;
  }
  if (candidate.exact !== best.exact) {
    return candidate.exact;
  }
  if (candidate.z !== best.z) {
    return candidate.z > best.z;
  }
  return candidate.anchorIndex < best.anchorIndex;
}

function anchorRank(anchor: ResolvedAnchor): number {
  const index = CANONICAL_ANCHOR_ORDER.indexOf(anchor.anchor);
  return index < 0 ? CANONICAL_ANCHOR_ORDER.length : index;
}

// 0044-A3: the winning snap target for the pointer cell, or null when nothing snaps.
export function snapTargetForCell(geometry: PictureGeometry, cell: Pos): SnapTarget | null {
  let best: RankedCandidate | null = null;
  const shapes = geometry.all();
  for (let z = 0; z < shapes.length; z += 1) {
    const shape = shapes[z];
    if (shape === undefined || !isAttachableShape(shape)) {
      continue;
    }
    for (const anchor of shape.anchors) {
      const candidate = candidateForAnchor(shape.id, z, anchor, anchorRank(anchor), cell);
      if (candidate !== null && isBetterCandidate(candidate, best)) {
        best = candidate;
      }
    }
  }
  if (best === null) {
    return null;
  }
  return { targetId: best.targetId, anchor: best.anchor, cell: best.cell, exact: best.exact };
}

// 0047-A1: connector tool hover preview for a discrete cell, or null when nothing is nearby.
export function connectorHoverForCell(
  geometry: PictureGeometry | null,
  cell: Pos,
): ConnectorHoverPreview | null {
  if (geometry === null) {
    return null;
  }
  const nearby = nearbyAnchors(geometry, cell);
  const snap = snapTargetForCell(geometry, cell);
  if (nearby.length === 0 && snap === null) {
    return null;
  }
  return { cell: { x: cell.x, y: cell.y }, nearby, snap };
}

function nearbyAnchorKey(entry: NearbyAnchor): string {
  return `${String(entry.targetId)}-${entry.anchor}@${String(entry.cell.x)},${String(entry.cell.y)}`;
}

function sameNearbyAnchors(a: readonly NearbyAnchor[], b: readonly NearbyAnchor[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const keys = new Set(a.map(nearbyAnchorKey));
  return b.every((entry) => keys.has(nearbyAnchorKey(entry)));
}

function sameSnapTarget(a: SnapTarget | null, b: SnapTarget | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.targetId === b.targetId && a.anchor === b.anchor && a.exact === b.exact;
}

// 0047-A1: compares the rendered anchor set and snap target so callers skip unchanged updates.
export function sameConnectorHover(
  a: ConnectorHoverPreview | null,
  b: ConnectorHoverPreview | null,
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return sameNearbyAnchors(a.nearby, b.nearby) && sameSnapTarget(a.snap, b.snap);
}

// 0044-A4: reads the connector endpoint's original reference, or null for a free point.
export function originalEndpointReference(
  endpoint: DescriptionEndpoint | null | undefined,
): OriginalEndpointReference | null {
  if (endpoint === null || endpoint === undefined || endpoint.at.kind !== "reference") {
    return null;
  }
  return { target: endpoint.at.shape, anchor: endpoint.at.anchor };
}

export function buildHangCommand(
  connectorId: number,
  end: End,
  target: number,
  anchor: Anchor,
): Command {
  return { kind: "hang", id: connectorId, end, target, anchor };
}

export function buildSetEndpointPointCommand(connectorId: number, end: End, at: Pos): Command {
  return { kind: "setEndpointPoint", id: connectorId, end, at: { x: at.x, y: at.y } };
}

// 0044-A4 0044-A5 0044-A6: plans the terminal drop command. Returning onto the endpoint's
// original reference is a protective no-op that preserves manual `offset` and `out`.
export function planTerminalDrop(
  connectorId: number,
  end: End,
  cell: Pos,
  geometry: PictureGeometry,
  original: OriginalEndpointReference | null,
): TerminalDropPlan {
  const snap = snapTargetForCell(geometry, cell);
  if (snap === null) {
    return {
      command: buildSetEndpointPointCommand(connectorId, end, cell),
      snap: null,
      noop: false,
    };
  }
  if (original !== null && original.target === snap.targetId && original.anchor === snap.anchor) {
    return { command: null, snap, noop: true };
  }
  return {
    command: buildHangCommand(connectorId, end, snap.targetId, snap.anchor),
    snap,
    noop: false,
  };
}
