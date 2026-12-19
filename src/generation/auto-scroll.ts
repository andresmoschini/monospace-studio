import type { Footprint } from "../session/diagram-session.ts";
import { clampOrigin, contentMinFor, extentCellsFor } from "../canvas/geometry.ts";
import type { CellOrigin, WindowSize } from "../canvas/geometry.ts";

export interface VisibleFootprintCells {
  columns: number;
  rows: number;
}

export interface AutoScrollInput {
  /** The accepted candidate block whose visibility triggers and drives the target. */
  footprint: Footprint | null;
  /** Full resulting content footprint used to clamp the origin; defaults to `footprint`. */
  clampFootprint?: Footprint | null;
  window: WindowSize;
  origin: CellOrigin;
}

// 0031-A1: count inclusive footprint cells intersecting the visible window on each axis.
export function visibleFootprintCells(
  footprint: Footprint,
  window: WindowSize,
  origin: CellOrigin,
): VisibleFootprintCells {
  const visibleColumns = Math.max(
    0,
    Math.min(footprint.max.x, origin.x + window.width - 1) -
      Math.max(footprint.min.x, origin.x) +
      1,
  );
  const visibleRows = Math.max(
    0,
    Math.min(footprint.max.y, origin.y + window.height - 1) -
      Math.max(footprint.min.y, origin.y) +
      1,
  );
  return { columns: visibleColumns, rows: visibleRows };
}

// 0031-A2: minimal whole-cell shift on one axis to reveal the footprint block.
export function minimalAxisOrigin(
  fmin: number,
  fmax: number,
  origin: number,
  windowCells: number,
): number {
  const end = origin + windowCells - 1;
  const blockSize = fmax - fmin + 1;
  if (blockSize > windowCells) {
    if (fmin <= origin && fmax >= end) {
      return origin;
    }
    if (fmin > origin) {
      return fmin;
    }
    if (fmax < end) {
      return fmax - windowCells + 1;
    }
    return origin;
  }
  if (fmax < origin) {
    return fmin;
  }
  if (fmin > end) {
    return fmax - windowCells + 1;
  }
  if (fmin < origin) {
    return fmin;
  }
  if (fmax > end) {
    return fmax - windowCells + 1;
  }
  return origin;
}

// 0031-A1 0031-A2 0031-A4: returns the target origin, clamped to spec 0030's content bounds.
// When the trigger does not fire, or the footprint is empty, the current origin is returned as-is.
export function autoScrollOriginFor(input: AutoScrollInput): CellOrigin {
  const { footprint, window, origin } = input;
  if (footprint === null) {
    return origin;
  }
  const visible = visibleFootprintCells(footprint, window, origin);
  if (!(visible.columns === 0 || visible.rows <= 1)) {
    return origin;
  }
  const target: CellOrigin = {
    x: minimalAxisOrigin(footprint.min.x, footprint.max.x, origin.x, window.width),
    y: minimalAxisOrigin(footprint.min.y, footprint.max.y, origin.y, window.height),
  };
  const boundsFootprint = input.clampFootprint ?? footprint;
  const min = contentMinFor(boundsFootprint);
  const extent = extentCellsFor(boundsFootprint, window);
  return clampOrigin(target, extent, window, min);
}
