import { MonospaceSession } from "monospace-wasm";
import { describe, expect, it } from "vitest";
import type {
  DescriptionBoxShape,
  DescriptionConnectorShape,
  DescriptionShape,
} from "../session/diagram-session.ts";
import {
  LINE_LEN,
  buildAnchoredBox,
  buildAttachedConnector,
  buildCenteredBox,
  buildCenteredLine,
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

const POINT_CONNECTOR: DescriptionConnectorShape = {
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

const ATTACHED_CONNECTOR: DescriptionConnectorShape = {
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

const HALF_ATTACHED_FROM_REF: DescriptionConnectorShape = {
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

const HALF_ATTACHED_TO_REF: DescriptionConnectorShape = {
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

  it("0037-A1: buildCenteredLine places a vertical light line of length 5 centered in the viewport, supporting negative origins and 16-bit bounds", () => {
    const window = { x: 0, y: 0, width: 100, height: 50 };
    const first = buildCenteredLine(window);
    expect(first).toEqual({
      kind: "line",
      at: { x: 49, y: 22 },
      len: LINE_LEN,
      orientation: "vertical",
      stroke: "light",
    });
    expect(LINE_LEN).toBe(5);
    expect(buildCenteredLine(window)).toEqual(first);
    expect(buildCenteredLine({ x: 20, y: 10, width: 100, height: 50 })).toMatchObject({
      at: { x: 69, y: 32 },
    });
    expect(buildCenteredLine({ x: -50, y: -30, width: 100, height: 50 })).toMatchObject({
      at: { x: -1, y: -8 },
    });
    expect(buildCenteredLine({ x: 32_760, y: 32_760, width: 100, height: 50 })).toMatchObject({
      at: { x: 32_767, y: 32_762 },
    });
    expect(buildCenteredLine({ x: -32_768, y: -32_768, width: 1, height: 1 })).toMatchObject({
      at: { x: -32_768, y: -32_768 },
    });

    const session = MonospaceSession.open(JSON.stringify({ next_id: 1, shapes: [] }));
    try {
      const result = session.perform({
        kind: "add",
        shape: buildCenteredLine({ x: -10, y: -10, width: 20, height: 20 }),
      });
      expect(result).toEqual({ kind: "applied", affected: 1 });
      expect(session.describe().shapes).toEqual([
        {
          kind: "line",
          id: 1,
          at: { x: -1, y: -3 },
          len: 5,
          orientation: "vertical",
          stroke: "light",
        },
      ]);
    } finally {
      session.free();
    }
  });

  it("0034-A1: buildAnchoredBox places an 11x3 light box one empty row below the selected box, clamped and flipped above at the lower bound", () => {
    expect(buildAnchoredBox(box(1, 4, 6, 11, 3))).toEqual({
      kind: "box",
      at: { x: 4, y: 10 },
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect(buildAnchoredBox(box(1, -3, -10, 5, 4))).toMatchObject({
      at: { x: -3, y: -5 },
    });
    expect(buildAnchoredBox(box(1, 32_760, 6))).toMatchObject({
      at: { x: 32_756, y: 10 },
    });
    expect(buildAnchoredBox(box(1, 5, 32_765))).toMatchObject({
      at: { x: 5, y: 32_761 },
    });
    // When a box spans so tall that neither below nor above fits in signed 16-bit bounds, clamp to the upper coordinate bound.
    expect(buildAnchoredBox(box(1, 5, -32_768, 11, 65_535))).toMatchObject({
      at: { x: 5, y: 32_764 },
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
    // Mixed even/odd dimensions use exact half-cell centers without floor tie-break bias.
    expect(buildAttachedConnector(box(1, 0, 0, 10, 3), box(2, 9, 10, 11, 3))).toMatchObject({
      from: { at: { anchor: "bottom" } },
      to: { at: { anchor: "top" } },
    });
    expect(buildAttachedConnector(box(1, 10, 0, 10, 3), box(2, 0, 10, 11, 3))).toMatchObject({
      from: { at: { anchor: "bottom" } },
      to: { at: { anchor: "top" } },
    });
    expect(buildAttachedConnector(box(1, 10, 0, 10, 3), box(2, 20, 10, 11, 3))).toMatchObject({
      from: { at: { anchor: "right" } },
      to: { at: { anchor: "left" } },
    });
    expect(buildAttachedConnector(box(1, 0, 10, 3, 4), box(2, 9, 0, 3, 5))).toMatchObject({
      from: { at: { anchor: "top" } },
      to: { at: { anchor: "bottom" } },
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
      const result = session.perform({
        kind: "add",
        shape: buildAttachedConnector(first, second),
      });
      expect(result).toEqual({ kind: "applied", affected: 3 });
      const rendered = session.render({ x: 0, y: 0, width: 35, height: 5 });
      expect(rendered.text).toContain("▶");
    } finally {
      session.free();
    }
  });

  it("0025-A4: canDuplicateShape accepts boxes, lines and point connectors only", () => {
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
    expect(canDuplicateShape(POINT_CONNECTOR)).toBe(true);
    expect(canDuplicateShape(ATTACHED_CONNECTOR)).toBe(false);
    expect(canDuplicateShape(HALF_ATTACHED_FROM_REF)).toBe(false);
    expect(canDuplicateShape(HALF_ATTACHED_TO_REF)).toBe(false);
  });

  it("0025-A4: buildDuplicateShape strips id, shifts (+2, +1), clamps to 16-bit bounds, deep-copies nested fields, and refuses attached connectors", () => {
    const filledBox: DescriptionBoxShape = {
      kind: "box",
      id: 9,
      at: { x: 1, y: 2 },
      size: { width: 8, height: 4 },
      stroke: "double",
      fill: ".",
    };
    const duplicatedFilledBox = buildDuplicateShape(filledBox);
    expect(duplicatedFilledBox).toEqual({
      kind: "box",
      at: { x: 3, y: 3 },
      size: { width: 8, height: 4 },
      stroke: "double",
      fill: ".",
    });
    expect("text" in duplicatedFilledBox).toBe(false);
    if (duplicatedFilledBox.kind !== "box") {
      throw new Error("expected duplicated box");
    }
    expect(duplicatedFilledBox.at).not.toBe(filledBox.at);
    expect(duplicatedFilledBox.size).not.toBe(filledBox.size);
    duplicatedFilledBox.size.width = 99;
    expect(filledBox.size.width).toBe(8);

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

    const duplicatedConnector = buildDuplicateShape(POINT_CONNECTOR);
    expect(duplicatedConnector).toEqual({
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
    if (duplicatedConnector.kind !== "connector") {
      throw new Error("expected duplicated connector");
    }
    expect(duplicatedConnector.from).not.toBe(POINT_CONNECTOR.from);
    expect(duplicatedConnector.from.at).not.toBe(POINT_CONNECTOR.from.at);
    expect(duplicatedConnector.from.terminal).not.toBe(POINT_CONNECTOR.from.terminal);
    expect(duplicatedConnector.to).not.toBe(POINT_CONNECTOR.to);
    expect(duplicatedConnector.to.at).not.toBe(POINT_CONNECTOR.to.at);
    expect(duplicatedConnector.to.terminal).not.toBe(POINT_CONNECTOR.to.terminal);
    (duplicatedConnector.to.terminal as { style: string }).style = "open";
    expect(POINT_CONNECTOR.to.terminal).toEqual({ kind: "symbol", style: "solid" });

    for (const ineligible of [ATTACHED_CONNECTOR, HALF_ATTACHED_FROM_REF, HALF_ATTACHED_TO_REF]) {
      expect(() => buildDuplicateShape(ineligible)).toThrow(
        "Attached connectors cannot be duplicated",
      );
    }
  });
});
