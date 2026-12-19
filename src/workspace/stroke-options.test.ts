import { describe, expect, it } from "vitest";
import { isKnownStroke, STROKE_OPTIONS, strokeSelectOptions } from "./stroke-options.ts";

describe("stroke options (spec 0028)", () => {
  it("lists the five standalone strokes with exact labels and order", () => {
    expect(STROKE_OPTIONS).toEqual([
      { value: "light", label: "Light" },
      { value: "light-round", label: "Light round" },
      { value: "heavy", label: "Heavy" },
      { value: "double", label: "Double" },
      { value: "ascii", label: "ASCII" },
    ]);
    expect(isKnownStroke("light")).toBe(true);
    expect(isKnownStroke("heavy")).toBe(true);
    expect(isKnownStroke("thick")).toBe(false);
  });

  it("returns the five enabled options when the current stroke is known or absent", () => {
    for (const current of [undefined, null, "light", "ascii"]) {
      const options = strokeSelectOptions(current);
      expect(options.map((option) => option.value)).toEqual([
        "light",
        "light-round",
        "heavy",
        "double",
        "ascii",
      ]);
      expect(options.every((option) => !option.disabled)).toBe(true);
    }
  });

  it("adds a selected disabled fallback with the exact unknown current stroke", () => {
    const options = strokeSelectOptions("thick");
    expect(options[0]).toEqual({ value: "thick", label: "thick", disabled: true });
    expect(options.slice(1).map((option) => option.value)).toEqual([
      "light",
      "light-round",
      "heavy",
      "double",
      "ascii",
    ]);
    expect(options.slice(1).every((option) => !option.disabled)).toBe(true);
  });
});
