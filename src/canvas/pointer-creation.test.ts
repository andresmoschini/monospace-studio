import { describe, expect, it } from "vitest";
import type { ResolvedAnchor, ShapeGeometry } from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import {
  buildConnectorCreationPlan,
  buildDefaultBox,
  buildDefaultLine,
  buildDraggedBox,
  buildDraggedLine,
  buildDraggedLineSpan,
  connectorCreationInvalidReason,
  formatBoxCreationBadge,
  formatConnectorCreationBadge,
  formatLineCreationBadge,
} from "./pointer-creation.ts";

const ANCHOR_SHAPES: readonly ShapeGeometry[] = [
  {
    id: 1,
    kind: "box",
    bounds: { x: 0, y: 0, width: 5, height: 3 },
    anchors: [
      { anchor: "top", cell: { x: 2, y: 0 }, leaving: "up" },
      { anchor: "right", cell: { x: 4, y: 1 }, leaving: "right" },
      { anchor: "bottom", cell: { x: 2, y: 2 }, leaving: "down" },
      { anchor: "left", cell: { x: 0, y: 1 }, leaving: "left" },
    ] as [ResolvedAnchor, ResolvedAnchor, ResolvedAnchor, ResolvedAnchor],
  },
  {
    id: 2,
    kind: "box",
    bounds: { x: 12, y: 0, width: 5, height: 3 },
    anchors: [
      { anchor: "top", cell: { x: 14, y: 0 }, leaving: "up" },
      { anchor: "right", cell: { x: 16, y: 1 }, leaving: "right" },
      { anchor: "bottom", cell: { x: 14, y: 2 }, leaving: "down" },
      { anchor: "left", cell: { x: 12, y: 1 }, leaving: "left" },
    ] as [ResolvedAnchor, ResolvedAnchor, ResolvedAnchor, ResolvedAnchor],
  },
];
const GEOMETRY = createPictureGeometry(ANCHOR_SHAPES);

it("distinguishes same-anchor creation from session preview refusals", () => {
  const origin = { x: 4, y: 1 };
  const sameAnchor = buildConnectorCreationPlan(GEOMETRY, origin, { x: 5, y: 1 });
  const otherAnchor = buildConnectorCreationPlan(GEOMETRY, origin, { x: 12, y: 1 });
  expect(connectorCreationInvalidReason(sameAnchor)).toBe("Same anchor — pick another target");
  expect(connectorCreationInvalidReason(otherAnchor, " Endpoint blocked ")).toBe(
    "Endpoint blocked",
  );
  expect(connectorCreationInvalidReason(otherAnchor)).toBe(
    "Cannot place connector — pick another target",
  );
  expect(connectorCreationInvalidReason(otherAnchor, "invalid")).toBe(
    "Cannot place connector — pick another target",
  );
});

describe("pointer creation geometry (spec 0045)", () => {
  it("builds dragged boxes in all four quadrants with 2x2 minimum and clamped bounds", () => {
    expect(buildDraggedBox({ x: 5, y: 5 }, { x: 8, y: 7 })).toEqual({
      kind: "box",
      at: { x: 5, y: 5 },
      size: { width: 4, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect(buildDraggedBox({ x: 5, y: 5 }, { x: 2, y: 2 })).toMatchObject({
      at: { x: 2, y: 2 },
      size: { width: 4, height: 4 },
    });
    expect(buildDraggedBox({ x: 5, y: 5 }, { x: 8, y: 2 })).toMatchObject({
      at: { x: 5, y: 2 },
      size: { width: 4, height: 4 },
    });
    expect(buildDraggedBox({ x: 5, y: 5 }, { x: 2, y: 8 })).toMatchObject({
      at: { x: 2, y: 5 },
      size: { width: 4, height: 4 },
    });
    expect(buildDraggedBox({ x: 5, y: 5 }, { x: 5, y: 5 })).toMatchObject({
      at: { x: 5, y: 5 },
      size: { width: 2, height: 2 },
    });
    expect(buildDraggedBox({ x: 5, y: 5 }, { x: 6, y: 5 })).toMatchObject({
      at: { x: 5, y: 5 },
      size: { width: 2, height: 2 },
    });
    expect(buildDraggedBox({ x: 32_767, y: 32_767 }, { x: 32_767, y: 32_767 })).toMatchObject({
      at: { x: 32_766, y: 32_766 },
      size: { width: 2, height: 2 },
    });
    expect(buildDraggedBox({ x: -32_768, y: -32_768 }, { x: 32_767, y: 32_767 })).toMatchObject({
      at: { x: -32_768, y: -32_768 },
      size: { width: 65_535, height: 65_535 },
    });
  });

  it("builds default boxes anchored at the clicked cell, clamped to i16", () => {
    expect(buildDefaultBox({ x: 4, y: 7 })).toEqual({
      kind: "box",
      at: { x: 4, y: 7 },
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect(buildDefaultBox({ x: 32_767, y: 32_767 })).toMatchObject({
      at: { x: 32_757, y: 32_765 },
    });
    expect(buildDefaultBox({ x: -40_000, y: -40_000 })).toMatchObject({
      at: { x: -32_768, y: -32_768 },
    });
  });

  it("builds dragged lines along the dominant axis with reverse drags and minimum length 1", () => {
    expect(buildDraggedLine({ x: 10, y: 5 }, { x: 4, y: 6 })).toEqual({
      kind: "line",
      at: { x: 4, y: 5 },
      len: 7,
      orientation: "horizontal",
      stroke: "light",
    });
    expect(buildDraggedLine({ x: 10, y: 5 }, { x: 11, y: 12 })).toEqual({
      kind: "line",
      at: { x: 10, y: 5 },
      len: 8,
      orientation: "vertical",
      stroke: "light",
    });
    expect(buildDraggedLine({ x: 10, y: 5 }, { x: 10, y: 5 })).toEqual({
      kind: "line",
      at: { x: 10, y: 5 },
      len: 1,
      orientation: "horizontal",
      stroke: "light",
    });
    expect(buildDraggedLine({ x: 10, y: 5 }, { x: 10, y: 1 })).toMatchObject({
      at: { x: 10, y: 1 },
      len: 5,
      orientation: "vertical",
    });
    expect(buildDraggedLine({ x: 32_767, y: 0 }, { x: 0, y: 0 })).toMatchObject({
      at: { x: 0, y: 0 },
      len: 32_768,
    });
  });

  it("builds default vertical lines of length 5 clamped to i16", () => {
    expect(buildDefaultLine({ x: -4, y: 12 })).toEqual({
      kind: "line",
      at: { x: -4, y: 12 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    });
    expect(buildDefaultLine({ x: 32_767, y: 32_767 })).toMatchObject({
      at: { x: 32_767, y: 32_763 },
      len: 5,
    });
    expect(buildDefaultLine({ x: -32_768, y: -32_768 })).toMatchObject({
      at: { x: -32_768, y: -32_768 },
    });
  });

  it("resolves connector endpoints with snap targets and inferred leaving directions", () => {
    const freeRight = buildConnectorCreationPlan(null, { x: 0, y: 0 }, { x: 5, y: 1 });
    expect(freeRight.shape).toEqual({
      kind: "connector",
      from: {
        at: { kind: "point", x: 0, y: 0 },
        leaving: "right",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 5, y: 1 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    });
    expect(freeRight.invalid).toBe(false);

    const freeUp = buildConnectorCreationPlan(null, { x: 5, y: 10 }, { x: 4, y: 1 });
    expect(freeUp.shape).toMatchObject({
      from: { leaving: "up" },
      to: { leaving: "down" },
    });

    const snapped = buildConnectorCreationPlan(GEOMETRY, { x: 4, y: 1 }, { x: 12, y: 1 });
    expect(snapped.shape).toEqual({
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
    expect(snapped.fromSnap).toMatchObject({ targetId: 1, anchor: "right", exact: true });
    expect(snapped.toSnap).toMatchObject({ targetId: 2, anchor: "left", exact: true });
    expect(snapped.nearby.length).toBeGreaterThan(0);

    const mixed = buildConnectorCreationPlan(GEOMETRY, { x: 4, y: 1 }, { x: 10, y: 6 });
    expect(mixed.shape).toMatchObject({
      from: { at: { kind: "reference", shape: 1, anchor: "right" } },
      to: {
        at: { kind: "point", x: 10, y: 6 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
    });
    expect("leaving" in mixed.shape.from).toBe(false);

    const same = buildConnectorCreationPlan(GEOMETRY, { x: 4, y: 1 }, { x: 4, y: 1 });
    expect(same.invalid).toBe(true);
  });

  it("0045-A6: infers leaving directions from snapped anchor cells instead of raw pointer cells", () => {
    const snappedFrom = buildConnectorCreationPlan(GEOMETRY, { x: 5, y: 1 }, { x: 6, y: 3 });
    expect(snappedFrom.shape).toEqual({
      kind: "connector",
      from: {
        at: { kind: "reference", shape: 1, anchor: "right" },
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 6, y: 3 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    });

    const snappedTo = buildConnectorCreationPlan(GEOMETRY, { x: 6, y: 3 }, { x: 5, y: 1 });
    expect(snappedTo.shape).toEqual({
      kind: "connector",
      from: {
        at: { kind: "point", x: 6, y: 3 },
        leaving: "left",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "reference", shape: 1, anchor: "right" },
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    });
  });

  it("0045-A6: exposes point and reference contracts on connector creation plans", () => {
    const free = buildConnectorCreationPlan(null, { x: 0, y: 0 }, { x: 5, y: 1 });
    expect(free.from).toEqual({ kind: "point", cell: { x: 0, y: 0 }, leaving: "right" });
    expect(free.to).toEqual({ kind: "point", cell: { x: 5, y: 1 }, leaving: "left" });

    const snapped = buildConnectorCreationPlan(GEOMETRY, { x: 4, y: 1 }, { x: 12, y: 1 });
    expect(snapped.from).toEqual({
      kind: "reference",
      shape: 1,
      anchor: "right",
      cell: { x: 4, y: 1 },
    });
    expect(snapped.to).toEqual({
      kind: "reference",
      shape: 2,
      anchor: "left",
      cell: { x: 12, y: 1 },
    });
  });

  it("0045-A5 0045-A6: handles a free from endpoint with a snapped to endpoint", () => {
    const plan = buildConnectorCreationPlan(GEOMETRY, { x: 6, y: 3 }, { x: 12, y: 1 });
    expect(plan.invalid).toBe(false);
    expect(plan.fromSnap).toBeNull();
    expect(plan.toSnap).toMatchObject({ targetId: 2, anchor: "left", exact: true });
    expect(plan.shape).toMatchObject({
      from: {
        at: { kind: "point", x: 6, y: 3 },
        leaving: "right",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "reference", shape: 2, anchor: "left" },
        terminal: { kind: "symbol", style: "solid" },
      },
    });
  });

  it("0045-A5: accepts the same anchor name on two different shapes", () => {
    const plan = buildConnectorCreationPlan(GEOMETRY, { x: 2, y: 0 }, { x: 14, y: 0 });
    expect(plan.invalid).toBe(false);
    expect(plan.fromSnap).toMatchObject({ targetId: 1, anchor: "top" });
    expect(plan.toSnap).toMatchObject({ targetId: 2, anchor: "top" });
    expect(plan.shape).toMatchObject({
      from: { at: { kind: "reference", shape: 1, anchor: "top" } },
      to: { at: { kind: "reference", shape: 2, anchor: "top" } },
    });
  });

  it("formats creation badges", () => {
    expect(formatBoxCreationBadge(buildDraggedBox({ x: 0, y: 0 }, { x: 4, y: 2 }))).toBe("5 × 3");
    expect(formatLineCreationBadge(buildDraggedLine({ x: 0, y: 0 }, { x: 6, y: 0 }))).toBe("len 7");
    expect(
      formatConnectorCreationBadge(
        buildConnectorCreationPlan(GEOMETRY, { x: 4, y: 1 }, { x: 12, y: 1 }),
      ),
    ).toBe("from #1 right → to #2 left");
    expect(
      formatConnectorCreationBadge(
        buildConnectorCreationPlan(null, { x: 0, y: 0 }, { x: 5, y: 1 }),
      ),
    ).toBe("from (0, 0) → to (5, 1)");
  });
});

describe("shared line-span geometry (spec 0048)", () => {
  it("0048-A1: matches buildDraggedLine for dominant-axis spans, reverse drags, and length 1", () => {
    const pairs: [{ x: number; y: number }, { x: number; y: number }][] = [
      [
        { x: 10, y: 5 },
        { x: 4, y: 6 },
      ],
      [
        { x: 10, y: 5 },
        { x: 11, y: 12 },
      ],
      [
        { x: 10, y: 5 },
        { x: 10, y: 5 },
      ],
      [
        { x: 10, y: 5 },
        { x: 10, y: 1 },
      ],
      [
        { x: 10, y: 5 },
        { x: 5, y: 8 },
      ],
    ];
    for (const [pivot, current] of pairs) {
      const span = buildDraggedLineSpan(pivot, current);
      const shape = buildDraggedLine(pivot, current);
      expect(span).toEqual({
        at: shape.at,
        len: shape.len,
        orientation: shape.orientation,
      });
    }
    expect(buildDraggedLineSpan({ x: 10, y: 5 }, { x: 11, y: 12 })).toMatchObject({
      at: { x: 10, y: 5 },
      len: 8,
      orientation: "vertical",
    });
    expect(buildDraggedLineSpan({ x: 10, y: 5 }, { x: 5, y: 8 })).toMatchObject({
      at: { x: 5, y: 5 },
      len: 6,
      orientation: "horizontal",
    });
  });

  it("0048-A1: preserves zeroDeltaOrientation at the pivot and clamps to i16/u16 with len >= 1", () => {
    expect(buildDraggedLineSpan({ x: 4, y: 7 }, { x: 4, y: 7 })).toEqual({
      at: { x: 4, y: 7 },
      len: 1,
      orientation: "horizontal",
    });
    expect(buildDraggedLineSpan({ x: 4, y: 7 }, { x: 4, y: 7 }, "vertical")).toEqual({
      at: { x: 4, y: 7 },
      len: 1,
      orientation: "vertical",
    });
    // Off-axis zero delta still picks the default horizontal orientation.
    expect(buildDraggedLineSpan({ x: 4, y: 7 }, { x: 4, y: 7 }, "horizontal")).toEqual({
      at: { x: 4, y: 7 },
      len: 1,
      orientation: "horizontal",
    });
    expect(buildDraggedLineSpan({ x: 32_767, y: 0 }, { x: 0, y: 0 })).toMatchObject({
      at: { x: 0, y: 0 },
      len: 32_768,
      orientation: "horizontal",
    });
    expect(buildDraggedLineSpan({ x: 0, y: 0 }, { x: -40_000, y: 0 })).toMatchObject({
      at: { x: -32_768, y: 0 },
      len: 32_769,
      orientation: "horizontal",
    });
  });
});
