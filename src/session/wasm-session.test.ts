import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MonospaceSession } from "monospace-wasm";
import { describe, expect, it, vi } from "vitest";
import type { Description, WindowRect } from "./diagram-session.ts";
import { openWasmSession, WasmDiagramSession } from "./wasm-session.ts";
import type { RawWasmSession } from "./wasm-session.ts";

const SAMPLE_DESCRIPTION: Description = {
  next_id: 3,
  shapes: [
    {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 8, height: 3 },
      stroke: "light",
      text: "Alpha",
    },
    {
      kind: "line",
      id: 2,
      at: { x: 10, y: 1 },
      len: 4,
      orientation: "horizontal",
      stroke: "light",
    },
  ],
};

const VIEW_WINDOW: WindowRect = { x: 0, y: 0, width: 20, height: 6 };

function createSpiedRawSession(description: Description): {
  raw: RawWasmSession;
  geometrySpy: ReturnType<typeof vi.fn>;
} {
  const inner = MonospaceSession.open(description);
  const geometrySpy = vi.fn(() => inner.geometry());
  const raw: RawWasmSession = {
    footprint: () => inner.footprint(),
    render: (window) => inner.render(window),
    geometry: geometrySpy,
    describe: () => inner.describe(),
    serialize: () => inner.serialize(),
    perform: (command) => inner.perform(command),
    preview: (command, window) => inner.preview(command, window),
    undo: () => inner.undo(),
    redo: () => inner.redo(),
    canUndo: () => inner.canUndo(),
    canRedo: () => inner.canRedo(),
    free: () => inner.free(),
  };
  return { raw, geometrySpy };
}

describe("WasmDiagramSession (spec 0041)", () => {
  it("0041-A1: package.json pins monospace-wasm v0.2.0 and openWasmSession exposes perform, preview, and geometry", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies["monospace-wasm"]).toBe(
      "https://github.com/andresmoschini/monospace/releases/download/v0.2.0/monospace-wasm-v0.2.0-bundler.tar.gz",
    );

    const session = openWasmSession(SAMPLE_DESCRIPTION);
    try {
      const geometry = session.geometry();
      expect(geometry.size).toBe(2);
      expect(geometry.boundsOf(1)).toEqual({ x: 0, y: 0, width: 8, height: 3 });
      expect(geometry.boundsOf(2)).toEqual({ x: 10, y: 1, width: 4, height: 1 });

      const noop = session.perform({ kind: "move", id: 1, by: { dx: 0, dy: 0 } });
      expect(noop).toEqual({ kind: "noop" });

      const invalid = session.perform({ kind: "rotateLine", id: 1 });
      expect(invalid.kind).toBe("invalid");
      if (invalid.kind === "invalid") {
        expect(invalid.reason.length).toBeGreaterThan(0);
      }

      const applied = session.perform({ kind: "move", id: 1, by: { dx: 2, dy: 1 } });
      expect(applied).toEqual({ kind: "applied", affected: 1 });
      expect(session.geometry().boundsOf(1)).toEqual({ x: 2, y: 1, width: 8, height: 3 });

      const preview = session.preview({ kind: "move", id: 1, by: { dx: 3, dy: 0 } }, VIEW_WINDOW);
      expect(preview.kind).toBe("applied");
      if (preview.kind === "applied") {
        expect(preview.affected).toBe(1);
        expect(preview.geometry.boundsOf(1)).toEqual({ x: 5, y: 1, width: 8, height: 3 });
        expect(preview.picture.owners).toHaveLength(VIEW_WINDOW.height);
      }
    } finally {
      session.free();
    }
  });

  it("0041-A3: caches geometry across reads, render, noop/invalid perform, null undo/redo, and preview; invalidates on applied perform and non-null undo/redo", () => {
    const { raw, geometrySpy } = createSpiedRawSession(SAMPLE_DESCRIPTION);
    const session = new WasmDiagramSession(raw);
    try {
      const initial = session.geometry();
      expect(geometrySpy).toHaveBeenCalledTimes(1);

      // Repeated reads and renders hit the cache.
      expect(session.geometry()).toBe(initial);
      session.render(VIEW_WINDOW);
      expect(session.geometry()).toBe(initial);
      expect(geometrySpy).toHaveBeenCalledTimes(1);

      // noop and invalid perform do not invalidate the cache.
      expect(session.perform({ kind: "move", id: 1, by: { dx: 0, dy: 0 } })).toEqual({
        kind: "noop",
      });
      expect(session.perform({ kind: "rotateLine", id: 1 }).kind).toBe("invalid");
      expect(session.geometry()).toBe(initial);
      expect(geometrySpy).toHaveBeenCalledTimes(1);

      // null undo and null redo do not invalidate the cache.
      expect(session.undo()).toBeNull();
      expect(session.redo()).toBeNull();
      expect(session.geometry()).toBe(initial);
      expect(geometrySpy).toHaveBeenCalledTimes(1);

      // preview does not invalidate the cache.
      const preview = session.preview({ kind: "move", id: 1, by: { dx: 4, dy: 0 } }, VIEW_WINDOW);
      expect(preview.kind).toBe("applied");
      expect(session.geometry()).toBe(initial);
      expect(geometrySpy).toHaveBeenCalledTimes(1);

      // applied perform invalidates the cache.
      expect(session.perform({ kind: "move", id: 1, by: { dx: 3, dy: 0 } })).toEqual({
        kind: "applied",
        affected: 1,
      });
      const moved = session.geometry();
      expect(geometrySpy).toHaveBeenCalledTimes(2);
      expect(moved).not.toBe(initial);
      expect(moved.boundsOf(1)).toEqual({ x: 3, y: 0, width: 8, height: 3 });

      // non-null undo invalidates the cache.
      expect(session.undo()).toBe(1);
      const undone = session.geometry();
      expect(geometrySpy).toHaveBeenCalledTimes(3);
      expect(undone.boundsOf(1)).toEqual({ x: 0, y: 0, width: 8, height: 3 });

      // non-null redo invalidates the cache.
      expect(session.redo()).toBe(1);
      const redone = session.geometry();
      expect(geometrySpy).toHaveBeenCalledTimes(4);
      expect(redone.boundsOf(1)).toEqual({ x: 3, y: 0, width: 8, height: 3 });
    } finally {
      session.free();
    }

    // After free(), the cache was cleared so geometry() hits the freed WASM session and throws.
    expect(() => session.geometry()).toThrow();
  });

  it("0041-A4: preview evaluates commands without mutating session or history and wraps applied geometry in PictureGeometry", () => {
    const session = openWasmSession(SAMPLE_DESCRIPTION);
    try {
      const committedBefore = session.geometry();
      const serializedBefore = session.serialize();

      const applied = session.preview({ kind: "move", id: 1, by: { dx: 5, dy: 2 } }, VIEW_WINDOW);
      expect(applied.kind).toBe("applied");
      if (applied.kind === "applied") {
        expect(applied.affected).toBe(1);
        expect(applied.geometry.size).toBe(2);
        expect(applied.geometry.has(1)).toBe(true);
        expect(applied.geometry.boundsOf(1)).toEqual({ x: 5, y: 2, width: 8, height: 3 });
        expect(applied.picture.text).toContain("Alpha");
      }

      expect(session.preview({ kind: "move", id: 1, by: { dx: 0, dy: 0 } }, VIEW_WINDOW)).toEqual({
        kind: "noop",
      });

      const invalid = session.preview({ kind: "rotateLine", id: 1 }, VIEW_WINDOW);
      expect(invalid.kind).toBe("invalid");
      if (invalid.kind === "invalid") {
        expect(invalid.reason.length).toBeGreaterThan(0);
      }

      // Session state, history, and cached committed geometry are all untouched.
      expect(session.serialize()).toBe(serializedBefore);
      expect(session.canUndo()).toBe(false);
      expect(session.canRedo()).toBe(false);
      expect(session.geometry()).toBe(committedBefore);
      expect(session.geometry().boundsOf(1)).toEqual({ x: 0, y: 0, width: 8, height: 3 });
    } finally {
      session.free();
    }
  });
});
