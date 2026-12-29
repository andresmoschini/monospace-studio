import { describe, expect, it } from "vitest";
import { footprintRect } from "./geometry.ts";

describe("geometry helpers", () => {
  it("0010-A4 0042-A10: keeps footprintRect as a pure WindowRect helper after retiring native-scroll geometry", () => {
    expect(footprintRect(null)).toBeNull();
    expect(footprintRect({ min: { x: 0, y: 0 }, max: { x: 0, y: 0 } })).toEqual({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
    expect(footprintRect({ min: { x: -5, y: -3 }, max: { x: 4, y: 2 } })).toEqual({
      x: -5,
      y: -3,
      width: 10,
      height: 6,
    });
  });
});
