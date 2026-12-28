import { describe, expect, it } from "vitest";
import type { RefObject } from "react";
import { applyScrollSyncNow, measureCurrentViewport } from "./use-viewport-renderer.ts";
import type { ScrollSync } from "./viewport-outcome.ts";

const noViewport = { current: null } as RefObject<HTMLElement | null>;
const noProbe = { current: null } as RefObject<HTMLDivElement | null>;
const noRuler = { current: null } as RefObject<HTMLDivElement | null>;

describe("measureCurrentViewport", () => {
  it("falls back to zoom-scaled zero geometry when the viewport is not mounted", () => {
    const measurement = measureCurrentViewport(noViewport, noProbe, noRuler, true, 2);
    expect(measurement).toEqual({
      viewportWidth: 0,
      viewportHeight: 0,
      charWidth: 15.6,
      lineHeight: 29.9,
      paddingX: 0,
      paddingY: 0,
      rulerHeight: 0,
      rootFontSize: 16,
    });
  });
});

describe("applyScrollSyncNow", () => {
  it("records the expected scroll only when it moves the viewport", () => {
    const viewport = document.createElement("div");
    viewport.scrollLeft = 5;
    viewport.scrollTop = 10;
    const viewportRef = { current: viewport };
    const pipeline = { programmaticScroll: null as ScrollSync | null };
    const first: ScrollSync = { left: 80, top: 40 };
    applyScrollSyncNow(first, viewportRef, pipeline);
    expect(viewport.scrollLeft).toBe(80);
    expect(viewport.scrollTop).toBe(40);
    expect(pipeline.programmaticScroll).toEqual(first);

    applyScrollSyncNow({ left: 80, top: 40 }, viewportRef, pipeline);
    expect(pipeline.programmaticScroll).toBeNull();

    const second: ScrollSync = { left: 120, top: 60 };
    applyScrollSyncNow(second, viewportRef, pipeline);
    expect(viewport.scrollLeft).toBe(120);
    expect(viewport.scrollTop).toBe(60);
    expect(pipeline.programmaticScroll).toEqual(second);
  });

  it("ignores a null sync and a detached viewport", () => {
    const pipeline = { programmaticScroll: null as ScrollSync | null };
    applyScrollSyncNow(null, noViewport, pipeline);
    expect(pipeline.programmaticScroll).toBeNull();

    applyScrollSyncNow({ left: 80, top: 40 }, noViewport, pipeline);
    expect(pipeline.programmaticScroll).toBeNull();
  });
});
