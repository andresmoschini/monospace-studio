import { describe, expect, it, vi } from "vitest";
import { measureCellMetrics, measureViewport } from "./measure.ts";

describe("viewport measurement", () => {
  it("0009-A6: measureViewport ceils fractional ruler heights and falls back to offsetHeight", () => {
    const viewportEl = document.createElement("main");
    const rulerXEl = document.createElement("div");
    Object.defineProperty(rulerXEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: 34.4 }),
    });

    const fractional = measureViewport({
      viewportEl,
      probeEl: null,
      rulerXEl,
      showGrid: true,
      zoomScale: 1,
    });
    expect(fractional.rulerHeight).toBe(35);

    Object.defineProperty(rulerXEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: 0 }),
    });
    Object.defineProperty(rulerXEl, "offsetHeight", { configurable: true, value: 34 });
    const fallback = measureViewport({
      viewportEl,
      probeEl: null,
      rulerXEl,
      showGrid: true,
      zoomScale: 1,
    });
    expect(fallback.rulerHeight).toBe(34);

    const hidden = measureViewport({
      viewportEl,
      probeEl: null,
      rulerXEl,
      showGrid: false,
      zoomScale: 1,
    });
    expect(hidden.rulerHeight).toBe(0);
  });

  it("0009-A1: measureCellMetrics measures glyph width and line stride from the probe text Range", () => {
    const probe = document.createElement("div");
    probe.textContent = "0123456789ab\nsecond line";
    const createRangeSpy = vi.spyOn(document, "createRange").mockImplementation(() => {
      let start = 0;
      return {
        setStart: (_node: Node, offset: number) => {
          start = offset;
        },
        setEnd: () => {},
        getBoundingClientRect: () =>
          (start === 0 ? { width: 60, top: 10 } : { width: 6, top: 32 }) as DOMRect,
      } as unknown as Range;
    });
    try {
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 6, lineHeight: 22 });
    } finally {
      createRangeSpy.mockRestore();
    }
  });

  it("0009-A1: measureCellMetrics falls back through computed line height, font ratio, and zoom", () => {
    const probe = document.createElement("div");
    probe.textContent = "single line";
    probe.style.fontSize = "20px";
    probe.style.lineHeight = "30px";
    document.body.append(probe);
    try {
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 12, lineHeight: 30 });

      probe.style.lineHeight = "normal";
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 12, lineHeight: 23 });
    } finally {
      probe.remove();
    }

    const computedSpy = vi.spyOn(window, "getComputedStyle").mockReturnValue({
      fontSize: "",
      lineHeight: "normal",
    } as CSSStyleDeclaration);
    try {
      const fallback = measureCellMetrics(document.createElement("div"), 2);
      expect(fallback.charWidth).toBeCloseTo(15.6);
      expect(fallback.lineHeight).toBeCloseTo(29.9);
    } finally {
      computedSpy.mockRestore();
    }
  });

  it("0009-A1: measureViewport reads layout padding, root font size, client size, and probe metrics", () => {
    const viewportEl = document.createElement("main");
    const probeEl = document.createElement("div");
    const rulerXEl = document.createElement("div");
    probeEl.textContent = "single";
    probeEl.style.fontSize = "10px";
    probeEl.style.lineHeight = "12px";
    probeEl.style.padding = "2px 6px 8px 4px";
    document.body.append(viewportEl, probeEl, rulerXEl);
    const previousRootFontSize = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "14px";
    Object.defineProperty(viewportEl, "clientWidth", { configurable: true, value: 320 });
    Object.defineProperty(viewportEl, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(rulerXEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: 28.2 }),
    });
    try {
      expect(
        measureViewport({ viewportEl, probeEl, rulerXEl, showGrid: true, zoomScale: 1 }),
      ).toEqual({
        viewportWidth: 320,
        viewportHeight: 200,
        charWidth: 6,
        lineHeight: 12,
        paddingX: 10,
        paddingY: 10,
        rulerHeight: 29,
        rootFontSize: 14,
      });

      const withoutProbe = measureViewport({
        viewportEl,
        probeEl: null,
        rulerXEl,
        showGrid: false,
        zoomScale: 1.5,
      });
      expect(withoutProbe.charWidth).toBeCloseTo(11.7);
      expect(withoutProbe.lineHeight).toBeCloseTo(22.425);
      expect(withoutProbe.paddingX).toBe(0);
      expect(withoutProbe.paddingY).toBe(0);
      expect(withoutProbe.rulerHeight).toBe(0);
      expect(withoutProbe.rootFontSize).toBe(14);
    } finally {
      document.documentElement.style.fontSize = previousRootFontSize;
      viewportEl.remove();
      probeEl.remove();
      rulerXEl.remove();
    }
  });
});
