import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceChrome } from "./use-workspace-chrome.ts";
import { ABOUT_ROADMAP_OPEN_STORAGE_KEY } from "./about-roadmap-storage.ts";

function stubMobileViewport(): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(() => {
  window.localStorage.removeItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.removeItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY);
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

  it("toggles the grid and roadmap drawer", () => {
    const { result } = renderHook(() => useWorkspaceChrome());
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

  it("opens by default on desktop first visit and stays closed on mobile first visit", () => {
    const desktop = renderHook(() => useWorkspaceChrome());
    expect(desktop.result.current.roadmapOpen).toBe(true);
    desktop.unmount();

    stubMobileViewport();
    const mobile = renderHook(() => useWorkspaceChrome());
    expect(mobile.result.current.roadmapOpen).toBe(false);
  });

  it("restores a stored preference on either viewport and persists open and close changes", () => {
    window.localStorage.setItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY, "false");
    const desktop = renderHook(() => useWorkspaceChrome());
    expect(desktop.result.current.roadmapOpen).toBe(false);

    act(() => {
      desktop.result.current.setRoadmapOpen(true);
    });
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("true");

    act(() => {
      desktop.result.current.setRoadmapOpen((open) => !open);
    });
    expect(desktop.result.current.roadmapOpen).toBe(false);
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("false");
    desktop.unmount();

    stubMobileViewport();
    window.localStorage.setItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY, "true");
    const mobile = renderHook(() => useWorkspaceChrome());
    expect(mobile.result.current.roadmapOpen).toBe(true);
  });

  it("falls back to the viewport default and stays usable when storage fails", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    const { result } = renderHook(() => useWorkspaceChrome());
    expect(result.current.roadmapOpen).toBe(true);

    act(() => {
      result.current.setRoadmapOpen(false);
    });
    expect(result.current.roadmapOpen).toBe(false);
  });
});
