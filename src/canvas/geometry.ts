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

export interface ViewportMeasurement {
  viewportWidth: number;
  viewportHeight: number;
  charWidth: number;
  lineHeight: number;
  paddingX: number;
  paddingY: number;
  rulerHeight: number;
  rootFontSize: number;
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
  contentMin?: CellOrigin;
}

export interface ScrollForOrigin {
  left: number;
  top: number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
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

// 0030-A1: the virtual top-left of scrollable content is never positive, so origin (0, 0) stays
// reachable and nonnegative diagrams keep contentMin = 0.
export function contentMinFor(footprint: Footprint | null): CellOrigin {
  return {
    x: normalizeZero(Math.min(0, footprint === null ? 0 : footprint.min.x)),
    y: normalizeZero(Math.min(0, footprint === null ? 0 : footprint.min.y)),
  };
}

// 0030-A1: far is the exclusive end of the content: the union of the footprint with a full first
// screen anchored at (0, 0).
export function farFor(footprint: Footprint | null, windowSize: WindowSize): CellExtent {
  return {
    width: Math.max(windowSize.width, footprint === null ? 0 : footprint.max.x + 1),
    height: Math.max(windowSize.height, footprint === null ? 0 : footprint.max.y + 1),
  };
}

// 0009-A6 0030-A1: extent covers the union of the footprint with a full first screen at (0, 0),
// measured from contentMin so negative coordinates are never dropped.
export function extentCellsFor(footprint: Footprint | null, windowSize: WindowSize): CellExtent {
  const min = contentMinFor(footprint);
  const far = farFor(footprint, windowSize);
  return {
    width: far.width - min.x,
    height: far.height - min.y,
  };
}

// 0009-A6 0030-A1: only a footprint larger than the whole cells that fit on the first screen or
// with a negative minimum grows the scrollable area past the viewport. A nonnegative footprint
// within `fitCells` (empty or fits completely) leaves the scrollable area exactly the viewport
// minus the rulers, so no spurious scrollbar appears; a footprint whose last stamped cell lands in
// the partial edge cell (past `fitCells` but within the ceiling window) still gets the extra
// scroll pixels needed to reveal it.
export function scrollableSizePxFor(input: ScrollableSizeInput): ScrollableSizePx {
  const fitCells = fitCellsFor(input);
  const windowSize = windowSizeFor(input);
  const min = contentMinFor(input.footprint);
  const far = farFor(input.footprint, windowSize);
  const footprintWidth = input.footprint === null ? 0 : input.footprint.max.x + 1;
  const footprintHeight = input.footprint === null ? 0 : input.footprint.max.y + 1;
  const widthScrolls = input.footprint !== null && (min.x < 0 || footprintWidth > fitCells.width);
  const heightScrolls =
    input.footprint !== null && (min.y < 0 || footprintHeight > fitCells.height);
  const width = widthScrolls
    ? (far.width - min.x) * input.charWidth + input.paddingX
    : Math.max(0, input.viewportWidth - input.rulerWidth);
  const height = heightScrolls
    ? (far.height - min.y) * input.lineHeight + input.paddingY
    : Math.max(0, input.viewportHeight - input.rulerHeight);
  return { width, height };
}

// 0030-A2: the origin range is [contentMin, contentMin + extentCells - windowSize].
export function clampOrigin(
  origin: CellOrigin,
  extentCells: CellExtent,
  windowSize: WindowSize,
  contentMin: CellOrigin = { x: 0, y: 0 },
): CellOrigin {
  const maxX = Math.max(contentMin.x, contentMin.x + extentCells.width - windowSize.width);
  const maxY = Math.max(contentMin.y, contentMin.y + extentCells.height - windowSize.height);
  return {
    x: clamp(origin.x, contentMin.x, maxX),
    y: clamp(origin.y, contentMin.y, maxY),
  };
}

// 0009-A2 0030-A2: scroll position names the cell whose top-left corner is at or before the
// scroll offset, relative to contentMin.
export function originForScroll(input: OriginForScrollInput): CellOrigin {
  const min = input.contentMin ?? { x: 0, y: 0 };
  const raw: CellOrigin = {
    x: min.x + Math.floor(input.scrollLeft / input.charWidth),
    y: min.y + Math.floor(input.scrollTop / input.lineHeight),
  };
  return clampOrigin(raw, input.extentCells, input.windowSize, min);
}

// 0030-A2: the pixel scroll that places an origin cell in the viewport is measured from contentMin.
export function scrollForOrigin(
  origin: CellOrigin,
  contentMin: CellOrigin,
  metrics: CellMetrics,
): ScrollForOrigin {
  return {
    left: normalizeZero((origin.x - contentMin.x) * metrics.charWidth),
    top: normalizeZero((origin.y - contentMin.y) * metrics.lineHeight),
  };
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
