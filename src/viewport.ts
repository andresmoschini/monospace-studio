import type { Footprint, MonospaceSession, WindowRect } from "monospace-wasm";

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

export interface ColumnRuler {
  labels: string;
  ticks: string;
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

export interface MeasureViewportInput {
  viewportEl: HTMLElement;
  probeEl: HTMLElement | null;
  rulerXEl: HTMLElement | null;
  showGrid: boolean;
  zoomScale: number;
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

export function renderCompleteDiagramText(session: MonospaceSession): string {
  const footprint = session.footprint();
  if (footprint === null) {
    return "";
  }
  const rect = footprintRect(footprint);
  if (rect === null) {
    return "";
  }
  return session.render(rect).text;
}

// A7: the rulers label absolute diagram coordinates for the visible window, so scrolled
// windows show the cells actually on screen.
export function buildColumnRuler(originX: number, windowWidth: number): ColumnRuler {
  const labelChars = Array.from({ length: windowWidth }, () => " ");
  const tickChars = Array.from({ length: windowWidth }, (_, index) => {
    const column = originX + index;
    if (column % 10 === 0) return "|";
    if (column % 5 === 0) return ":";
    return ".";
  });

  const firstLabelColumn = Math.ceil(originX / 10) * 10;
  for (let column = firstLabelColumn; column < originX + windowWidth; column += 10) {
    const text = String(column);
    const start = column - originX;
    for (let i = 0; i < text.length && start + i < windowWidth; i += 1) {
      labelChars[start + i] = text[i] ?? " ";
    }
  }

  return { labels: labelChars.join(""), ticks: tickChars.join("") };
}

export function rowRulerDigitsFor(extentHeight: number): number {
  return Math.max(2, String(extentHeight).length);
}

// The row ruler's width is derived from the same inputs as its CSS: fixed digit count, the
// current cell width, the horizontal padding of `.ruler-y-slice` and its 1px right border under
// border-box sizing. Deriving it avoids a feedback loop through the previous DOM width.
export function rulerYWidthFor(
  extentHeight: number,
  charWidth: number,
  rootFontSize: number,
): number {
  const characters = rowRulerDigitsFor(extentHeight) + 2;
  return characters * charWidth + 0.84 * rootFontSize + 1;
}

// A7: the row-ruler width is fixed by the scrollable extent's digit count, so crossing a
// digit boundary (99 to 100) while scrolling never shifts the canvas width.
export function buildRowRuler(originY: number, windowHeight: number, extentHeight: number): string {
  const digits = rowRulerDigitsFor(extentHeight);
  const lines: string[] = [];
  for (let offset = 0; offset < windowHeight; offset += 1) {
    const row = originY + offset;
    if (row % 5 === 0) {
      lines.push(`${String(row).padStart(digits, " ")} -`);
    } else {
      lines.push(`${" ".repeat(digits)} .`);
    }
  }
  return lines.join("\n");
}

function parsePixelValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function fallbackFontSize(computed: CSSStyleDeclaration | null, zoomScale: number): number {
  if (computed !== null) {
    const fontSize = Number.parseFloat(computed.fontSize);
    if (Number.isFinite(fontSize) && fontSize > 0) {
      return fontSize;
    }
  }
  return 13 * zoomScale;
}

function fallbackMetrics(computed: CSSStyleDeclaration | null, zoomScale: number): CellMetrics {
  const fontSize = fallbackFontSize(computed, zoomScale);
  const computedLineHeight =
    computed === null ? Number.NaN : Number.parseFloat(computed.lineHeight);
  const lineHeight =
    Number.isFinite(computedLineHeight) && computedLineHeight > 0
      ? computedLineHeight
      : fontSize * 1.15;
  return { charWidth: fontSize * 0.6, lineHeight };
}

// Measures the rendered probe text, never a hard-coded cell size: the font stack resolves to
// system fonts whose glyph advance and line stride differ by machine. When layout is absent
// (jsdom) the computed style supplies the same fallbacks.
export function measureCellMetrics(probeEl: HTMLElement, zoomScale: number): CellMetrics {
  const computed = getComputedStyle(probeEl);
  const fallback = fallbackMetrics(computed, zoomScale);
  const textNode = probeEl.firstChild;
  if (textNode === null || textNode.nodeType !== Node.TEXT_NODE) {
    return fallback;
  }

  const text = textNode.textContent ?? "";
  const lines = text.split("\n");
  if (lines.length < 2) {
    return fallback;
  }
  const firstLine = lines[0] ?? "";
  const secondLineStart = firstLine.length + 1;
  if (firstLine.length === 0 || text.length < secondLineStart + 1) {
    return fallback;
  }

  const doc = probeEl.ownerDocument;
  const createRange = (start: number, end: number): DOMRect | null => {
    const range = doc.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, end);
    if (typeof range.getBoundingClientRect !== "function") {
      return null;
    }
    return range.getBoundingClientRect();
  };

  const firstLineRect = createRange(0, Math.min(10, firstLine.length));
  const secondLineRect = createRange(secondLineStart, secondLineStart + 1);
  if (firstLineRect === null || secondLineRect === null) {
    return fallback;
  }
  const charWidth = firstLineRect.width / Math.min(10, firstLine.length);
  const lineHeight = secondLineRect.top - firstLineRect.top;

  return {
    charWidth: charWidth > 0 && Number.isFinite(charWidth) ? charWidth : fallback.charWidth,
    lineHeight: lineHeight > 0 && Number.isFinite(lineHeight) ? lineHeight : fallback.lineHeight,
  };
}

function measureRulerHeight(rulerEl: HTMLElement | null): number {
  if (rulerEl === null) {
    return 0;
  }
  const rect = rulerEl.getBoundingClientRect();
  if (rect.height > 0) {
    return Math.ceil(rect.height);
  }
  return Math.ceil(rulerEl.offsetHeight);
}

// Exported so component tests under jsdom can drive the window math with deterministic
// measurements instead of depending on missing layout.
export function measureViewport(input: MeasureViewportInput): ViewportMeasurement {
  const probeStyle = input.probeEl === null ? null : getComputedStyle(input.probeEl);
  const paddingX =
    probeStyle === null
      ? 0
      : parsePixelValue(probeStyle.paddingLeft) + parsePixelValue(probeStyle.paddingRight);
  const paddingY =
    probeStyle === null
      ? 0
      : parsePixelValue(probeStyle.paddingTop) + parsePixelValue(probeStyle.paddingBottom);
  const metrics =
    input.probeEl === null
      ? fallbackMetrics(null, input.zoomScale)
      : measureCellMetrics(input.probeEl, input.zoomScale);
  const rulerHeight = input.showGrid ? measureRulerHeight(input.rulerXEl) : 0;
  const rootElement = input.viewportEl.ownerDocument.documentElement;
  const measuredRootFontSize = parsePixelValue(getComputedStyle(rootElement).fontSize);
  const rootFontSize = measuredRootFontSize > 0 ? measuredRootFontSize : 16;

  return {
    viewportWidth: input.viewportEl.clientWidth,
    viewportHeight: input.viewportEl.clientHeight,
    charWidth: metrics.charWidth,
    lineHeight: metrics.lineHeight,
    paddingX,
    paddingY,
    rulerHeight,
    rootFontSize,
  };
}
