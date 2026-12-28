import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceChrome } from "./use-workspace-chrome.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useWorkspaceChrome", () => {
  it("opens the roadmap and highlights the requested horizon briefly on a ghost tool click", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useWorkspaceChrome());
    act(() => {
      result.current.setRoadmapOpen(false);
    });
    expect(result.current.roadmapOpen).toBe(false);
    expect(result.current.highlightFeedback.value).toBeNull();

    act(() => {
      result.current.handleGhostToolClick("later");
    });
    expect(result.current.roadmapOpen).toBe(true);
    expect(result.current.highlightFeedback.value).toBe("later");

    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(result.current.highlightFeedback.value).toBeNull();
    expect(result.current.roadmapOpen).toBe(true);
  });

  it("cycles zoom levels and toggles the grid and roadmap drawer", () => {
    const { result } = renderHook(() => useWorkspaceChrome());
    const initialZoom = result.current.zoomIndex;
    act(() => {
      result.current.handleCycleZoom();
    });
    expect(result.current.zoomIndex).not.toBe(initialZoom);
    act(() => {
      result.current.setShowGrid(false);
    });
    expect(result.current.showGrid).toBe(false);
    const roadmapOpen = result.current.roadmapOpen;
    act(() => {
      result.current.setRoadmapOpen((open) => !open);
    });
    expect(result.current.roadmapOpen).toBe(!roadmapOpen);
  });
});
