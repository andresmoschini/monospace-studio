import type { CellMetrics } from "./geometry.ts";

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
