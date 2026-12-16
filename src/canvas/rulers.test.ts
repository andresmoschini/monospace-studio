import { describe, expect, it } from "vitest";
import { buildColumnRuler, buildRowRuler, rowRulerDigitsFor, rulerYWidthFor } from "./rulers.ts";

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
});
