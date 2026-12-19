import { describe, expect, it } from "vitest";
import type { Footprint } from "../session/diagram-session.ts";
import { autoScrollOriginFor, minimalAxisOrigin, visibleFootprintCells } from "./auto-scroll.ts";

const WINDOW = { width: 10, height: 5 };

function footprint(minX: number, minY: number, maxX: number, maxY: number): Footprint {
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

describe("auto-scroll helper (spec 0031)", () => {
  it("0031-A1: triggers only with 0 visible columns or 0 or 1 visible rows", () => {
    // Box rows 3..7 with window rows 0..4: 2 visible rows, so no scroll.
    const twoRows = footprint(4, 3, 8, 7);
    expect(visibleFootprintCells(twoRows, WINDOW, { x: 0, y: 0 })).toEqual({
      columns: 5,
      rows: 2,
    });
    expect(
      autoScrollOriginFor({ footprint: twoRows, window: WINDOW, origin: { x: 0, y: 0 } }),
    ).toEqual({ x: 0, y: 0 });

    // Box rows 4..6: only row 4 visible (1 row), so scroll.
    const oneRow = footprint(4, 4, 8, 6);
    expect(visibleFootprintCells(oneRow, WINDOW, { x: 0, y: 0 })).toEqual({
      columns: 5,
      rows: 1,
    });
    expect(
      autoScrollOriginFor({ footprint: oneRow, window: WINDOW, origin: { x: 0, y: 0 } }),
    ).toEqual({ x: 0, y: 2 });

    // 0 visible rows and 0 visible columns triggers.
    const farAway = footprint(20, 8, 25, 10);
    expect(
      autoScrollOriginFor({ footprint: farAway, window: WINDOW, origin: { x: 0, y: 0 } }),
    ).toEqual({ x: 16, y: 6 });

    // Null footprint and an already-covered footprint do nothing.
    expect(
      autoScrollOriginFor({ footprint: null, window: WINDOW, origin: { x: 3, y: 4 } }),
    ).toEqual({ x: 3, y: 4 });
    expect(
      autoScrollOriginFor({
        footprint: footprint(2, 1, 5, 3),
        window: WINDOW,
        origin: { x: 0, y: 0 },
      }),
    ).toEqual({ x: 0, y: 0 });
  });

  it("0031-A2: fitting blocks align their nearest edge and move only the clipped side", () => {
    // Wholly before the window: align its end with the window start (not its start at origin).
    expect(minimalAxisOrigin(-8, -2, 0, 10)).toBe(-8);
    // Wholly after the window: align its end with the window end.
    expect(minimalAxisOrigin(20, 25, 0, 10)).toBe(16);
    // Clipped at the start.
    expect(minimalAxisOrigin(-3, 4, 0, 10)).toBe(-3);
    // Clipped at the end.
    expect(minimalAxisOrigin(4, 12, 0, 10)).toBe(3);
    // Fully visible.
    expect(minimalAxisOrigin(2, 5, 0, 10)).toBe(0);

    // Mixed-sign footprint with negative content: whole block revealed and clamped.
    const mixed = footprint(-8, 1, -2, 3);
    expect(
      autoScrollOriginFor({ footprint: mixed, window: WINDOW, origin: { x: 0, y: 0 } }),
    ).toEqual({ x: -8, y: 0 });
  });

  it("0031-A2: oversized blocks span, align their start, or align their end", () => {
    // Larger than the window and spanning it: unchanged.
    expect(minimalAxisOrigin(-5, 15, 0, 10)).toBe(0);
    // Larger than the window and starting after the origin: align its start.
    expect(minimalAxisOrigin(4, 20, 0, 10)).toBe(4);
    // Larger than the window and ending before the window's end: align its end.
    expect(minimalAxisOrigin(-15, 2, 0, 10)).toBe(-7);
    // Larger than the window, clipped at the end only.
    expect(minimalAxisOrigin(2, 30, 0, 10)).toBe(2);
    // Block larger than the window spanning a scrolled window: unchanged.
    expect(minimalAxisOrigin(-10, 20, 5, 10)).toBe(5);

    // Oversized result clamps to the content bounds of a mixed-sign footprint.
    const oversizedNegative = footprint(-30, -10, 5, 10);
    expect(
      autoScrollOriginFor({
        footprint: oversizedNegative,
        window: WINDOW,
        origin: { x: -20, y: -5 },
      }),
    ).toEqual({ x: -20, y: -5 });
  });

  it("0031-A1 0031-A2: triggers on the accepted block and clamps to the full result footprint", () => {
    // A visible existing diagram plus an Add candidate below the viewport: the candidate block
    // triggers even though the full result footprint spans the visible rows.
    const candidate = footprint(4, 30, 8, 32);
    const result = footprint(0, 0, 8, 32);
    expect(
      autoScrollOriginFor({
        footprint: candidate,
        clampFootprint: result,
        window: WINDOW,
        origin: { x: 0, y: 0 },
      }),
    ).toEqual({ x: 0, y: 28 });

    // A visible candidate block inside a larger off-screen result does not scroll.
    expect(
      autoScrollOriginFor({
        footprint: footprint(2, 2, 4, 4),
        clampFootprint: footprint(-50, -50, 50, 50),
        window: WINDOW,
        origin: { x: 0, y: 0 },
      }),
    ).toEqual({ x: 0, y: 0 });
  });

  it("0031-A4: negative and mixed-sign footprints clamp to spec 0030 bounds", () => {
    // Negative-only footprint: target cannot leave [contentMin, far - window].
    const negativeOnly = footprint(-20, -8, -12, -6);
    expect(
      autoScrollOriginFor({
        footprint: negativeOnly,
        window: WINDOW,
        origin: { x: 0, y: 0 },
      }),
    ).toEqual({ x: -20, y: -8 });
    // already near contentMin leaves no move when the block spans the window
    expect(
      autoScrollOriginFor({
        footprint: footprint(-4, 0, 12, 2),
        window: WINDOW,
        origin: { x: -4, y: 0 },
      }),
    ).toEqual({ x: -4, y: 0 });
  });
});
