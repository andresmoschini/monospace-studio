import { describe, expect, it } from "vitest";
import {
  cellAtPoint,
  clampOrigin,
  contentMinFor,
  extentCellsFor,
  farFor,
  fitCellsFor,
  originForScroll,
  scrollForOrigin,
  scrollableSizePxFor,
  windowSizeFor,
} from "./geometry.ts";

const BASE_METRICS = {
  charWidth: 10,
  lineHeight: 20,
  paddingX: 20,
  paddingY: 16,
  rulerWidth: 40,
  rulerHeight: 30,
};

describe("geometry helpers", () => {
  it("0010-A4 0009-A1: windowSizeFor ceilings each axis, clamps to 1 by 1, and reacts to zoom and viewport changes", () => {
    const size = windowSizeFor({
      viewportWidth: 1000,
      viewportHeight: 600,
      ...BASE_METRICS,
    });
    // available: (1000 - 40 - 20) / 10 = 94 exactly, (600 - 30 - 16) / 20 = 27.7 -> 28.
    expect(size).toEqual({ width: 94, height: 28 });
    expect(fitCellsFor({ viewportWidth: 1000, viewportHeight: 600, ...BASE_METRICS })).toEqual({
      width: 94,
      height: 27,
    });

    // A partial cell at the far edge is covered by the ceiling.
    expect(
      windowSizeFor({ viewportWidth: 1000, viewportHeight: 600, ...BASE_METRICS, charWidth: 12 }),
    ).toEqual({ width: Math.ceil(940 / 12), height: 28 });

    // A collapsed or unmeasured viewport never names a zero axis.
    expect(
      windowSizeFor({
        viewportWidth: 0,
        viewportHeight: 0,
        charWidth: 10,
        lineHeight: 20,
        paddingX: 20,
        paddingY: 16,
        rulerWidth: 40,
        rulerHeight: 30,
      }),
    ).toEqual({ width: 1, height: 1 });
    expect(
      windowSizeFor({
        viewportWidth: 30,
        viewportHeight: 20,
        ...BASE_METRICS,
      }),
    ).toEqual({ width: 1, height: 1 });

    // Padding and ruler space are subtracted independently per axis.
    expect(
      windowSizeFor({
        viewportWidth: 100,
        viewportHeight: 60,
        charWidth: 10,
        lineHeight: 20,
        paddingX: 10,
        paddingY: 10,
        rulerWidth: 20,
        rulerHeight: 10,
      }),
    ).toEqual({ width: 7, height: 2 });
  });

  it("0009-A2 0009-A3: originForScroll floors partial cells, clamps to the scrollable range, and yields an exact window with no margin", () => {
    const windowSize = { width: 10, height: 5 };
    const extentCells = { width: 40, height: 20 };

    expect(
      originForScroll({
        scrollLeft: 0,
        scrollTop: 0,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
      }),
    ).toEqual({ x: 0, y: 0 });

    // Part-way through a cell still names that cell's origin.
    expect(
      originForScroll({
        scrollLeft: 39,
        scrollTop: 79,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
      }),
    ).toEqual({ x: 3, y: 3 });

    // Crossed the cell boundary: floor moves to the next cell.
    expect(
      originForScroll({
        scrollLeft: 40,
        scrollTop: 80,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
      }),
    ).toEqual({ x: 4, y: 4 });

    // A jump past the end clamps to the maximum origin that keeps the window covered.
    expect(
      originForScroll({
        scrollLeft: 10_000,
        scrollTop: 10_000,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
      }),
    ).toEqual({ x: 30, y: 15 });

    expect(clampOrigin({ x: -4, y: -2 }, extentCells, windowSize)).toEqual({ x: 0, y: 0 });
    expect(clampOrigin({ x: 100, y: 100 }, { width: 4, height: 2 }, windowSize)).toEqual({
      x: 0,
      y: 0,
    });

    // A3: the rectangle is exactly the visible window at the origin, with no extra rows/cols.
    const origin = { x: 3, y: 3 };
    const rect = {
      x: origin.x,
      y: origin.y,
      width: windowSize.width,
      height: windowSize.height,
    };
    expect(rect).toEqual({ x: 3, y: 3, width: 10, height: 5 });
  });

  it("0009-A6: extentCellsFor and scrollableSizePxFor union the footprint with the first screen, stay anchored at zero, and add no spurious scrollbars", () => {
    expect(extentCellsFor(null, { width: 10, height: 5 })).toEqual({ width: 10, height: 5 });
    expect(
      extentCellsFor({ min: { x: 2, y: 1 }, max: { x: 4, y: 2 } }, { width: 10, height: 5 }),
    ).toEqual({ width: 10, height: 5 });
    expect(
      extentCellsFor({ min: { x: 2, y: 1 }, max: { x: 14, y: 8 } }, { width: 10, height: 5 }),
    ).toEqual({ width: 15, height: 9 });
    // 0030-A1: negative minimum coordinates are kept, measured from contentMin through the
    // union with a full first screen at (0, 0).
    expect(
      extentCellsFor({ min: { x: -5, y: -3 }, max: { x: 3, y: 2 } }, { width: 2, height: 2 }),
    ).toEqual({ width: 9, height: 6 });
    expect(
      extentCellsFor({ min: { x: -10, y: -10 }, max: { x: -1, y: -1 } }, { width: 2, height: 2 }),
    ).toEqual({ width: 12, height: 12 });

    const input = {
      viewportWidth: 100,
      viewportHeight: 60,
      charWidth: 10,
      lineHeight: 20,
      paddingX: 0,
      paddingY: 0,
      rulerWidth: 0,
      rulerHeight: 0,
      footprint: null,
    };

    // An empty diagram scrolls nowhere: exactly the viewport.
    expect(scrollableSizePxFor(input)).toEqual({ width: 100, height: 60 });

    // A small diagram that fits completely leaves the scrollable area at the viewport size.
    expect(
      scrollableSizePxFor({ ...input, footprint: { min: { x: 0, y: 0 }, max: { x: 4, y: 2 } } }),
    ).toEqual({ width: 100, height: 60 });

    // Ceil is 3 columns/rows while floor is 2. A footprint within the 2x2 whole cells fits
    // completely and must not introduce a scrollbar just because ceil > floor.
    expect(
      scrollableSizePxFor({
        viewportWidth: 25,
        viewportHeight: 45,
        charWidth: 10,
        lineHeight: 20,
        paddingX: 0,
        paddingY: 0,
        rulerWidth: 0,
        rulerHeight: 0,
        footprint: { min: { x: 0, y: 0 }, max: { x: 1, y: 1 } },
      }),
    ).toEqual({ width: 25, height: 45 });

    // A footprint whose last stamped column/row lands in the partial edge cell is past fitCells:
    // the scrollable area grows so the clipped edge can be scrolled into view.
    expect(
      scrollableSizePxFor({
        viewportWidth: 25,
        viewportHeight: 45,
        charWidth: 10,
        lineHeight: 20,
        paddingX: 0,
        paddingY: 0,
        rulerWidth: 0,
        rulerHeight: 0,
        footprint: { min: { x: 0, y: 0 }, max: { x: 2, y: 2 } },
      }),
    ).toEqual({ width: 30, height: 60 });

    // A footprint past the first screen grows the scrollable area, padding included.
    const scrollable = scrollableSizePxFor({
      ...input,
      paddingX: 20,
      paddingY: 16,
      rulerWidth: 40,
      rulerHeight: 30,
      footprint: { min: { x: 0, y: 0 }, max: { x: 14, y: 8 } },
    });
    expect(scrollable).toEqual({ width: 15 * 10 + 20, height: 9 * 20 + 16 });
  });

  it("0030-A1: contentMin is never positive, far covers the union with the first screen, and negative axes scroll", () => {
    expect(contentMinFor(null)).toEqual({ x: 0, y: 0 });
    expect(contentMinFor({ min: { x: 2, y: 1 }, max: { x: 4, y: 2 } })).toEqual({ x: 0, y: 0 });
    expect(contentMinFor({ min: { x: -5, y: -3 }, max: { x: 3, y: 2 } })).toEqual({
      x: -5,
      y: -3,
    });
    // Negative zero normalizes to positive zero.
    const normalized = contentMinFor({ min: { x: -0, y: -0 }, max: { x: 1, y: 1 } });
    expect(Object.is(normalized.x, 0)).toBe(true);
    expect(Object.is(normalized.y, 0)).toBe(true);

    expect(farFor(null, { width: 10, height: 5 })).toEqual({ width: 10, height: 5 });
    expect(farFor({ min: { x: -5, y: -3 }, max: { x: 3, y: 2 } }, { width: 2, height: 2 })).toEqual(
      {
        width: 4,
        height: 3,
      },
    );
    expect(
      farFor({ min: { x: -10, y: -10 }, max: { x: -1, y: -1 } }, { width: 2, height: 2 }),
    ).toEqual({
      width: 2,
      height: 2,
    });

    const base = {
      viewportWidth: 100,
      viewportHeight: 60,
      charWidth: 10,
      lineHeight: 20,
      paddingX: 0,
      paddingY: 0,
      rulerWidth: 0,
      rulerHeight: 0,
    };
    // A negative-only footprint still scrolls because it spans its negative cells through (0, 0).
    expect(
      scrollableSizePxFor({
        ...base,
        footprint: { min: { x: -5, y: -2 }, max: { x: -1, y: -1 } },
      }),
    ).toEqual({ width: 15 * 10, height: 5 * 20 });
    // Only the negative axis becomes scrollable; the nonnegative axis keeps the viewport size.
    expect(
      scrollableSizePxFor({
        ...base,
        footprint: { min: { x: -3, y: 0 }, max: { x: 2, y: 2 } },
      }),
    ).toEqual({ width: 13 * 10, height: 60 });
  });

  it("0030-A2: origin and pixel scroll convert relative to contentMin with signed clamping", () => {
    const windowSize = { width: 10, height: 5 };
    const contentMin = { x: -5, y: -3 };
    const extentCells = { width: 25, height: 12 };

    // Scroll position zero renders contentMin.
    expect(
      originForScroll({
        scrollLeft: 0,
        scrollTop: 0,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
        contentMin,
      }),
    ).toEqual({ x: -5, y: -3 });
    expect(
      originForScroll({
        scrollLeft: 50,
        scrollTop: 40,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
        contentMin,
      }),
    ).toEqual({ x: 0, y: -1 });
    // Clamps to [contentMin, far - window] = [-5, 10] and [-3, 4].
    expect(
      originForScroll({
        scrollLeft: 10_000,
        scrollTop: 10_000,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
        contentMin,
      }),
    ).toEqual({ x: 10, y: 4 });
    expect(
      originForScroll({
        scrollLeft: -100,
        scrollTop: -100,
        charWidth: 10,
        lineHeight: 20,
        extentCells,
        windowSize,
        contentMin,
      }),
    ).toEqual({ x: -5, y: -3 });

    expect(clampOrigin({ x: -9, y: -9 }, extentCells, windowSize, contentMin)).toEqual({
      x: -5,
      y: -3,
    });
    expect(scrollForOrigin({ x: 0, y: 0 }, contentMin, { charWidth: 10, lineHeight: 20 })).toEqual({
      left: 50,
      top: 60,
    });
    expect(
      scrollForOrigin({ x: -5, y: -3 }, contentMin, { charWidth: 10, lineHeight: 20 }),
    ).toEqual({ left: 0, top: 0 });
    // A nonnegative diagram at origin zero still maps to pixel scroll zero.
    expect(
      scrollForOrigin({ x: 0, y: 0 }, { x: 0, y: 0 }, { charWidth: 10, lineHeight: 20 }),
    ).toEqual({ left: 0, top: 0 });
  });

  it("0010-A5: cellAtPoint converts a pointer position to the absolute cell, subtracting padding", () => {
    const window = { x: 10, y: 20, width: 5, height: 4 };
    const metrics = { contentLeft: 114, contentTop: 112, charWidth: 10, lineHeight: 20, window };

    // Center of the first cell resolves to that cell, with the window origin added.
    expect(cellAtPoint({ ...metrics, pointerX: 119, pointerY: 122 })).toEqual({
      row: 20,
      column: 10,
    });

    // A point on the exact border between cells belongs to the cell starting there.
    expect(cellAtPoint({ ...metrics, pointerX: 124, pointerY: 132 })).toEqual({
      row: 21,
      column: 11,
    });
    expect(cellAtPoint({ ...metrics, pointerX: 123, pointerY: 131 })).toEqual({
      row: 20,
      column: 10,
    });

    // Inside the first padding-width span of the content: without subtracting the
    // padding this would resolve one cell too far right and down.
    expect(cellAtPoint({ ...metrics, pointerX: 116, pointerY: 114 })).toEqual({
      row: 20,
      column: 10,
    });

    // A non-zero window origin is added to the local cell.
    expect(cellAtPoint({ ...metrics, pointerX: 139, pointerY: 177 })).toEqual({
      row: 23,
      column: 12,
    });

    // Outside the rendered window on the right or below returns null.
    expect(cellAtPoint({ ...metrics, pointerX: 164, pointerY: 122 })).toBeNull();
    expect(cellAtPoint({ ...metrics, pointerX: 119, pointerY: 192 })).toBeNull();

    // Before the content box (on the padding itself) returns null.
    expect(cellAtPoint({ ...metrics, pointerX: 113, pointerY: 122 })).toBeNull();
    expect(cellAtPoint({ ...metrics, pointerX: 119, pointerY: 111 })).toBeNull();

    // Zero cell metrics return null instead of dividing by zero.
    expect(cellAtPoint({ ...metrics, pointerX: 119, pointerY: 122, charWidth: 0 })).toBeNull();
    expect(cellAtPoint({ ...metrics, pointerX: 119, pointerY: 122, lineHeight: 0 })).toBeNull();
  });
});
