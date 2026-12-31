import { describe, expect, it } from "vitest";
import { cycleShapeSelection, findShortcutBinding } from "./shortcut-bindings.ts";
import type { ShortcutStroke } from "./shortcut-bindings.ts";

function match(overrides: Partial<ShortcutStroke>): ReturnType<typeof findShortcutBinding> {
  return findShortcutBinding({
    key: "",
    code: "",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    ...overrides,
  });
}

describe("physical and character shortcut bindings", () => {
  it("0050-A8: uses the character for letters and the physical key for symbols on ISO layouts", () => {
    expect(match({ key: "F", code: "KeyG" })).toEqual({ kind: "workspace", action: "centerView" });
    expect(match({ key: "w", code: "KeyX" })).toBeUndefined();
    expect(match({ key: "[", code: "IntlBackslash" })).toBeUndefined();
    expect(match({ key: "+", code: "BracketRight" })).toEqual({ kind: "zOrder", order: "forward" });
    expect(match({ key: "b", code: "BracketRight" })).toEqual({ kind: "zOrder", order: "forward" });
    expect(match({ key: "å", code: "BracketLeft" })).toEqual({ kind: "zOrder", order: "backward" });
    expect(match({ key: "*", code: "BracketRight", shiftKey: true })).toEqual({
      kind: "zOrder",
      order: "toFront",
    });
    expect(match({ key: "Å", code: "BracketLeft", shiftKey: true })).toEqual({
      kind: "zOrder",
      order: "toBack",
    });
  });

  it("0050-A8: matches Escape with any modifier and rejects unmodified command shortcuts", () => {
    expect(match({ key: "Escape", ctrlKey: true })).toEqual({ kind: "escape" });
    expect(match({ key: "Escape", metaKey: true })).toEqual({ kind: "escape" });
    expect(match({ key: "Escape", altKey: true })).toEqual({ kind: "escape" });
    expect(match({ key: "z" })).toBeUndefined();
    expect(match({ key: "d" })).toBeUndefined();
    expect(match({ key: "j" })).toBeUndefined();
    expect(match({ key: "m", shiftKey: true })).toBeUndefined();
    expect(match({ key: "y" })).toBeUndefined();
    expect(match({ key: "y", ctrlKey: true, metaKey: true })).toBeUndefined();
  });

  it.each([
    ["Equal", "zoomIn"],
    ["NumpadAdd", "zoomIn"],
    ["Minus", "zoomOut"],
    ["NumpadSubtract", "zoomOut"],
    ["Digit0", "resetZoom"],
    ["Numpad0", "resetZoom"],
  ])("0050-A8: maps %s to %s even when the produced character differs", (code, action) => {
    expect(match({ key: "Unidentified", code })).toEqual({ kind: "workspace", action });
    expect(match({ key: "Unidentified", code, ctrlKey: true })).toBeUndefined();
  });
});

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
