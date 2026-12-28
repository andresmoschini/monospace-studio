import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DIAGRAM_STORAGE_KEY,
  persistSessionDraft,
  readDiagramDraft,
  removeDiagramDraft,
  writeDiagramDraft,
} from "./diagram-storage.ts";
import { FakeSession } from "../test/support/fake-session.ts";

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

  it("persists exactly session.serialize() and stays silent when serialize throws", () => {
    const serialized = JSON.stringify({ next_id: 2, shapes: [] });
    const session = new FakeSession({ description: serialized });
    persistSessionDraft(session);
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(serialized);

    window.localStorage.clear();
    const failing = new FakeSession({ description: serialized });
    vi.spyOn(failing, "serialize").mockImplementation(() => {
      throw new Error("serialize failed for test");
    });
    expect(() => persistSessionDraft(failing)).not.toThrow();
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBeNull();
  });
});
