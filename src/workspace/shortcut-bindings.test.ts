import { describe, expect, it } from "vitest";
import { cycleShapeSelection } from "./shortcut-bindings.ts";

describe("cycleShapeSelection", () => {
  const shapeIds = [8, 3, 12];

  it("steps and wraps both ways in the supplied order", () => {
    expect(cycleShapeSelection(shapeIds, 8, 1)).toBe(3);
    expect(cycleShapeSelection(shapeIds, 12, 1)).toBe(8);
    expect(cycleShapeSelection(shapeIds, 12, -1)).toBe(3);
    expect(cycleShapeSelection(shapeIds, 8, -1)).toBe(12);
  });

  it("starts from the appropriate end when the selection is absent or stale", () => {
    expect(cycleShapeSelection(shapeIds, null, 1)).toBe(8);
    expect(cycleShapeSelection(shapeIds, null, -1)).toBe(12);
    expect(cycleShapeSelection(shapeIds, 99, 1)).toBe(8);
    expect(cycleShapeSelection(shapeIds, 99, -1)).toBe(12);
  });

  it("handles empty and single-shape diagrams", () => {
    expect(cycleShapeSelection([], null, 1)).toBeNull();
    expect(cycleShapeSelection([], 8, -1)).toBeNull();
    expect(cycleShapeSelection([8], 8, -1)).toBe(8);
  });
});
