import { describe, expect, it } from "vitest";
import {
  buildColumnRuler,
  buildRowRuler,
  buildRowRulerForRange,
  rowRulerDigitsFor,
  rowRulerDigitsForRange,
  rulerYWidthFor,
  rulerYWidthForDigits,
} from "./rulers.ts";

describe("ruler helpers", () => {
  it("0009-A7: rulers shift by the origin and keep a stable row-ruler width across digit boundaries", () => {
    expect(rowRulerDigitsFor(99)).toBe(2);
    expect(rowRulerDigitsFor(100)).toBe(3);
    expect(rulerYWidthFor(100, 10, 16)).toBe((3 + 2) * 10 + 0.84 * 16 + 1);
    expect(rulerYWidthFor(100, 12.5, 16)).toBe((3 + 2) * 12.5 + 0.84 * 16 + 1);

    const columns = buildColumnRuler(12, 10);
    expect(columns.labels).toBe("        20");
    expect(columns.ticks).toBe("...:....|.");

    const start = buildColumnRuler(0, 25);
    expect(start.labels.slice(0, 3)).toBe("0  ");
    expect(start.labels).toContain("10");
    expect(start.labels).toContain("20");
    expect(start.ticks[0]).toBe("|");
    expect(start.ticks[5]).toBe(":");
    expect(start.ticks[1]).toBe(".");

    // Crossing 99 -> 100: the width is fixed by the extent, so every line of both windows has
    // the same width (3 digits + " -" = 5 characters) and labels are absolute.
    const beforeBoundary = buildRowRuler(95, 10, 101).split("\n");
    expect(beforeBoundary).toHaveLength(10);
    expect(beforeBoundary[0]).toBe(" 95 -");
    expect(beforeBoundary[4]).toBe("    .");
    expect(beforeBoundary[5]).toBe("100 -");
    expect(new Set(beforeBoundary.map((line) => line.length))).toEqual(new Set([5]));

    const afterBoundary = buildRowRuler(100, 5, 101).split("\n");
    expect(afterBoundary[0]).toBe("100 -");
    expect(afterBoundary[1]).toBe("    .");
    expect(new Set(afterBoundary.map((line) => line.length))).toEqual(new Set([5]));

    // A 2-digit extent keeps width 2; a 3-digit extent uses width 3 regardless of the row shown.
    const smallExtent = buildRowRuler(0, 6, 99).split("\n");
    expect(new Set(smallExtent.map((line) => line.length))).toEqual(new Set([4]));
    const largerExtent = buildRowRuler(0, 6, 100).split("\n");
    expect(new Set(largerExtent.map((line) => line.length))).toEqual(new Set([5]));
  });

  it("0030-A3: column ruler labels negative columns across zero and normalizes -0", () => {
    const crossing = buildColumnRuler(-5, 12);
    expect(crossing.labels).toBe("     0      ");
    expect(crossing.ticks[0]).toBe(":");
    expect(crossing.ticks[5]).toBe("|");
    expect(crossing.ticks[10]).toBe(":");

    const negative = buildColumnRuler(-12, 15);
    expect(negative.labels).toContain("-10");
    expect(negative.labels).toContain("0");
    expect(negative.labels).not.toContain("-0");
    expect(negative.ticks[2]).toBe("|");

    const zero = buildColumnRuler(-0, 5);
    expect(zero.labels.startsWith("0")).toBe(true);
    expect(zero.labels).not.toContain("-0");
    expect(zero.ticks[0]).toBe("|");
  });

  it("0030-A3: row ruler digit count uses the signed range [contentMinY, farY - 1]", () => {
    expect(rowRulerDigitsForRange(0, 100)).toBe(2);
    expect(rowRulerDigitsForRange(0, 1000)).toBe(3);
    expect(rowRulerDigitsForRange(0, 10_000)).toBe(4);
    expect(rowRulerDigitsForRange(-10, 10)).toBe(3);
    expect(rowRulerDigitsForRange(-100, 2)).toBe(4);
    expect(rowRulerDigitsForRange(-0, 5)).toBe(2);

    expect(rulerYWidthForDigits(3, 10, 16)).toBe(5 * 10 + 0.84 * 16 + 1);
    const lines = buildRowRulerForRange(-5, 7, -10, 10).split("\n");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe(" -5 -");
    expect(lines[1]).toBe("    .");
    expect(lines[5]).toBe("  0 -");
    expect(lines[6]).toBe("    .");
    expect(new Set(lines.map((line) => line.length))).toEqual(new Set([5]));
  });
});
