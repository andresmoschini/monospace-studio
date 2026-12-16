import type { Footprint, WindowRect } from "../session/diagram-session.ts";

export interface WindowSize {
  width: number;
  height: number;
}

export interface CellOrigin {
  x: number;
  y: number;
}

export interface CellExtent {
  width: number;
  height: number;
}

export interface ScrollableSizePx {
  width: number;
  height: number;
}

export interface CellMetrics {
  charWidth: number;
  lineHeight: number;
}

export interface WindowSizeInput {
  viewportWidth: number;
  viewportHeight: number;
  charWidth: number;
  lineHeight: number;
  paddingX: number;
  paddingY: number;
  rulerWidth: number;
  rulerHeight: number;
}

export interface ScrollableSizeInput {
  viewportWidth: number;
  viewportHeight: number;
  charWidth: number;
  lineHeight: number;
  paddingX: number;
  paddingY: number;
  rulerWidth: number;
  rulerHeight: number;
  footprint: Footprint | null;
}

export interface OriginForScrollInput {
  scrollLeft: number;
  scrollTop: number;
  charWidth: number;
  lineHeight: number;
  extentCells: CellExtent;
  windowSize: WindowSize;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function availablePixels(size: number, ruler: number, padding: number): number {
  return Math.max(0, size - ruler - padding);
}

// A1: the window covers the visible cells plus the partial cell at the far edge, and never
// collapses to a zero axis that WindowRect would refuse.
export function windowSizeFor(input: WindowSizeInput): WindowSize {
  const availableWidth = availablePixels(input.viewportWidth, input.rulerWidth, input.paddingX);
  const availableHeight = availablePixels(input.viewportHeight, input.rulerHeight, input.paddingY);
  return {
    width: clamp(Math.ceil(availableWidth / input.charWidth), 1, 65535),
    height: clamp(Math.ceil(availableHeight / input.lineHeight), 1, 65535),
  };
}

export function fitCellsFor(input: WindowSizeInput): WindowSize {
  const availableWidth = availablePixels(input.viewportWidth, input.rulerWidth, input.paddingX);
  const availableHeight = availablePixels(input.viewportHeight, input.rulerHeight, input.paddingY);
  return {
    width: Math.max(0, Math.floor(availableWidth / input.charWidth)),
    height: Math.max(0, Math.floor(availableHeight / input.lineHeight)),
  };
}

// A6: the scrollable content covers the footprint anchored at (0, 0), and at least the first
// screen, so the window never scrolls into empty space.
export function extentCellsFor(footprint: Footprint | null, windowSize: WindowSize): CellExtent {
  const footprintWidth = footprint === null ? 0 : Math.max(0, footprint.max.x + 1);
  const footprintHeight = footprint === null ? 0 : Math.max(0, footprint.max.y + 1);
  return {
    width: Math.max(windowSize.width, footprintWidth),
    height: Math.max(windowSize.height, footprintHeight),
  };
}

// A6: only a footprint larger than the whole cells that fit on the first screen grows the
// scrollable area past the viewport. A footprint within `fitCells` (empty or fits completely)
// leaves the scrollable area exactly the viewport minus the rulers, so no spurious scrollbar
// appears; a footprint whose last stamped cell lands in the partial edge cell (past `fitCells`
// but within the ceiling window) still gets the extra scroll pixels needed to reveal it.
export function scrollableSizePxFor(input: ScrollableSizeInput): ScrollableSizePx {
  const fitCells = fitCellsFor(input);
  const footprintWidth = input.footprint === null ? 0 : Math.max(0, input.footprint.max.x + 1);
  const footprintHeight = input.footprint === null ? 0 : Math.max(0, input.footprint.max.y + 1);
  const width =
    footprintWidth > fitCells.width
      ? footprintWidth * input.charWidth + input.paddingX
      : Math.max(0, input.viewportWidth - input.rulerWidth);
  const height =
    footprintHeight > fitCells.height
      ? footprintHeight * input.lineHeight + input.paddingY
      : Math.max(0, input.viewportHeight - input.rulerHeight);
  return { width, height };
}

export function clampOrigin(
  origin: CellOrigin,
  extentCells: CellExtent,
  windowSize: WindowSize,
): CellOrigin {
  const maxX = Math.max(0, extentCells.width - windowSize.width);
  const maxY = Math.max(0, extentCells.height - windowSize.height);
  return {
    x: clamp(origin.x, 0, maxX),
    y: clamp(origin.y, 0, maxY),
  };
}

// A2: scroll position names the cell whose top-left corner is at or before the scroll offset.
export function originForScroll(input: OriginForScrollInput): CellOrigin {
  const raw: CellOrigin = {
    x: Math.floor(input.scrollLeft / input.charWidth),
    y: Math.floor(input.scrollTop / input.lineHeight),
  };
  return clampOrigin(raw, input.extentCells, input.windowSize);
}

// A9: the tight bounding box of the footprint, in the coordinates WindowRect uses.
export function footprintRect(footprint: Footprint | null): WindowRect | null {
  if (footprint === null) {
    return null;
  }
  return {
    x: footprint.min.x,
    y: footprint.min.y,
    width: footprint.max.x - footprint.min.x + 1,
    height: footprint.max.y - footprint.min.y + 1,
  };
}

export interface CellPointInput {
  /** Pointer coordinates already referred to the viewport (clientX/clientY). */
  pointerX: number;
  pointerY: number;
  /** Left/top of the <pre> content box in client coordinates (bounding rect plus padding). */
  contentLeft: number;
  contentTop: number;
  charWidth: number;
  lineHeight: number;
  window: WindowRect;
}

export function cellAtPoint(input: CellPointInput): { row: number; column: number } | null {
  if (input.charWidth <= 0 || input.lineHeight <= 0) {
    return null;
  }
  const localColumn = Math.floor((input.pointerX - input.contentLeft) / input.charWidth);
  const localRow = Math.floor((input.pointerY - input.contentTop) / input.lineHeight);
  if (localColumn < 0 || localRow < 0) {
    return null;
  }
  if (localColumn >= input.window.width || localRow >= input.window.height) {
    return null;
  }
  return { row: input.window.y + localRow, column: input.window.x + localColumn };
}
