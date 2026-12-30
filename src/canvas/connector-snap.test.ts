import { describe, expect, it } from "vitest";
import type {
  Anchor,
  Bounds,
  DescriptionEndpoint,
  Direction,
  ResolvedAnchor,
  ShapeGeometry,
} from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import {
  CONNECTOR_SNAP_RADIUS_CELLS,
  buildHangCommand,
  buildSetEndpointPointCommand,
  cellDistanceToBounds,
  connectorHoverForCell,
  leavingVector,
  nearbyAnchors,
  originalEndpointReference,
  planTerminalDrop,
  sameConnectorHover,
  snapTargetForCell,
} from "./connector-snap.ts";

function anchor(name: Anchor, x: number, y: number, leaving: Direction): ResolvedAnchor {
  return { anchor: name, cell: { x, y }, leaving };
}

function boxAnchors(
  left: number,
  top: number,
  width: number,
  height: number,
): [ResolvedAnchor, ResolvedAnchor, ResolvedAnchor, ResolvedAnchor] {
  return [
    anchor("top", left + Math.floor(width / 2), top, "up"),
    anchor("right", left + width - 1, top + Math.floor(height / 2), "right"),
    anchor("bottom", left + Math.floor(width / 2), top + height - 1, "down"),
    anchor("left", left, top + Math.floor(height / 2), "left"),
  ];
}

function boxShape(id: number, bounds: Bounds, overrides?: ResolvedAnchor[]): ShapeGeometry {
  return {
    id,
    kind: "box",
    bounds,
    anchors: (overrides ?? boxAnchors(bounds.x, bounds.y, bounds.width, bounds.height)) as [
      ResolvedAnchor,
      ResolvedAnchor,
      ResolvedAnchor,
      ResolvedAnchor,
    ],
  };
}

function lineShape(
  id: number,
  bounds: Bounds,
  orientation: "horizontal" | "vertical",
): ShapeGeometry {
  return {
    id,
    kind: "line",
    bounds,
    orientation,
    anchors: boxAnchors(bounds.x, bounds.y, bounds.width, bounds.height),
  };
}

const SIGNALS_ENDPOINT: DescriptionEndpoint = {
  at: { kind: "reference", shape: 2, anchor: "top" },
  terminal: { kind: "arm" },
};

describe("connector snap (spec 0044)", () => {
  it("0044-A2: maps leaving directions to cell vectors and measures maximum-axis distance to bounds", () => {
    expect(leavingVector("up")).toEqual({ x: 0, y: -1 });
    expect(leavingVector("right")).toEqual({ x: 1, y: 0 });
    expect(leavingVector("down")).toEqual({ x: 0, y: 1 });
    expect(leavingVector("left")).toEqual({ x: -1, y: 0 });
    expect(CONNECTOR_SNAP_RADIUS_CELLS).toBe(3);

    const bounds: Bounds = { x: 2, y: 3, width: 4, height: 2 };
    expect(cellDistanceToBounds({ x: 2, y: 3 }, bounds)).toBe(0);
    expect(cellDistanceToBounds({ x: 5, y: 4 }, bounds)).toBe(0);
    expect(cellDistanceToBounds({ x: 6, y: 4 }, bounds)).toBe(1);
    expect(cellDistanceToBounds({ x: 1, y: 1 }, bounds)).toBe(2);
    expect(cellDistanceToBounds({ x: 8, y: 9 }, bounds)).toBe(5);
    expect(cellDistanceToBounds({ x: 5, y: 8 }, bounds)).toBe(4);
  });

  it("0044-A2: illuminates all four anchors of boxes and lines within 3 cells, excluding far shapes and connectors", () => {
    const geometry = createPictureGeometry([
      boxShape(1, { x: 0, y: 0, width: 6, height: 3 }),
      lineShape(2, { x: 10, y: 0, width: 4, height: 1 }, "horizontal"),
      { id: 3, kind: "connector", from: null, to: null },
    ]);

    const nearBoxOnly = nearbyAnchors(geometry, { x: 6, y: 1 });
    expect(nearBoxOnly).toHaveLength(4);
    expect(nearBoxOnly.every((entry) => entry.targetId === 1)).toBe(true);
    expect(nearBoxOnly.map((entry) => entry.anchor)).toEqual(["top", "right", "bottom", "left"]);

    // Distance to line bounds [10..13] is 3 from x = 7, so both shapes illuminate.
    const nearBoth = nearbyAnchors(geometry, { x: 7, y: 0 });
    expect(new Set(nearBoth.map((entry) => entry.targetId))).toEqual(new Set([1, 2]));
    expect(nearBoth).toHaveLength(8);

    // Distance to line bounds is 4 from x = 6 and to the box is 0; connectors never light.
    const outside = nearbyAnchors(geometry, { x: 6, y: 8 });
    expect(outside).toHaveLength(0);
    const connectorCell = nearbyAnchors(geometry, { x: 0, y: 0 });
    expect(connectorCell.some((entry) => entry.targetId === 3)).toBe(false);
  });

  it("0044-A3: snaps on anchor.cell and anchor.cell + leaving, preferring exact matches", () => {
    const geometry = createPictureGeometry([boxShape(1, { x: 0, y: 0, width: 5, height: 3 })]);
    // Anchors: top (2,0) up, right (4,1) right, bottom (2,2) down, left (0,1) left.
    expect(snapTargetForCell(geometry, { x: 2, y: 0 })).toEqual({
      targetId: 1,
      anchor: "top",
      cell: { x: 2, y: 0 },
      exact: true,
    });
    expect(snapTargetForCell(geometry, { x: 2, y: -1 })).toEqual({
      targetId: 1,
      anchor: "top",
      cell: { x: 2, y: 0 },
      exact: false,
    });
    expect(snapTargetForCell(geometry, { x: 5, y: 1 })?.anchor).toBe("right");
    expect(snapTargetForCell(geometry, { x: 2, y: 3 })?.anchor).toBe("bottom");
    expect(snapTargetForCell(geometry, { x: -1, y: 1 })?.anchor).toBe("left");
    expect(snapTargetForCell(geometry, { x: 2, y: 1 })).toBeNull();
    expect(snapTargetForCell(geometry, { x: 20, y: 20 })).toBeNull();
  });

  it("0044-A3: breaks ties by higher Z-order and then canonical top > right > bottom > left", () => {
    // Identical anchor cells: higher Z-order (shape 2) wins.
    const sameCell = createPictureGeometry([
      boxShape(1, { x: 4, y: 4, width: 1, height: 1 }, [
        anchor("top", 5, 5, "up"),
        anchor("right", 5, 5, "right"),
        anchor("bottom", 5, 5, "down"),
        anchor("left", 5, 5, "left"),
      ]),
      boxShape(2, { x: 4, y: 4, width: 1, height: 1 }, [
        anchor("top", 5, 5, "up"),
        anchor("right", 5, 5, "right"),
        anchor("bottom", 5, 5, "down"),
        anchor("left", 5, 5, "left"),
      ]),
    ]);
    expect(snapTargetForCell(sameCell, { x: 5, y: 5 })).toMatchObject({
      targetId: 2,
      anchor: "top",
      exact: true,
    });

    // Exact match on a lower-Z shape beats an adjacent match on a higher-Z shape.
    const exactBeatsAdjacent = createPictureGeometry([
      boxShape(1, { x: 4, y: 4, width: 1, height: 1 }, [
        anchor("left", 5, 5, "left"),
        anchor("bottom", 5, 5, "down"),
        anchor("right", 5, 5, "right"),
        anchor("top", 5, 5, "up"),
      ]),
      boxShape(2, { x: 5, y: 6, width: 1, height: 1 }, [
        anchor("top", 5, 6, "up"),
        anchor("right", 40, 40, "right"),
        anchor("bottom", 50, 50, "down"),
        anchor("left", 60, 60, "left"),
      ]),
    ]);
    expect(snapTargetForCell(exactBeatsAdjacent, { x: 5, y: 5 })).toMatchObject({
      targetId: 1,
      anchor: "top",
      exact: true,
    });

    // Two adjacent matches: the higher-Z shape wins.
    const adjacentTieHigherZ = createPictureGeometry([
      boxShape(1, { x: 4, y: 5, width: 1, height: 1 }, [
        anchor("top", 5, 6, "up"),
        anchor("right", 40, 40, "right"),
        anchor("bottom", 50, 50, "down"),
        anchor("left", 60, 60, "left"),
      ]),
      boxShape(2, { x: 4, y: 5, width: 1, height: 1 }, [
        anchor("top", 5, 6, "up"),
        anchor("right", 41, 41, "right"),
        anchor("bottom", 51, 51, "down"),
        anchor("left", 61, 61, "left"),
      ]),
    ]);
    expect(snapTargetForCell(adjacentTieHigherZ, { x: 5, y: 5 })).toMatchObject({
      targetId: 2,
      anchor: "top",
      exact: false,
    });

    // Adjacent tie within one shape: top beats right.
    const orderTie = createPictureGeometry([
      boxShape(1, { x: 0, y: 0, width: 10, height: 10 }, [
        anchor("top", 5, 5, "up"),
        anchor("right", 4, 4, "right"),
        anchor("bottom", 50, 50, "down"),
        anchor("left", 60, 60, "left"),
      ]),
    ]);
    expect(snapTargetForCell(orderTie, { x: 5, y: 4 })).toMatchObject({
      targetId: 1,
      anchor: "top",
      exact: false,
    });
  });

  it("0044-A2 0044-A3: ignores connectors as snap targets", () => {
    const geometry = createPictureGeometry([
      { id: 1, kind: "connector", from: null, to: null },
      boxShape(2, { x: 0, y: 0, width: 4, height: 3 }),
    ]);
    expect(nearbyAnchors(geometry, { x: 0, y: 0 }).every((entry) => entry.targetId === 2)).toBe(
      true,
    );
    expect(snapTargetForCell(geometry, { x: 2, y: 0 })).toMatchObject({
      targetId: 2,
      anchor: "top",
    });
  });

  it("0044-A4: reads original endpoint references and ignores free points", () => {
    expect(originalEndpointReference(SIGNALS_ENDPOINT)).toEqual({ target: 2, anchor: "top" });
    expect(
      originalEndpointReference({
        at: { kind: "point", x: 3, y: 4 },
        leaving: "left",
        terminal: { kind: "arm" },
      }),
    ).toBeNull();
    expect(originalEndpointReference(null)).toBeNull();
    expect(originalEndpointReference(undefined)).toBeNull();
  });

  it("0044-A5 0044-A6: builds hang and setEndpointPoint commands; setEndpointPoint omits leaving", () => {
    expect(buildHangCommand(7, "from", 2, "top")).toEqual({
      kind: "hang",
      id: 7,
      end: "from",
      target: 2,
      anchor: "top",
    });
    const point = buildSetEndpointPointCommand(7, "to", { x: 3, y: 4 });
    expect(point).toEqual({ kind: "setEndpointPoint", id: 7, end: "to", at: { x: 3, y: 4 } });
    expect(point !== null && "leaving" in point).toBe(false);
  });

  it("0044-A4 0044-A5 0044-A6: plans hang for new anchors, protective no-op for the original reference, and free points", () => {
    const geometry = createPictureGeometry([
      boxShape(1, { x: 0, y: 0, width: 5, height: 3 }),
      boxShape(2, { x: 20, y: 0, width: 5, height: 3 }),
    ]);

    // New anchor (shape 2 top at (22, 0)): hang.
    const hangPlan = planTerminalDrop(9, "from", { x: 22, y: 0 }, geometry, {
      target: 1,
      anchor: "top",
    });
    expect(hangPlan).toEqual({
      command: { kind: "hang", id: 9, end: "from", target: 2, anchor: "top" },
      snap: { targetId: 2, anchor: "top", cell: { x: 22, y: 0 }, exact: true },
      noop: false,
    });

    // Same (target, anchor) as the original; no hang so offset/out survive.
    const noopPlan = planTerminalDrop(9, "to", { x: 22, y: -1 }, geometry, {
      target: 2,
      anchor: "top",
    });
    expect(noopPlan).toEqual({
      command: null,
      snap: { targetId: 2, anchor: "top", cell: { x: 22, y: 0 }, exact: false },
      noop: true,
    });

    // Same target but different anchor: still a hang.
    const differentAnchor = planTerminalDrop(9, "from", { x: 24, y: 1 }, geometry, {
      target: 2,
      anchor: "top",
    });
    expect(differentAnchor.command).toEqual({
      kind: "hang",
      id: 9,
      end: "from",
      target: 2,
      anchor: "right",
    });

    // Free space: setEndpointPoint without leaving.
    const freePlan = planTerminalDrop(9, "to", { x: 12, y: 8 }, geometry, null);
    expect(freePlan.snap).toBeNull();
    expect(freePlan.noop).toBe(false);
    expect(freePlan.command).toEqual({
      kind: "setEndpointPoint",
      id: 9,
      end: "to",
      at: { x: 12, y: 8 },
    });
    expect(freePlan.command !== null && "leaving" in freePlan.command).toBe(false);
  });
});

describe("connector hover preview (spec 0047)", () => {
  const boxes = [
    boxShape(1, { x: 0, y: 0, width: 5, height: 3 }),
    boxShape(2, { x: 10, y: 0, width: 5, height: 3 }),
    { id: 3, kind: "connector" as const, from: null, to: null },
  ];

  it("0047-A1: computes nearby anchors within 3 cells, excludes connectors, and returns null when nothing is near", () => {
    const geometry = createPictureGeometry(boxes);
    expect(connectorHoverForCell(null, { x: 0, y: 0 })).toBeNull();
    expect(connectorHoverForCell(geometry, { x: 20, y: 20 })).toBeNull();

    const hover = connectorHoverForCell(geometry, { x: 4, y: 1 });
    expect(hover?.cell).toEqual({ x: 4, y: 1 });
    expect(hover?.nearby.filter((entry) => entry.targetId === 1)).toHaveLength(4);
    expect(hover?.nearby.some((entry) => entry.targetId === 3)).toBe(false);
    expect(hover?.snap).toEqual({
      targetId: 1,
      anchor: "right",
      cell: { x: 4, y: 1 },
      exact: true,
    });

    // Near a box without touching any anchor cell: nearby rings but no snap target.
    const nearOnly = connectorHoverForCell(geometry, { x: 2, y: 1 });
    expect(nearOnly?.nearby.length).toBe(4);
    expect(nearOnly?.snap).toBeNull();

    // Distance to box 2 is 3 from x = 7, so both boxes' anchors are nearby.
    const both = connectorHoverForCell(geometry, { x: 7, y: 0 });
    expect(new Set(both?.nearby.map((entry) => entry.targetId))).toEqual(new Set([1, 2]));
  });

  it("0047-A1: reuses S2/S3 snap precedence for the winning snap target", () => {
    const overlap = createPictureGeometry([
      boxShape(1, { x: 4, y: 4, width: 1, height: 1 }, [
        anchor("left", 5, 5, "left"),
        anchor("bottom", 5, 5, "down"),
        anchor("right", 5, 5, "right"),
        anchor("top", 5, 5, "up"),
      ]),
      boxShape(2, { x: 4, y: 4, width: 1, height: 1 }, [
        anchor("top", 5, 5, "up"),
        anchor("right", 5, 5, "right"),
        anchor("bottom", 5, 5, "down"),
        anchor("left", 5, 5, "left"),
      ]),
    ]);
    expect(connectorHoverForCell(overlap, { x: 5, y: 5 })?.snap).toMatchObject({
      targetId: 2,
      anchor: "top",
      exact: true,
    });

    const exactBeatsAdjacent = createPictureGeometry([
      boxShape(1, { x: 4, y: 4, width: 1, height: 1 }, [
        anchor("top", 5, 5, "up"),
        anchor("right", 40, 40, "right"),
        anchor("bottom", 50, 50, "down"),
        anchor("left", 60, 60, "left"),
      ]),
      boxShape(2, { x: 5, y: 6, width: 1, height: 1 }, [
        anchor("top", 5, 6, "up"),
        anchor("right", 41, 41, "right"),
        anchor("bottom", 51, 51, "down"),
        anchor("left", 61, 61, "left"),
      ]),
    ]);
    expect(connectorHoverForCell(exactBeatsAdjacent, { x: 5, y: 5 })?.snap).toMatchObject({
      targetId: 1,
      anchor: "top",
      exact: true,
    });
  });

  it("0047-A1: sameConnectorHover detects equivalent hover results without comparing cell identity", () => {
    const geometry = createPictureGeometry(boxes);
    const a = connectorHoverForCell(geometry, { x: 4, y: 1 });
    const b = connectorHoverForCell(geometry, { x: 4, y: 1 });
    expect(a).not.toBeNull();
    expect(sameConnectorHover(a, b)).toBe(true);
    expect(sameConnectorHover(null, null)).toBe(true);
    expect(sameConnectorHover(a, null)).toBe(false);
    expect(sameConnectorHover(null, a)).toBe(false);

    // Same anchor set and snap, different hover cell: still equivalent for rendering.
    const movedCell = a === null ? null : { ...a, cell: { x: 4, y: 2 } };
    expect(sameConnectorHover(a, movedCell)).toBe(true);

    // Different snap target.
    const otherSnap = connectorHoverForCell(geometry, { x: 2, y: -1 });
    expect(sameConnectorHover(a, otherSnap)).toBe(false);

    // Different nearby anchor set.
    const otherNearby = connectorHoverForCell(geometry, { x: 10, y: 1 });
    expect(sameConnectorHover(a, otherNearby)).toBe(false);
    const fewerNearby = a === null ? null : { ...a, nearby: a.nearby.slice(0, 1) };
    expect(sameConnectorHover(a, fewerNearby)).toBe(false);
  });

  it("0047-A1: sameConnectorHover treats a null snap and null nearby consistently", () => {
    const base = connectorHoverForCell(createPictureGeometry(boxes), { x: 2, y: 1 });
    expect(base?.snap).toBeNull();
    expect(sameConnectorHover(base, base)).toBe(true);
    const withSnap = {
      cell: { x: 2, y: 1 },
      nearby: base?.nearby ?? [],
      snap: { targetId: 1, anchor: "top" as const, cell: { x: 2, y: 0 }, exact: true },
    };
    expect(sameConnectorHover(base, withSnap)).toBe(false);
    expect(
      sameConnectorHover(
        { cell: { x: 0, y: 0 }, nearby: [], snap: null },
        { cell: { x: 1, y: 1 }, nearby: [], snap: null },
      ),
    ).toBe(true);
  });
});
