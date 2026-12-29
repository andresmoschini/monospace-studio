import type { Anchor, Direction } from "./diagram-session.ts";

// Temporary structural equivalents of monospace-wasm@0.2.0 geometry types for Commit 1;
// replaced with type imports from ./diagram-session.ts once monospace-wasm is upgraded to 0.2.0.
interface Pos {
  x: number;
  y: number;
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ResolvedAnchor {
  anchor: Anchor;
  cell: Pos;
  leaving: Direction;
}

interface ResolvedEndpoint {
  terminalCell: Pos;
  anchorCell: Pos | null;
  leaving: Direction;
}

type ShapeGeometry =
  | {
      id: number;
      kind: "box";
      bounds: Bounds;
      anchors: [ResolvedAnchor, ResolvedAnchor, ResolvedAnchor, ResolvedAnchor];
    }
  | {
      id: number;
      kind: "line";
      bounds: Bounds;
      orientation: "horizontal" | "vertical";
      anchors: [ResolvedAnchor, ResolvedAnchor, ResolvedAnchor, ResolvedAnchor];
    }
  | {
      id: number;
      kind: "connector";
      from: ResolvedEndpoint | null;
      to: ResolvedEndpoint | null;
    };

export interface PictureGeometry {
  readonly size: number;
  get(id: number): ShapeGeometry | undefined;
  has(id: number): boolean;
  /** Shapes in drawing order (back-to-front), matching `describe().shapes`. */
  all(): readonly ShapeGeometry[];
  /**
   * Bounds for a box or line; for a connector, the bounding box of resolved `terminalCell`
   * coordinates (`1x1` when only one end resolves, `null` when both are unresolved); `null`
   * when `id` is absent.
   */
  boundsOf(id: number): Bounds | null;
}

function connectorBounds(
  from: ResolvedEndpoint | null,
  to: ResolvedEndpoint | null,
): Bounds | null {
  if (from === null) {
    if (to === null) {
      return null;
    }
    return { x: to.terminalCell.x, y: to.terminalCell.y, width: 1, height: 1 };
  }
  if (to === null) {
    return { x: from.terminalCell.x, y: from.terminalCell.y, width: 1, height: 1 };
  }
  const minX = Math.min(from.terminalCell.x, to.terminalCell.x);
  const maxX = Math.max(from.terminalCell.x, to.terminalCell.x);
  const minY = Math.min(from.terminalCell.y, to.terminalCell.y);
  const maxY = Math.max(from.terminalCell.y, to.terminalCell.y);
  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export function createPictureGeometry(shapes: readonly ShapeGeometry[]): PictureGeometry {
  const byId = new Map<number, ShapeGeometry>();
  for (const shape of shapes) {
    byId.set(shape.id, shape);
  }
  const ordered: readonly ShapeGeometry[] = Array.from(byId.values());

  return {
    size: byId.size,
    get(id: number): ShapeGeometry | undefined {
      return byId.get(id);
    },
    has(id: number): boolean {
      return byId.has(id);
    },
    all(): readonly ShapeGeometry[] {
      return ordered;
    },
    boundsOf(id: number): Bounds | null {
      const shape = byId.get(id);
      if (shape === undefined) {
        return null;
      }
      if (shape.kind === "connector") {
        return connectorBounds(shape.from, shape.to);
      }
      return { ...shape.bounds };
    },
  };
}
