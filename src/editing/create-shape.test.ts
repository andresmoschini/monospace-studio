import { MonospaceSession } from "monospace-wasm";
import { describe, expect, it } from "vitest";
import type { DescriptionBoxShape, DescriptionShape } from "../session/diagram-session.ts";
import {
  buildAttachedConnector,
  buildCenteredBox,
  buildDuplicateShape,
  canDuplicateShape,
} from "./create-shape.ts";

function box(id: number, x: number, y: number, width = 10, height = 3): DescriptionBoxShape {
  return {
    kind: "box",
    id,
    at: { x, y },
    size: { width, height },
    stroke: "light",
    text: `Box ${String(id)}`,
  };
}

describe("manual shape creation helpers (spec 0025)", () => {
  it("0025-A1: buildCenteredBox places an 11x3 light box labeled Box deterministically at the window center, clamped", () => {
    const window = { x: 0, y: 0, width: 100, height: 50 };
    const first = buildCenteredBox(window);
    expect(first).toEqual({
      kind: "box",
      at: { x: 44, y: 23 },
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect(buildCenteredBox(window)).toEqual(first);
    expect(buildCenteredBox({ x: 20, y: 10, width: 100, height: 50 })).toMatchObject({
      at: { x: 64, y: 33 },
    });
    expect(buildCenteredBox({ x: 32_760, y: 32_760, width: 100, height: 50 })).toMatchObject({
      at: { x: 32_756, y: 32_764 },
    });
    expect(buildCenteredBox({ x: -20, y: -20, width: 4, height: 2 })).toMatchObject({
      at: { x: 0, y: 0 },
    });
  });

  it("0025-A2: buildAttachedConnector picks opposite anchors from center deltas and is accepted by MonospaceSession", () => {
    expect(buildAttachedConnector(box(1, 0, 0), box(2, 30, 0))).toEqual({
      kind: "connector",
      from: {
        at: { kind: "reference", shape: 1, anchor: "right" },
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "reference", shape: 2, anchor: "left" },
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    });
    expect(buildAttachedConnector(box(1, 30, 0), box(2, 0, 0))).toMatchObject({
      from: { at: { anchor: "left" } },
      to: { at: { anchor: "right" } },
    });
    expect(buildAttachedConnector(box(1, 0, 0), box(2, 0, 12))).toMatchObject({
      from: { at: { anchor: "bottom" } },
      to: { at: { anchor: "top" } },
    });
    expect(buildAttachedConnector(box(1, 0, 12), box(2, 0, 0))).toMatchObject({
      from: { at: { anchor: "top" } },
      to: { at: { anchor: "bottom" } },
    });
    expect(buildAttachedConnector(box(1, 0, 0), box(2, 10, 10))).toMatchObject({
      from: { at: { anchor: "right" } },
      to: { at: { anchor: "left" } },
    });

    const session = MonospaceSession.open(
      JSON.stringify({
        next_id: 3,
        shapes: [box(1, 0, 0, 11, 3), box(2, 20, 0, 11, 3)],
      }),
    );
    try {
      const [first, second] = session.describe().shapes as [
        DescriptionBoxShape,
        DescriptionBoxShape,
      ];
      const connectorId = session.perform({
        kind: "add",
        shape: buildAttachedConnector(first, second),
      });
      expect(connectorId).toBe(3);
      const rendered = session.render({ x: 0, y: 0, width: 35, height: 5 });
      expect(rendered.text).toContain("▶");
    } finally {
      session.free();
    }
  });

  it("0025-A4: canDuplicateShape accepts boxes, lines and point connectors only", () => {
    const pointConnector: DescriptionShape = {
      kind: "connector",
      id: 3,
      from: {
        at: { kind: "point", x: 1, y: 2 },
        leaving: "right",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 10, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    };
    const attachedConnector: DescriptionShape = {
      kind: "connector",
      id: 4,
      from: {
        at: { kind: "reference", shape: 1, anchor: "right" },
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "reference", shape: 2, anchor: "left" },
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    };
    const halfAttachedFromRef: DescriptionShape = {
      kind: "connector",
      id: 6,
      from: {
        at: { kind: "reference", shape: 1, anchor: "right" },
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 20, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    };
    const halfAttachedToRef: DescriptionShape = {
      kind: "connector",
      id: 7,
      from: {
        at: { kind: "point", x: 1, y: 2 },
        leaving: "right",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "reference", shape: 2, anchor: "left" },
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    };
    const line: DescriptionShape = {
      kind: "line",
      id: 5,
      at: { x: 0, y: 10 },
      len: 6,
      orientation: "horizontal",
      stroke: "light",
    };

    expect(canDuplicateShape(box(1, 0, 0))).toBe(true);
    expect(canDuplicateShape(line)).toBe(true);
    expect(canDuplicateShape(pointConnector)).toBe(true);
    expect(canDuplicateShape(attachedConnector)).toBe(false);
    expect(canDuplicateShape(halfAttachedFromRef)).toBe(false);
    expect(canDuplicateShape(halfAttachedToRef)).toBe(false);
  });

  it("0025-A4: buildDuplicateShape strips id, shifts (+2, +1), clamps to 16-bit bounds, and refuses attached connectors", () => {
    expect(buildDuplicateShape(box(1, 0, 0))).toEqual({
      kind: "box",
      at: { x: 2, y: 1 },
      size: { width: 10, height: 3 },
      stroke: "light",
      text: "Box 1",
    });
    expect(
      buildDuplicateShape({
        kind: "line",
        id: 5,
        at: { x: 4, y: 10 },
        len: 6,
        orientation: "horizontal",
        stroke: "light",
      }),
    ).toEqual({
      kind: "line",
      at: { x: 6, y: 11 },
      len: 6,
      orientation: "horizontal",
      stroke: "light",
    });
    expect(buildDuplicateShape(box(1, 32_767, 32_767))).toMatchObject({
      at: { x: 32_767, y: 32_767 },
    });
    expect(buildDuplicateShape(box(1, -32_768, -32_768))).toMatchObject({
      at: { x: -32_766, y: -32_767 },
    });
    expect(
      buildDuplicateShape({
        kind: "connector",
        id: 3,
        from: {
          at: { kind: "point", x: 1, y: 2 },
          leaving: "right",
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 10, y: 2 },
          leaving: "left",
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      }),
    ).toEqual({
      kind: "connector",
      from: {
        at: { kind: "point", x: 3, y: 3 },
        leaving: "right",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 12, y: 3 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    });
    expect(() =>
      buildDuplicateShape({
        kind: "connector",
        id: 4,
        from: {
          at: { kind: "reference", shape: 1, anchor: "right" },
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "reference", shape: 2, anchor: "left" },
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      }),
    ).toThrow("Attached connectors cannot be duplicated");
  });
});
