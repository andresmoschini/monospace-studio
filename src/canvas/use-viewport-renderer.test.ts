import { describe, expect, it } from "vitest";
import { computeRulerWidth } from "./use-viewport-renderer.ts";
import { rulerYWidthForDigits } from "./rulers.ts";

describe("computeRulerWidth", () => {
  it("returns 0 when rulers are hidden and derives pixel width from root font size when visible", () => {
    expect(computeRulerWidth(false, 2, 10, null)).toBe(0);
    expect(computeRulerWidth(true, 3, 10, null)).toBe(rulerYWidthForDigits(3, 10, 16));

    const previous = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "14px";
    const viewport = document.createElement("main");
    document.body.append(viewport);
    try {
      expect(computeRulerWidth(true, 2, 8, viewport)).toBe(rulerYWidthForDigits(2, 8, 14));
    } finally {
      document.documentElement.style.fontSize = previous;
      viewport.remove();
    }
  });
});
