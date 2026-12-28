import { describe, expect, it } from "vitest";
import type { DiagramSession, Footprint } from "../session/diagram-session.ts";
import type { CellExtent, CellOrigin, ViewportMeasurement, WindowSize } from "./geometry.ts";
import {
  canReuseLastPicture,
  computeRenderWindowGeometry,
  emptyOutcome,
  measureWindowSizeForFootprint,
  outcomeDiffers,
  outcomeReducer,
  resolveRenderOrigin,
  sameFootprint,
  sameLastRenderWindow,
  sameMeasurement,
  sameWindow,
  scrollSyncForRender,
  scrollableSizePxForMeasurement,
} from "./viewport-outcome.ts";
import type { LastRender, RenderOutcome, ScrollSync } from "./viewport-outcome.ts";

const measurement: ViewportMeasurement = {
  viewportWidth: 800,
  viewportHeight: 600,
  charWidth: 8,
  lineHeight: 16,
  paddingX: 0,
  paddingY: 0,
  rulerHeight: 20,
  rootFontSize: 16,
};

const footprint: Footprint = {
  min: { x: 0, y: 0 },
  max: { x: 9, y: 4 },
};

function outcome(overrides: Partial<RenderOutcome> = {}): RenderOutcome {
  return { ...emptyOutcome(), ...overrides };
}

describe("viewport outcome equality", () => {
  it("starts empty and accepts the next outcome verbatim", () => {
    const initial = emptyOutcome();
    expect(initial.picture).toBeNull();
    expect(initial.error).toBeNull();
    expect(initial.window).toBeNull();
    expect(initial.owners).toEqual([]);
    expect(initial.contentMin).toEqual({ x: 0, y: 0 });
    expect(initial.scrollableSizePx).toEqual({ width: 0, height: 0 });
    expect(initial.metrics).toEqual({ charWidth: 0, lineHeight: 0 });
    expect(initial.rulerWidth).toBe(0);
    const next = outcome({ error: "boom" });
    expect(outcomeReducer(initial, next)).toBe(next);
  });

  it("compares footprints, windows and measurements", () => {
    expect(sameFootprint(null, null)).toBe(true);
    expect(sameFootprint(null, footprint)).toBe(false);
    expect(sameFootprint(footprint, footprint)).toBe(true);
    expect(sameFootprint(footprint, { ...footprint, max: { x: 10, y: 4 } })).toBe(false);
    expect(sameFootprint(footprint, { ...footprint, max: { x: 9, y: 5 } })).toBe(false);
    expect(sameFootprint(footprint, { ...footprint, min: { x: 1, y: 0 } })).toBe(false);
    expect(sameFootprint(footprint, { ...footprint, min: { x: 0, y: 1 } })).toBe(false);

    const window = { x: 1, y: 2, width: 3, height: 4 };
    expect(sameWindow(null, null)).toBe(true);
    expect(sameWindow(window, null)).toBe(false);
    expect(sameWindow(window, { ...window })).toBe(true);
    expect(sameWindow(window, { ...window, x: 2 })).toBe(false);
    expect(sameWindow(window, { ...window, y: 3 })).toBe(false);
    expect(sameWindow(window, { ...window, width: 4 })).toBe(false);
    expect(sameWindow(window, { ...window, height: 5 })).toBe(false);

    expect(sameMeasurement(measurement, { ...measurement })).toBe(true);
    const variants: Partial<ViewportMeasurement>[] = [
      { viewportWidth: 1 },
      { viewportHeight: 1 },
      { charWidth: 1 },
      { lineHeight: 1 },
      { paddingX: 1 },
      { paddingY: 1 },
      { rulerHeight: 1 },
      { rootFontSize: 1 },
    ];
    for (const variant of variants) {
      expect(sameMeasurement(measurement, { ...measurement, ...variant })).toBe(false);
    }
  });

  it("detects every differing outcome field", () => {
    const base = outcome();
    expect(outcomeDiffers(base, { ...base })).toBe(false);
    const picture = {
      text: "x",
      owners: [[1]],
    };
    const variants: Partial<RenderOutcome>[] = [
      { picture },
      { error: "bad" },
      { owners: [[1]] },
      { window: { x: 0, y: 0, width: 1, height: 1 } },
      { contentMin: { x: -1, y: 0 } },
      { contentMin: { x: 0, y: -1 } },
      { extentCells: { width: 2, height: 0 } },
      { extentCells: { width: 0, height: 2 } },
      { scrollableSizePx: { width: 2, height: 0 } },
      { scrollableSizePx: { width: 0, height: 2 } },
      { metrics: { charWidth: 2, lineHeight: 0 } },
      { metrics: { charWidth: 0, lineHeight: 2 } },
      { rulerWidth: 2 },
    ];
    for (const variant of variants) {
      expect(outcomeDiffers(base, { ...base, ...variant })).toBe(true);
    }
  });
});

describe("window and scroll calculations", () => {
  it("computes geometry with and without rulers", () => {
    const hidden = computeRenderWindowGeometry({ footprint, measurement, showGrid: false });
    expect(hidden.rulerWidth).toBe(0);
    expect(hidden.contentMin).toEqual({ x: 0, y: 0 });
    expect(hidden.windowSize).toEqual({ width: 100, height: 37 });
    expect(hidden.extentCells).toEqual({ width: 100, height: 37 });
    expect(hidden.metrics).toEqual({ charWidth: 8, lineHeight: 16 });

    const shown = computeRenderWindowGeometry({ footprint, measurement, showGrid: true });
    expect(shown.rulerWidth).toBeCloseTo(46.44);
    expect(shown.windowSize).toEqual({ width: 95, height: 37 });
    expect(shown.contentMin).toEqual({ x: 0, y: 0 });
  });

  it("measures the window size for a footprint and computes scrollable pixels", () => {
    expect(measureWindowSizeForFootprint(null, measurement, false)).toEqual({
      width: 100,
      height: 37,
    });
    const scrollable = scrollableSizePxForMeasurement({
      measurement,
      rulerWidth: 0,
      footprint: { min: { x: 0, y: 0 }, max: { x: 299, y: 99 } },
    });
    expect(scrollable).toEqual({ width: 300 * 8, height: 100 * 16 });
  });

  it("resolves the render origin from scroll, target, reset and previous origin", () => {
    const extentCells: CellExtent = { width: 200, height: 100 };
    const windowSize: WindowSize = { width: 100, height: 50 };
    const contentMin: CellOrigin = { x: -10, y: 0 };

    const fromScroll = resolveRenderOrigin({
      source: "scroll",
      scrollObserved: false,
      targetOrigin: undefined,
      resetOrigin: true,
      scrollLeft: 80,
      scrollTop: 32,
      measurement,
      contentMin,
      extentCells,
      windowSize,
      previousOrigin: { x: 0, y: 0 },
    });
    expect(fromScroll).toEqual({ x: -10 + 10, y: 2 });

    const fromResizeScroll = resolveRenderOrigin({
      source: "resize",
      scrollObserved: true,
      targetOrigin: undefined,
      resetOrigin: false,
      scrollLeft: 0,
      scrollTop: 0,
      measurement,
      contentMin,
      extentCells,
      windowSize,
      previousOrigin: { x: 7, y: 7 },
    });
    expect(fromResizeScroll).toEqual({ x: -10, y: 0 });

    const fromTarget = resolveRenderOrigin({
      source: "resize",
      scrollObserved: false,
      targetOrigin: { x: 999, y: 0 },
      resetOrigin: false,
      scrollLeft: 0,
      scrollTop: 0,
      measurement,
      contentMin,
      extentCells,
      windowSize,
      previousOrigin: { x: 7, y: 7 },
    });
    expect(fromTarget).toEqual({ x: 90, y: 0 });

    const reset = resolveRenderOrigin({
      source: "session",
      scrollObserved: false,
      targetOrigin: undefined,
      resetOrigin: true,
      scrollLeft: 0,
      scrollTop: 0,
      measurement,
      contentMin,
      extentCells,
      windowSize,
      previousOrigin: { x: 7, y: 7 },
    });
    expect(reset).toEqual({ x: 0, y: 0 });

    const clamped = resolveRenderOrigin({
      source: "session",
      scrollObserved: false,
      targetOrigin: undefined,
      resetOrigin: false,
      scrollLeft: 0,
      scrollTop: 0,
      measurement,
      contentMin: { x: 0, y: 0 },
      extentCells,
      windowSize,
      previousOrigin: { x: 999, y: -5 },
    });
    expect(clamped).toEqual({ x: 100, y: 0 });
  });

  it("reuses the last picture only for identical non-session renders without an error", () => {
    const session = {} as DiagramSession;
    const window = { x: 0, y: 0, width: 10, height: 10 };
    const extentCells = { width: 20, height: 20 };
    const lastRender: LastRender = { session, window, extentCells, footprint };
    expect(
      sameLastRenderWindow(lastRender, session, { ...window }, extentCells, { ...footprint }),
    ).toBe(true);
    expect(sameLastRenderWindow(null, session, window, extentCells, footprint)).toBe(false);
    expect(
      sameLastRenderWindow(lastRender, {} as DiagramSession, window, extentCells, footprint),
    ).toBe(false);
    expect(
      sameLastRenderWindow(lastRender, session, window, { width: 21, height: 20 }, footprint),
    ).toBe(false);

    const base = {
      source: "scroll" as const,
      previousError: null,
      lastRender,
      session,
      window,
      extentCells,
      footprint,
    };
    expect(canReuseLastPicture(base)).toBe(true);
    expect(canReuseLastPicture({ ...base, source: "session" })).toBe(false);
    expect(canReuseLastPicture({ ...base, previousError: "err" })).toBe(false);
    expect(canReuseLastPicture({ ...base, lastRender: null })).toBe(false);
    expect(canReuseLastPicture({ ...base, window: { ...window, x: 1 } })).toBe(false);
    expect(canReuseLastPicture({ ...base, footprint: null })).toBe(false);
  });

  it("computes scroll sync for session and resize renders", () => {
    const sync: ScrollSync = { left: 80, top: 32 };
    const base = {
      source: "session" as const,
      resetOrigin: false,
      origin: { x: 10, y: 2 },
      contentMin: { x: 0, y: 0 },
      metrics: { charWidth: 8, lineHeight: 16 },
      previousOrigin: { x: 10, y: 2 },
      previousContentMin: { x: 0, y: 0 },
    };
    expect(scrollSyncForRender(base)).toBeNull();
    expect(scrollSyncForRender({ ...base, source: "scroll" })).toBeNull();
    expect(scrollSyncForRender({ ...base, resetOrigin: true })).toEqual(sync);
    expect(scrollSyncForRender({ ...base, source: "resize" })).toEqual(sync);
    expect(scrollSyncForRender({ ...base, origin: { x: 11, y: 2 } })).toEqual({
      left: 88,
      top: 32,
    });
    expect(scrollSyncForRender({ ...base, previousContentMin: { x: 1, y: 0 } })).toEqual({
      left: 80,
      top: 32,
    });
  });
});
