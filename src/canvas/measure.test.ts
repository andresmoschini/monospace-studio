import { describe, expect, it, vi } from "vitest";
import { measureCellMetrics, measureRootFontSize } from "./measure.ts";

describe("cell metrics measurement", () => {
  it("0042-A3: measureCellMetrics measures glyph width and line stride from the probe text Range", () => {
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

  it("0042-A3: measureCellMetrics falls back through computed line height, font ratio, and zoom", () => {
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

  it("0042-A3: measureRootFontSize reads document root font size and falls back to 16px", () => {
    const previous = document.documentElement.style.fontSize;
    try {
      document.documentElement.style.fontSize = "14px";
      expect(measureRootFontSize(document)).toBe(14);

      const spy = vi.spyOn(window, "getComputedStyle").mockReturnValue({
        fontSize: "",
      } as CSSStyleDeclaration);
      try {
        expect(measureRootFontSize(document)).toBe(16);
      } finally {
        spy.mockRestore();
      }
    } finally {
      document.documentElement.style.fontSize = previous;
    }
  });
});
