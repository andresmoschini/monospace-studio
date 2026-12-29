import { MonospaceSession } from "monospace-wasm";
import { describe, expect, it } from "vitest";
import type { Description, DescriptionShape } from "../session/diagram-session.ts";
import {
  buildResizeCommand,
  canResizeShape,
  lineResizeDelta,
  resizeDeltaForKey,
} from "./resize-shape.ts";

const BOX: DescriptionShape = {
  kind: "box",
  id: 1,
  at: { x: 2, y: 3 },
  size: { width: 5, height: 4 },
  stroke: "light",
};

const H_LINE: DescriptionShape = {
  kind: "line",
  id: 2,
  at: { x: 1, y: 1 },
  len: 4,
  orientation: "horizontal",
  stroke: "light",
};

const V_LINE: DescriptionShape = {
  kind: "line",
  id: 3,
  at: { x: 6, y: 2 },
  len: 3,
  orientation: "vertical",
  stroke: "light",
};

const CONNECTOR: DescriptionShape = {
  kind: "connector",
  id: 4,
  from: { at: { kind: "point", x: 0, y: 0 }, leaving: "right", terminal: { kind: "arm" } },
  to: {
    at: { kind: "point", x: 5, y: 0 },
    leaving: "left",
    terminal: { kind: "symbol", style: "solid" },
  },
  stroke: "light",
};

describe("resize-shape helpers (spec 0036)", () => {
  it("reports eligibility for boxes, lines, and connectors", () => {
    expect(canResizeShape(BOX)).toBe(true);
    expect(canResizeShape(H_LINE)).toBe(true);
    expect(canResizeShape(V_LINE)).toBe(true);
    expect(canResizeShape(CONNECTOR)).toBe(false);
  });

  it("maps line resize steps along the active orientation", () => {
    expect(lineResizeDelta("horizontal", -1)).toEqual({ dx: -1, dy: 0 });
    expect(lineResizeDelta("horizontal", 1)).toEqual({ dx: 1, dy: 0 });
    expect(lineResizeDelta("vertical", -1)).toEqual({ dx: 0, dy: -1 });
    expect(lineResizeDelta("vertical", 1)).toEqual({ dx: 0, dy: 1 });
  });

  it("maps arrow keys to resize deltas and ignores orthogonal or non-resizable cases", () => {
    expect(resizeDeltaForKey(BOX, "ArrowLeft")).toEqual({ dx: -1, dy: 0 });
    expect(resizeDeltaForKey(BOX, "ArrowRight")).toEqual({ dx: 1, dy: 0 });
    expect(resizeDeltaForKey(BOX, "ArrowUp")).toEqual({ dx: 0, dy: -1 });
    expect(resizeDeltaForKey(BOX, "ArrowDown")).toEqual({ dx: 0, dy: 1 });
    expect(resizeDeltaForKey(BOX, "Enter")).toBeNull();

    expect(resizeDeltaForKey(H_LINE, "ArrowLeft")).toEqual({ dx: -1, dy: 0 });
    expect(resizeDeltaForKey(H_LINE, "ArrowRight")).toEqual({ dx: 1, dy: 0 });
    expect(resizeDeltaForKey(H_LINE, "ArrowUp")).toBeNull();
    expect(resizeDeltaForKey(H_LINE, "ArrowDown")).toBeNull();

    expect(resizeDeltaForKey(V_LINE, "ArrowUp")).toEqual({ dx: 0, dy: -1 });
    expect(resizeDeltaForKey(V_LINE, "ArrowDown")).toEqual({ dx: 0, dy: 1 });
    expect(resizeDeltaForKey(V_LINE, "ArrowLeft")).toBeNull();
    expect(resizeDeltaForKey(V_LINE, "ArrowRight")).toBeNull();

    expect(resizeDeltaForKey(CONNECTOR, "ArrowRight")).toBeNull();
    expect(resizeDeltaForKey(CONNECTOR, "ArrowDown")).toBeNull();
  });

  it("builds a resize command with a fresh delta object", () => {
    const delta = { dx: 1, dy: 0 };
    const command = buildResizeCommand(7, delta);
    expect(command).toEqual({ kind: "resize", id: 7, by: { dx: 1, dy: 0 } });
    expect(command.by).not.toBe(delta);
  });

  it("matches monospace-wasm resize behavior and minimums anchored at top-left", () => {
    const description: Description = {
      next_id: 4,
      shapes: [
        { kind: "box", id: 1, at: { x: 2, y: 3 }, size: { width: 2, height: 2 }, stroke: "light" },
        {
          kind: "line",
          id: 2,
          at: { x: 0, y: 0 },
          len: 1,
          orientation: "horizontal",
          stroke: "light",
        },
        {
          kind: "line",
          id: 3,
          at: { x: 8, y: 0 },
          len: 1,
          orientation: "vertical",
          stroke: "light",
        },
      ],
    };
    const session = MonospaceSession.open(JSON.stringify(description));
    try {
      expect(session.perform(buildResizeCommand(1, { dx: -1, dy: 0 }))).toEqual({ kind: "noop" });
      expect(session.perform(buildResizeCommand(1, { dx: 0, dy: -1 }))).toEqual({ kind: "noop" });
      expect(session.perform(buildResizeCommand(1, { dx: 1, dy: 0 }))).toEqual({
        kind: "applied",
        affected: 1,
      });
      expect(session.describe().shapes[0]).toMatchObject({
        at: { x: 2, y: 3 },
        size: { width: 3, height: 2 },
      });
      expect(session.perform(buildResizeCommand(1, { dx: 0, dy: 1 }))).toEqual({
        kind: "applied",
        affected: 1,
      });
      expect(session.describe().shapes[0]).toMatchObject({
        at: { x: 2, y: 3 },
        size: { width: 3, height: 3 },
      });
      expect(session.perform(buildResizeCommand(1, { dx: -1, dy: 0 }))).toEqual({
        kind: "applied",
        affected: 1,
      });
      expect(session.describe().shapes[0]).toMatchObject({
        at: { x: 2, y: 3 },
        size: { width: 2, height: 3 },
      });
      expect(session.perform(buildResizeCommand(1, { dx: 0, dy: -1 }))).toEqual({
        kind: "applied",
        affected: 1,
      });
      expect(session.describe().shapes[0]).toMatchObject({
        at: { x: 2, y: 3 },
        size: { width: 2, height: 2 },
      });

      expect(session.perform(buildResizeCommand(2, lineResizeDelta("horizontal", -1)))).toEqual({
        kind: "noop",
      });
      expect(session.perform(buildResizeCommand(2, lineResizeDelta("horizontal", 1)))).toEqual({
        kind: "applied",
        affected: 2,
      });
      expect(session.describe().shapes[1]).toMatchObject({
        at: { x: 0, y: 0 },
        len: 2,
      });

      expect(session.perform(buildResizeCommand(3, lineResizeDelta("vertical", -1)))).toEqual({
        kind: "noop",
      });
      expect(session.perform(buildResizeCommand(3, lineResizeDelta("vertical", 1)))).toEqual({
        kind: "applied",
        affected: 3,
      });
      expect(session.describe().shapes[2]).toMatchObject({
        at: { x: 8, y: 0 },
        len: 2,
      });
    } finally {
      session.free();
    }
  });
});
