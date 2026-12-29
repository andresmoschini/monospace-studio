import { MonospaceSession } from "monospace-wasm";
import { describe, expect, it } from "vitest";
import type { Description } from "../session/diagram-session.ts";
import { buildZOrderCommand, zOrderActionForKey } from "./z-order.ts";

describe("z-order helpers (spec 0040)", () => {
  it("maps PageUp, PageDown, Home, and End to Z-order actions", () => {
    expect(zOrderActionForKey("PageUp")).toBe("forward");
    expect(zOrderActionForKey("PageDown")).toBe("backward");
    expect(zOrderActionForKey("Home")).toBe("toFront");
    expect(zOrderActionForKey("End")).toBe("toBack");

    expect(zOrderActionForKey("ArrowUp")).toBeNull();
    expect(zOrderActionForKey("Enter")).toBeNull();
    expect(zOrderActionForKey("pageup")).toBeNull();
    expect(zOrderActionForKey("")).toBeNull();
  });

  it("builds Z-order commands for each action", () => {
    expect(buildZOrderCommand(1, "forward")).toEqual({ kind: "forward", id: 1 });
    expect(buildZOrderCommand(2, "backward")).toEqual({ kind: "backward", id: 2 });
    expect(buildZOrderCommand(3, "toFront")).toEqual({ kind: "toFront", id: 3 });
    expect(buildZOrderCommand(4, "toBack")).toEqual({ kind: "toBack", id: 4 });
  });

  it("reorders overlapping shapes in monospace-wasm and returns null at boundaries", () => {
    const description: Description = {
      next_id: 4,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 5, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 2, y: 0 }, size: { width: 5, height: 3 }, stroke: "heavy" },
        { kind: "box", id: 3, at: { x: 4, y: 0 }, size: { width: 5, height: 3 }, stroke: "double" },
      ],
    };
    const session = MonospaceSession.open(JSON.stringify(description));
    try {
      const ids = () => session.describe().shapes.map((shape) => shape.id);
      expect(ids()).toEqual([1, 2, 3]);

      // Boundaries return noop
      expect(session.perform(buildZOrderCommand(1, "backward"))).toEqual({ kind: "noop" });
      expect(session.perform(buildZOrderCommand(1, "toBack"))).toEqual({ kind: "noop" });
      expect(session.perform(buildZOrderCommand(3, "forward"))).toEqual({ kind: "noop" });
      expect(session.perform(buildZOrderCommand(3, "toFront"))).toEqual({ kind: "noop" });

      // Move back box 1 forward once -> [2, 1, 3]
      expect(session.perform(buildZOrderCommand(1, "forward"))).toEqual({
        kind: "applied",
        affected: 1,
      });
      expect(ids()).toEqual([2, 1, 3]);

      // Move box 2 to front -> [1, 3, 2]
      expect(session.perform(buildZOrderCommand(2, "toFront"))).toEqual({
        kind: "applied",
        affected: 2,
      });
      expect(ids()).toEqual([1, 3, 2]);

      // Move box 2 backward once -> [1, 2, 3]
      expect(session.perform(buildZOrderCommand(2, "backward"))).toEqual({
        kind: "applied",
        affected: 2,
      });
      expect(ids()).toEqual([1, 2, 3]);

      // Move front box 3 to back -> [3, 1, 2]
      expect(session.perform(buildZOrderCommand(3, "toBack"))).toEqual({
        kind: "applied",
        affected: 3,
      });
      expect(ids()).toEqual([3, 1, 2]);
    } finally {
      session.free();
    }
  });
});
