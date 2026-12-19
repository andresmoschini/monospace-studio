import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DIAGRAM_STORAGE_KEY,
  readDiagramDraft,
  removeDiagramDraft,
  writeDiagramDraft,
} from "./diagram-storage.ts";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("diagram storage (spec 0027)", () => {
  it("uses the versioned key monospace-studio.diagram.v1", () => {
    expect(DIAGRAM_STORAGE_KEY).toBe("monospace-studio.diagram.v1");
  });

  it("reads, writes and removes the serialized draft under that key", () => {
    expect(readDiagramDraft()).toBeNull();

    const serialized = JSON.stringify({ next_id: 1, shapes: [] });
    writeDiagramDraft(serialized);
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(serialized);
    expect(readDiagramDraft()).toBe(serialized);

    removeDiagramDraft();
    expect(readDiagramDraft()).toBeNull();
  });

  it("swallows storage failures on read, write and remove", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage denied");
    });
    expect(readDiagramDraft()).toBeNull();
    getItem.mockRestore();

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    expect(() => writeDiagramDraft("{}")).not.toThrow();
    setItem.mockRestore();

    const removeItem = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("storage denied");
    });
    expect(() => removeDiagramDraft()).not.toThrow();
    removeItem.mockRestore();
  });
});
