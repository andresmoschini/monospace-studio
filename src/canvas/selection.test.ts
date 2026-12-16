import { describe, expect, it } from "vitest";
import { shapeIdAtCell } from "./selection.ts";

const OWNERS: (number | null)[][] = [
  [1, 1, null, 2],
  [1, null, null, 2],
];
const WINDOW = { x: 10, y: 20, width: 4, height: 2 };

describe("shapeIdAtCell", () => {
  it("0008-A1: returns the id that owns the pressed cell, offset by the window origin", () => {
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 20, column: 10 })).toBe(1);
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 21, column: 13 })).toBe(2);
  });

  it("0008-A1: returns null for an unowned cell, a press outside the window, and no window", () => {
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 20, column: 12 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 19, column: 10 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 20, column: 9 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 99, column: 99 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, null, { row: 20, column: 10 })).toBeNull();
  });
});
