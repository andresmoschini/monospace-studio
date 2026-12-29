import { describe, expect, it } from "vitest";
import { buildColumnRuler, buildRowRulerForDigits, rulerYWidthForDigits } from "./rulers.ts";

describe("ruler helpers", () => {
  it("0042-A3: column ruler labels positive, zero, and negative coordinates with -0 normalized", () => {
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

  it("0042-A3: row ruler derives width from horizontal padding and formats signed rows with fixed digits", () => {
    expect(rulerYWidthForDigits(3, 10, 16)).toBe(5 * 10 + 0.84 * 16 + 1);
    expect(rulerYWidthForDigits(3, 12.5, 16)).toBe(5 * 12.5 + 0.84 * 16 + 1);

    const lines = buildRowRulerForDigits(-5, 7, 3).split("\n");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe(" -5 -");
    expect(lines[1]).toBe("    .");
    expect(lines[5]).toBe("  0 -");
    expect(lines[6]).toBe("    .");
    expect(new Set(lines.map((line) => line.length))).toEqual(new Set([5]));

    const acrossHundred = buildRowRulerForDigits(95, 7, 3).split("\n");
    expect(acrossHundred[0]).toBe(" 95 -");
    expect(acrossHundred[5]).toBe("100 -");
    expect(new Set(acrossHundred.map((line) => line.length))).toEqual(new Set([5]));
  });
});
