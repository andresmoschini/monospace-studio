import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ABOUT_ROADMAP_OPEN_STORAGE_KEY,
  readAboutRoadmapOpen,
  writeAboutRoadmapOpen,
} from "./about-roadmap-storage.ts";

beforeEach(() => {
  window.localStorage.removeItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.removeItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY);
});

describe("About & Roadmap storage", () => {
  it("uses the versioned key monospace-studio.about-roadmap-open.v1", () => {
    expect(ABOUT_ROADMAP_OPEN_STORAGE_KEY).toBe("monospace-studio.about-roadmap-open.v1");
  });

  it("round-trips open and closed preferences", () => {
    expect(readAboutRoadmapOpen()).toBeNull();

    writeAboutRoadmapOpen(false);
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("false");
    expect(readAboutRoadmapOpen()).toBe(false);

    writeAboutRoadmapOpen(true);
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("true");
    expect(readAboutRoadmapOpen()).toBe(true);
  });

  it("treats unknown or malformed stored values as no preference", () => {
    window.localStorage.setItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY, "maybe");
    expect(readAboutRoadmapOpen()).toBeNull();
  });

  it("ignores storage read and write failures silently", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    expect(readAboutRoadmapOpen()).toBeNull();
    expect(() => {
      writeAboutRoadmapOpen(true);
    }).not.toThrow();
  });
});
