import { describe, expect, it } from "vitest";
import { createPictureGeometry } from "./picture-geometry.ts";

type InputShapes = Parameters<typeof createPictureGeometry>[0];
type TestShapeGeometry = InputShapes[number];

function sampleAnchors(
  x: number,
  y: number,
  width: number,
  height: number,
): Extract<TestShapeGeometry, { kind: "box" }>["anchors"] {
  return [
    { anchor: "top", cell: { x: x + Math.floor(width / 2), y }, leaving: "up" },
    {
      anchor: "right",
      cell: { x: x + width - 1, y: y + Math.floor(height / 2) },
      leaving: "right",
    },
    {
      anchor: "bottom",
      cell: { x: x + Math.floor(width / 2), y: y + height - 1 },
      leaving: "down",
    },
    { anchor: "left", cell: { x, y: y + Math.floor(height / 2) }, leaving: "left" },
  ];
}

describe("PictureGeometry", () => {
  it("0041-A2: preserves back-to-front drawing order and supports O(1) lookup by id", () => {
    const boxBack: TestShapeGeometry = {
      id: 10,
      kind: "box",
      bounds: { x: 0, y: 0, width: 6, height: 3 },
      anchors: sampleAnchors(0, 0, 6, 3),
    };
    const lineMid: TestShapeGeometry = {
      id: 2,
      kind: "line",
      bounds: { x: 8, y: 1, width: 5, height: 1 },
      orientation: "horizontal",
      anchors: sampleAnchors(8, 1, 5, 1),
    };
    const connectorFront: TestShapeGeometry = {
      id: 7,
      kind: "connector",
      from: { terminalCell: { x: 6, y: 1 }, anchorCell: { x: 5, y: 1 }, leaving: "right" },
      to: { terminalCell: { x: 8, y: 1 }, anchorCell: null, leaving: "left" },
    };

    const input: TestShapeGeometry[] = [boxBack, lineMid, connectorFront];
    const geometry = createPictureGeometry(input);

    // Mutating the source array after construction does not affect the snapshot.
    input.pop();

    expect(geometry.size).toBe(3);
    expect(geometry.all().map((shape) => shape.id)).toEqual([10, 2, 7]);
    expect(geometry.has(10)).toBe(true);
    expect(geometry.has(2)).toBe(true);
    expect(geometry.has(7)).toBe(true);
    expect(geometry.has(99)).toBe(false);
    expect(geometry.get(2)).toEqual(lineMid);
    expect(geometry.get(99)).toBeUndefined();
  });

  it("0041-A2: computes boundsOf for boxes, lines, connectors (2/1/0 resolved ends), and unknown ids", () => {
    const shapes: TestShapeGeometry[] = [
      {
        id: 1,
        kind: "box",
        bounds: { x: -4, y: 2, width: 8, height: 4 },
        anchors: sampleAnchors(-4, 2, 8, 4),
      },
      {
        id: 2,
        kind: "line",
        bounds: { x: 3, y: -5, width: 1, height: 6 },
        orientation: "vertical",
        anchors: sampleAnchors(3, -5, 1, 6),
      },
      {
        id: 3,
        kind: "connector",
        from: { terminalCell: { x: 5, y: 4 }, anchorCell: { x: 4, y: 4 }, leaving: "right" },
        to: { terminalCell: { x: -2, y: 1 }, anchorCell: null, leaving: "up" },
      },
      {
        id: 4,
        kind: "connector",
        from: { terminalCell: { x: 7, y: -3 }, anchorCell: null, leaving: "right" },
        to: null,
      },
      {
        id: 5,
        kind: "connector",
        from: null,
        to: { terminalCell: { x: -1, y: 9 }, anchorCell: { x: -2, y: 9 }, leaving: "left" },
      },
      {
        id: 6,
        kind: "connector",
        from: null,
        to: null,
      },
    ];

    const geometry = createPictureGeometry(shapes);

    expect(geometry.boundsOf(1)).toEqual({ x: -4, y: 2, width: 8, height: 4 });
    expect(geometry.boundsOf(2)).toEqual({ x: 3, y: -5, width: 1, height: 6 });
    expect(geometry.boundsOf(3)).toEqual({ x: -2, y: 1, width: 8, height: 4 });
    expect(geometry.boundsOf(4)).toEqual({ x: 7, y: -3, width: 1, height: 1 });
    expect(geometry.boundsOf(5)).toEqual({ x: -1, y: 9, width: 1, height: 1 });
    expect(geometry.boundsOf(6)).toBeNull();
    expect(geometry.boundsOf(404)).toBeNull();
  });

  it("0041-A2: handles an empty shape list", () => {
    const geometry = createPictureGeometry([]);

    expect(geometry.size).toBe(0);
    expect(geometry.all()).toEqual([]);
    expect(geometry.has(1)).toBe(false);
    expect(geometry.get(1)).toBeUndefined();
    expect(geometry.boundsOf(1)).toBeNull();
  });
});
