import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { PendingRender, RenderOptions, RenderSource, ScrollSync } from "./viewport-outcome.ts";
import type { DiagramSession } from "../session/diagram-session.ts";

export interface FrameSchedulerOptions {
  getSession: () => DiagramSession | null;
  renderCurrentWindow: (session: DiagramSession, options: RenderOptions) => boolean;
  viewportRef: RefObject<HTMLElement | null>;
  programmaticScrollRef: RefObject<ScrollSync | null>;
  zoomScale: number;
  showGrid: boolean;
  roadmapOpen: boolean;
}

export interface FrameScheduler {
  scheduleRender: (source: RenderSource, resetOrigin: boolean) => void;
  cancelScheduledRender: () => void;
}

export function useFrameScheduler(options: FrameSchedulerOptions): FrameScheduler {
  const {
    getSession,
    renderCurrentWindow,
    viewportRef,
    programmaticScrollRef,
    zoomScale,
    showGrid,
    roadmapOpen,
  } = options;

  const pendingRenderRef = useRef<PendingRender | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const rafIsTimeoutRef = useRef<boolean>(false);
  const resizeTriggerRef = useRef<{ zoomScale: number; showGrid: boolean; roadmapOpen: boolean }>({
    zoomScale,
    showGrid,
    roadmapOpen,
  });

  const cancelScheduledRender = useCallback((): void => {
    if (rafIdRef.current === null) {
      return;
    }
    if (rafIsTimeoutRef.current) {
      window.clearTimeout(rafIdRef.current);
    } else if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = null;
    rafIsTimeoutRef.current = false;
    pendingRenderRef.current = null;
  }, []);

  const scheduleRender = useCallback(
    (source: RenderSource, resetOrigin: boolean): void => {
      const existing = pendingRenderRef.current;
      if (source === "scroll") {
        // Remember that a scroll happened in this frame; a pending resize keeps priority but
        // derives its preserved origin cell from the scroll position instead of a stale cell.
        pendingRenderRef.current =
          existing === null
            ? { source: "scroll", resetOrigin: false, scrollObserved: true }
            : { ...existing, scrollObserved: true };
      } else {
        pendingRenderRef.current = {
          source,
          resetOrigin,
          scrollObserved: existing?.scrollObserved ?? false,
        };
      }
      if (rafIdRef.current !== null) {
        return;
      }
      const run = (): void => {
        rafIdRef.current = null;
        rafIsTimeoutRef.current = false;
        const pending = pendingRenderRef.current;
        pendingRenderRef.current = null;
        if (pending === null) {
          return;
        }
        const session = getSession();
        if (session === null) {
          return;
        }
        renderCurrentWindow(session, {
          source: pending.source,
          resetOrigin: pending.resetOrigin,
          scrollObserved: pending.scrollObserved,
        });
      };
      if (typeof requestAnimationFrame === "function") {
        rafIdRef.current = requestAnimationFrame(run);
        rafIsTimeoutRef.current = false;
      } else {
        rafIdRef.current = window.setTimeout(run, 0);
        rafIsTimeoutRef.current = true;
      }
    },
    [getSession, renderCurrentWindow],
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) {
      return;
    }
    const onScroll = (): void => {
      const expected = programmaticScrollRef.current;
      if (expected !== null) {
        programmaticScrollRef.current = null;
        if (
          Math.abs(viewport.scrollLeft - expected.left) < 1 &&
          Math.abs(viewport.scrollTop - expected.top) < 1
        ) {
          return;
        }
      }
      scheduleRender("scroll", false);
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => {
        scheduleRender("resize", false);
      });
      observer.observe(viewport);
    }
    return () => {
      viewport.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      cancelScheduledRender();
    };
  }, [cancelScheduledRender, programmaticScrollRef, scheduleRender, viewportRef]);

  useEffect(() => {
    const previous = resizeTriggerRef.current;
    if (
      previous.zoomScale === zoomScale &&
      previous.showGrid === showGrid &&
      previous.roadmapOpen === roadmapOpen
    ) {
      return;
    }
    resizeTriggerRef.current = { zoomScale, showGrid, roadmapOpen };
    scheduleRender("resize", false);
  }, [zoomScale, showGrid, roadmapOpen, scheduleRender]);

  return { scheduleRender, cancelScheduledRender };
}
