import { describe, expect, it } from "vitest";
import type { DiagramSession, Footprint } from "../session/diagram-session.ts";
import {
  canReuseLastPicture,
  emptyOutcome,
  outcomeDiffers,
  outcomeReducer,
  sameFootprint,
  sameLastRenderWindow,
  sameWindow,
} from "./viewport-outcome.ts";
import type { LastRender, RenderOutcome } from "./viewport-outcome.ts";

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
    expect(initial.metrics).toEqual({ charWidth: 0, lineHeight: 0 });
    expect(initial.rulerWidth).toBe(0);
    const next = outcome({ error: "boom" });
    expect(outcomeReducer(initial, next)).toBe(next);
  });

  it("compares footprints and windows", () => {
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
      { metrics: { charWidth: 2, lineHeight: 0 } },
      { metrics: { charWidth: 0, lineHeight: 2 } },
      { rulerWidth: 2 },
    ];
    for (const variant of variants) {
      expect(outcomeDiffers(base, { ...base, ...variant })).toBe(true);
    }
  });

  it("reuses the last picture only for identical camera renders without an error", () => {
    const session = {} as DiagramSession;
    const window = { x: 0, y: 0, width: 10, height: 10 };
    const lastRender: LastRender = { session, window, footprint };
    expect(sameLastRenderWindow(lastRender, session, { ...window }, { ...footprint })).toBe(true);
    expect(sameLastRenderWindow(null, session, window, footprint)).toBe(false);
    expect(sameLastRenderWindow(lastRender, {} as DiagramSession, window, footprint)).toBe(false);

    const base = {
      source: "camera" as const,
      previousError: null,
      lastRender,
      session,
      window,
      footprint,
    };
    expect(canReuseLastPicture(base)).toBe(true);
    expect(canReuseLastPicture({ ...base, source: "session" })).toBe(false);
    expect(canReuseLastPicture({ ...base, previousError: "err" })).toBe(false);
    expect(canReuseLastPicture({ ...base, lastRender: null })).toBe(false);
    expect(canReuseLastPicture({ ...base, window: { ...window, x: 1 } })).toBe(false);
    expect(canReuseLastPicture({ ...base, footprint: null })).toBe(false);
  });
});
