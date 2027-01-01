// cspell:ignore loadingdone
import type { CellMetrics } from "./geometry.ts";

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

export function measureRootFontSize(doc: Document): number {
  const measured = parsePixelValue(getComputedStyle(doc.documentElement).fontSize);
  return measured > 0 ? measured : 16;
}

export function subscribeFontMetricsChange(doc: Document, onFontsLoaded: () => void): () => void {
  const fontSet = doc.fonts as FontFaceSet | null | undefined;
  if (fontSet === null || fontSet === undefined) {
    return () => {};
  }

  let active = true;
  const notify = (): void => {
    if (active) {
      onFontsLoaded();
    }
  };

  Promise.resolve(fontSet.ready).then(notify, () => {});

  const hasAddEventListener = typeof fontSet.addEventListener === "function";
  const hasRemoveEventListener = typeof fontSet.removeEventListener === "function";
  if (hasAddEventListener) {
    fontSet.addEventListener("loadingdone", notify);
  }

  return () => {
    active = false;
    if (hasRemoveEventListener) {
      fontSet.removeEventListener("loadingdone", notify);
    }
  };
}
