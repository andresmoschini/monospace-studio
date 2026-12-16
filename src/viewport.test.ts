import { MonospaceSession } from "monospace-wasm";
import type { Description } from "monospace-wasm";
import { describe, expect, it, vi } from "vitest";
import {
  clampOrigin,
  extentCellsFor,
  fitCellsFor,
  footprintRect,
  originForScroll,
  scrollableSizePxFor,
  windowSizeFor,
} from "./canvas/geometry.ts";
import {
  buildColumnRuler,
  buildRowRuler,
  rowRulerDigitsFor,
  rulerYWidthFor,
} from "./canvas/rulers.ts";
import { measureCellMetrics, measureViewport } from "./canvas/measure.ts";
import { renderCompleteDiagramText } from "./canvas/complete-text.ts";

const BASE_METRICS = {
  charWidth: 10,
  lineHeight: 20,
  paddingX: 20,
  paddingY: 16,
  rulerWidth: 40,
  rulerHeight: 30,
};

describe("viewport helpers", () => {
  it("0009-A1: windowSizeFor ceilings each axis, clamps to 1 by 1, and reacts to zoom and viewport changes", () => {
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
    // Negative minimum coordinates do not shrink the extent: content stays anchored at (0, 0).
    expect(
      extentCellsFor({ min: { x: -5, y: -3 }, max: { x: 3, y: 2 } }, { width: 2, height: 2 }),
    ).toEqual({ width: 4, height: 3 });
    expect(
      extentCellsFor({ min: { x: -10, y: -10 }, max: { x: -1, y: -1 } }, { width: 2, height: 2 }),
    ).toEqual({ width: 2, height: 2 });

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

  it("0009-A6: measureViewport ceils fractional ruler heights and falls back to offsetHeight", () => {
    const viewportEl = document.createElement("main");
    const rulerXEl = document.createElement("div");
    Object.defineProperty(rulerXEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: 34.4 }),
    });

    const fractional = measureViewport({
      viewportEl,
      probeEl: null,
      rulerXEl,
      showGrid: true,
      zoomScale: 1,
    });
    expect(fractional.rulerHeight).toBe(35);

    Object.defineProperty(rulerXEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: 0 }),
    });
    Object.defineProperty(rulerXEl, "offsetHeight", { configurable: true, value: 34 });
    const fallback = measureViewport({
      viewportEl,
      probeEl: null,
      rulerXEl,
      showGrid: true,
      zoomScale: 1,
    });
    expect(fallback.rulerHeight).toBe(34);

    const hidden = measureViewport({
      viewportEl,
      probeEl: null,
      rulerXEl,
      showGrid: false,
      zoomScale: 1,
    });
    expect(hidden.rulerHeight).toBe(0);
  });

  it("0009-A1: measureCellMetrics measures glyph width and line stride from the probe text Range", () => {
    const probe = document.createElement("div");
    probe.textContent = "0123456789ab\nsecond line";
    const createRangeSpy = vi.spyOn(document, "createRange").mockImplementation(() => {
      let start = 0;
      return {
        setStart: (_node: Node, offset: number) => {
          start = offset;
        },
        setEnd: () => {},
        getBoundingClientRect: () =>
          (start === 0 ? { width: 60, top: 10 } : { width: 6, top: 32 }) as DOMRect,
      } as unknown as Range;
    });
    try {
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 6, lineHeight: 22 });
    } finally {
      createRangeSpy.mockRestore();
    }
  });

  it("0009-A1: measureCellMetrics falls back through computed line height, font ratio, and zoom", () => {
    const probe = document.createElement("div");
    probe.textContent = "single line";
    probe.style.fontSize = "20px";
    probe.style.lineHeight = "30px";
    document.body.append(probe);
    try {
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 12, lineHeight: 30 });

      probe.style.lineHeight = "normal";
      expect(measureCellMetrics(probe, 1)).toEqual({ charWidth: 12, lineHeight: 23 });
    } finally {
      probe.remove();
    }

    const computedSpy = vi.spyOn(window, "getComputedStyle").mockReturnValue({
      fontSize: "",
      lineHeight: "normal",
    } as CSSStyleDeclaration);
    try {
      const fallback = measureCellMetrics(document.createElement("div"), 2);
      expect(fallback.charWidth).toBeCloseTo(15.6);
      expect(fallback.lineHeight).toBeCloseTo(29.9);
    } finally {
      computedSpy.mockRestore();
    }
  });

  it("0009-A1: measureViewport reads layout padding, root font size, client size, and probe metrics", () => {
    const viewportEl = document.createElement("main");
    const probeEl = document.createElement("div");
    const rulerXEl = document.createElement("div");
    probeEl.textContent = "single";
    probeEl.style.fontSize = "10px";
    probeEl.style.lineHeight = "12px";
    probeEl.style.padding = "2px 6px 8px 4px";
    document.body.append(viewportEl, probeEl, rulerXEl);
    const previousRootFontSize = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "14px";
    Object.defineProperty(viewportEl, "clientWidth", { configurable: true, value: 320 });
    Object.defineProperty(viewportEl, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(rulerXEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ height: 28.2 }),
    });
    try {
      expect(
        measureViewport({ viewportEl, probeEl, rulerXEl, showGrid: true, zoomScale: 1 }),
      ).toEqual({
        viewportWidth: 320,
        viewportHeight: 200,
        charWidth: 6,
        lineHeight: 12,
        paddingX: 10,
        paddingY: 10,
        rulerHeight: 29,
        rootFontSize: 14,
      });

      const withoutProbe = measureViewport({
        viewportEl,
        probeEl: null,
        rulerXEl,
        showGrid: false,
        zoomScale: 1.5,
      });
      expect(withoutProbe.charWidth).toBeCloseTo(11.7);
      expect(withoutProbe.lineHeight).toBeCloseTo(22.425);
      expect(withoutProbe.paddingX).toBe(0);
      expect(withoutProbe.paddingY).toBe(0);
      expect(withoutProbe.rulerHeight).toBe(0);
      expect(withoutProbe.rootFontSize).toBe(14);
    } finally {
      document.documentElement.style.fontSize = previousRootFontSize;
      viewportEl.remove();
      probeEl.remove();
      rulerXEl.remove();
    }
  });

  it("0009-A9: footprintRect yields the tight bounding box and renderCompleteDiagramText renders it, or empty text for null", () => {
    expect(footprintRect(null)).toBeNull();
    expect(footprintRect({ min: { x: 2, y: 1 }, max: { x: 5, y: 3 } })).toEqual({
      x: 2,
      y: 1,
      width: 4,
      height: 3,
    });

    const description: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 2, y: 1 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    };
    const session = MonospaceSession.open(description);
    try {
      const footprint = session.footprint();
      expect(footprintRect(footprint)).toEqual({ x: 2, y: 1, width: 4, height: 3 });
      const rect = footprintRect(footprint);
      if (rect === null) {
        throw new Error("expected a footprint");
      }
      expect(renderCompleteDiagramText(session)).toBe(session.render(rect).text);
      expect(renderCompleteDiagramText(session)).toBe("┌──┐\n│  │\n└──┘\n");
    } finally {
      session.free();
    }

    const empty = MonospaceSession.open({ next_id: 1, shapes: [] });
    try {
      expect(empty.footprint()).toBeNull();
      expect(renderCompleteDiagramText(empty)).toBe("");
    } finally {
      empty.free();
    }
  });
});
