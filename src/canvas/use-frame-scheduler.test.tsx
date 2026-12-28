import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RefObject } from "react";
import type { DiagramSession } from "../session/diagram-session.ts";
import { useFrameScheduler } from "./use-frame-scheduler.ts";
import type { ScrollSync } from "./viewport-outcome.ts";

interface RafHarness {
  request: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  flush: () => void;
  pending: () => number;
}

function installRafHarness(): RafHarness {
  const callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const request = vi.fn((callback: FrameRequestCallback): number => {
    const id = nextId;
    nextId += 1;
    callbacks.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number): void => {
    callbacks.delete(id);
  });
  vi.stubGlobal("requestAnimationFrame", request);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  return {
    request,
    cancel,
    pending: () => callbacks.size,
    flush: () => {
      const entries = [...callbacks.entries()];
      callbacks.clear();
      for (const [, callback] of entries) {
        callback(0);
      }
    },
  };
}

function makeOptions(overrides: { getSession?: () => DiagramSession | null } = {}) {
  const viewport = document.createElement("div");
  const viewportRef = { current: viewport } as RefObject<HTMLElement | null>;
  const takeProgrammaticScroll = vi.fn((): ScrollSync | null => null);
  const renderCurrentWindow = vi.fn(() => true);
  const getSession = overrides.getSession ?? vi.fn(() => ({}) as DiagramSession);
  return {
    viewport,
    viewportRef,
    takeProgrammaticScroll,
    renderCurrentWindow,
    getSession,
    options: {
      getSession,
      renderCurrentWindow,
      viewportRef,
      takeProgrammaticScroll,
      zoomScale: 1,
      showGrid: true,
      roadmapOpen: true,
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useFrameScheduler", () => {
  it("coalesces scroll and resize requests into one frame and keeps the latest source", () => {
    const raf = installRafHarness();
    const { options, renderCurrentWindow } = makeOptions();
    const { result } = renderHook(() => useFrameScheduler(options));

    result.current.scheduleRender("scroll", false);
    result.current.scheduleRender("scroll", false);
    result.current.scheduleRender("resize", true);
    expect(raf.request).toHaveBeenCalledTimes(1);
    expect(raf.pending()).toBe(1);

    raf.flush();
    expect(renderCurrentWindow).toHaveBeenCalledTimes(1);
    expect(renderCurrentWindow).toHaveBeenCalledWith(expect.anything(), {
      source: "resize",
      resetOrigin: true,
      scrollObserved: true,
    });
  });

  it("keeps a pending resize while marking that a scroll happened in the frame", () => {
    const raf = installRafHarness();
    const { options, renderCurrentWindow } = makeOptions();
    const { result } = renderHook(() => useFrameScheduler(options));

    result.current.scheduleRender("resize", false);
    result.current.scheduleRender("scroll", false);
    raf.flush();
    expect(renderCurrentWindow).toHaveBeenCalledWith(expect.anything(), {
      source: "resize",
      resetOrigin: false,
      scrollObserved: true,
    });
  });

  it("cancels a scheduled animation frame and drops its pending render", () => {
    const raf = installRafHarness();
    const { options, renderCurrentWindow } = makeOptions();
    const { result } = renderHook(() => useFrameScheduler(options));

    result.current.scheduleRender("scroll", false);
    const capturedId = raf.request.mock.results[0]?.value as number;
    result.current.cancelScheduledRender();
    expect(raf.cancel).toHaveBeenCalledWith(capturedId);
    expect(raf.pending()).toBe(0);

    result.current.scheduleRender("scroll", false);
    expect(raf.request).toHaveBeenCalledTimes(2);
    raf.flush();
    expect(renderCurrentWindow).toHaveBeenCalledTimes(1);
  });

  it("falls back to setTimeout when requestAnimationFrame is unavailable and cancels the timeout", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const timeoutSpy = vi
      .spyOn(window, "setTimeout")
      .mockReturnValue(42 as unknown as ReturnType<typeof window.setTimeout>);
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const { options, renderCurrentWindow } = makeOptions();
    const { result } = renderHook(() => useFrameScheduler(options));

    result.current.scheduleRender("scroll", false);
    expect(timeoutSpy).toHaveBeenCalledTimes(1);
    result.current.cancelScheduledRender();
    expect(clearSpy).toHaveBeenCalledWith(42);
    const run = timeoutSpy.mock.calls[0]?.[0];
    run();
    expect(renderCurrentWindow).not.toHaveBeenCalled();
  });

  it("runs once per frame and skips rendering when there is no session", () => {
    const raf = installRafHarness();
    const { options, renderCurrentWindow } = makeOptions({
      getSession: vi.fn(() => null),
    });
    const { result } = renderHook(() => useFrameScheduler(options));

    result.current.scheduleRender("scroll", false);
    raf.flush();
    expect(renderCurrentWindow).not.toHaveBeenCalled();

    result.current.scheduleRender("resize", false);
    expect(raf.request).toHaveBeenCalledTimes(2);
  });

  it("removes listeners, disconnects the observer and cancels a pending frame on unmount", () => {
    const raf = installRafHarness();
    const disconnect = vi.fn();
    const observe = vi.fn();
    class FakeResizeObserver {
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { options, viewport, renderCurrentWindow } = makeOptions();
    const addListener = vi.spyOn(viewport, "addEventListener");
    const removeListener = vi.spyOn(viewport, "removeEventListener");
    const { result, unmount } = renderHook(() => useFrameScheduler(options));

    expect(observe).toHaveBeenCalledWith(viewport);
    expect(addListener).toHaveBeenCalledWith("scroll", expect.any(Function), { passive: true });
    result.current.scheduleRender("scroll", false);
    const pendingId = raf.request.mock.results[0]?.value as number;
    unmount();
    expect(removeListener).toHaveBeenCalledWith("scroll", expect.any(Function));
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(raf.cancel).toHaveBeenCalledWith(pendingId);
    expect(renderCurrentWindow).not.toHaveBeenCalled();
  });

  it("clears a pending timeout on unmount when requestAnimationFrame is unavailable", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const timeoutSpy = vi
      .spyOn(window, "setTimeout")
      .mockReturnValue(42 as unknown as ReturnType<typeof window.setTimeout>);
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const { options } = makeOptions();
    const { result, unmount } = renderHook(() => useFrameScheduler(options));

    result.current.scheduleRender("scroll", false);
    unmount();
    expect(clearSpy).toHaveBeenCalledWith(42);
    const run = timeoutSpy.mock.calls[0]?.[0];
    run();
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it("schedules a resize render when zoom, grid or roadmap options change", () => {
    const raf = installRafHarness();
    const { options, renderCurrentWindow } = makeOptions();
    const { rerender } = renderHook(
      (props: { zoomScale: number; showGrid: boolean; roadmapOpen: boolean }) =>
        useFrameScheduler({ ...options, ...props }),
      { initialProps: { zoomScale: 1, showGrid: true, roadmapOpen: true } },
    );
    expect(raf.request).not.toHaveBeenCalled();

    const changes = [
      { zoomScale: 2, showGrid: true, roadmapOpen: true },
      { zoomScale: 2, showGrid: false, roadmapOpen: true },
      { zoomScale: 2, showGrid: false, roadmapOpen: false },
    ];
    changes.forEach((next, index) => {
      rerender(next);
      raf.flush();
      expect(renderCurrentWindow).toHaveBeenCalledTimes(index + 1);
    });
    expect(renderCurrentWindow).toHaveBeenLastCalledWith(expect.anything(), {
      source: "resize",
      resetOrigin: false,
      scrollObserved: false,
    });
  });

  it("suppresses the scroll event matching a programmatic scroll position", () => {
    const raf = installRafHarness();
    const { options, viewport, takeProgrammaticScroll, renderCurrentWindow } = makeOptions();
    takeProgrammaticScroll.mockReturnValueOnce({ left: 80, top: 40 });
    viewport.scrollLeft = 80;
    viewport.scrollTop = 40;
    renderHook(() => useFrameScheduler(options));

    fireEvent.scroll(viewport);
    expect(takeProgrammaticScroll).toHaveBeenCalledTimes(1);
    expect(raf.request).not.toHaveBeenCalled();
    expect(renderCurrentWindow).not.toHaveBeenCalled();

    takeProgrammaticScroll.mockReturnValueOnce({ left: 80, top: 40 });
    viewport.scrollLeft = 100;
    fireEvent.scroll(viewport);
    expect(raf.request).toHaveBeenCalledTimes(1);
    raf.flush();
    expect(renderCurrentWindow).toHaveBeenCalledTimes(1);
  });
});
