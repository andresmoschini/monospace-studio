import { describe, expect, it } from "vitest";
import type {
  Bounds,
  DescriptionConnectorShape,
  ResolvedEndpoint,
  ShapeGeometry,
} from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import { I16_MAX, I16_MIN } from "./camera.ts";
import {
  buildMoveCommand,
  buildResizeCommand,
  clampPointerToStage,
  connectorAnchorRings,
  connectorTerminalHandles,
  formatSignedDeltaBadge,
  formatTerminalBadge,
  hitTestConnectorTerminal,
  formatBoxResizeBadge,
  formatLineResizeBadge,
  formatMoveBadge,
  formatSelectionPill,
  hitTestProjectedHandle,
  linePivotCell,
  normalizeZero,
  placeBadge,
  placeSelectionPill,
  planLineEndpointDrag,
  pointerOverlaySelection,
  projectAnchorGuide,
  projectConnectorTerminal,
  projectResizeHandles,
  projectSnapTargetOutline,
  resizeDeltaFromCommand,
  resizedBounds,
  semanticCursor,
} from "./pointer-overlay.ts";
import type { PointerOverlaySelection } from "./pointer-overlay.ts";

const BOX: Bounds = { x: 10, y: 5, width: 4, height: 3 };
const BOX_SELECTION: PointerOverlaySelection = {
  kind: "box",
  bounds: BOX,
  orientation: null,
};

function horizontalLine(bounds: Bounds): PointerOverlaySelection {
  return { kind: "line", bounds, orientation: "horizontal" };
}

function verticalLine(bounds: Bounds): PointerOverlaySelection {
  return { kind: "line", bounds, orientation: "vertical" };
}

describe("screen-space resize handles", () => {
  const camera = { panX: -80, panY: -60, zoomIndex: 4 };
  const metrics = { charWidth: 10, lineHeight: 20 };

  it("0043-A1 0043-A4 0050-A1: projects constant-size squares over corner cells and at side midpoints", () => {
    const selection = { ...BOX_SELECTION, bounds: { ...BOX, width: 6 } };
    const handles = projectResizeHandles(selection, camera, metrics);
    expect(handles).toEqual([
      { id: "nw", x: 21, y: 46, width: 8, height: 8 },
      { id: "ne", x: 71, y: 46, width: 8, height: 8 },
      { id: "sw", x: 21, y: 86, width: 8, height: 8 },
      { id: "se", x: 71, y: 86, width: 8, height: 8 },
      { id: "n", x: 46, y: 46, width: 8, height: 8 },
      { id: "e", x: 71, y: 66, width: 8, height: 8 },
      { id: "s", x: 46, y: 86, width: 8, height: 8 },
      { id: "w", x: 21, y: 66, width: 8, height: 8 },
    ]);
    for (const { id, x, y } of handles) {
      expect(hitTestProjectedHandle(selection, { x: x + 4, y: y + 4 }, camera, metrics)).toBe(id);
    }
  });

  it("hides each pair independently below, but not at, 48 projected pixels", () => {
    const ids = (charWidth: number, lineHeight: number) =>
      projectResizeHandles(BOX_SELECTION, camera, { charWidth, lineHeight }).map(({ id }) => id);
    expect(ids(10, 20)).toEqual(["nw", "ne", "sw", "se", "e", "w"]);
    expect(ids(7.5, 15)).toEqual(["nw", "ne", "sw", "se"]);
    expect(ids(12, 15)).toEqual(["nw", "ne", "sw", "se", "n", "s"]);
    expect(ids(12, 16)).toEqual(["nw", "ne", "sw", "se", "n", "e", "s", "w"]);
  });

  it("hits the padded square in pixels and ignores the remaining border and body", () => {
    const hit = (x: number, y: number) =>
      hitTestProjectedHandle(BOX_SELECTION, { x, y }, camera, metrics);
    expect(hit(19, 44)).toBe("nw");
    expect(hit(18.99, 44)).toBeNull();
    expect(hit(40, 50)).toBeNull();
    expect(hit(40, 70)).toBeNull();
  });

  it("0043-A1: keeps overlap deterministic and leaves each distinct line end reachable", () => {
    const compact = { charWidth: 5, lineHeight: 5 };
    const box = { ...BOX_SELECTION, bounds: { x: 20, y: 20, width: 2, height: 2 } };
    expect(hitTestProjectedHandle(box, { x: 25, y: 45 }, camera, compact)).toBe("nw");
    const bounds = { x: 20, y: 20, width: 1, height: 1 };
    const center = { x: 22.5, y: 42.5 };
    expect(hitTestProjectedHandle(horizontalLine(bounds), center, camera, compact)).toBe("e");
    expect(hitTestProjectedHandle(verticalLine(bounds), center, camera, compact)).toBe("s");
    const line = horizontalLine({ ...bounds, width: 2 });
    expect(hitTestProjectedHandle(line, center, camera, compact)).toBe("w");
    expect(hitTestProjectedHandle(line, { ...center, x: 27.5 }, camera, compact)).toBe("e");
    expect(hitTestProjectedHandle(line, { ...center, y: 49 }, camera, compact)).toBeNull();
  });
});

describe("connector feedback projection", () => {
  const camera = { panX: -20, panY: 10, zoomIndex: 4 };
  const metrics = { charWidth: 10, lineHeight: 20 };

  it("projects a guide between the two distinct cell centers", () => {
    const ring = {
      end: "from" as const,
      anchorCell: { x: 3, y: 1 },
      terminalCell: { x: 5, y: 2 },
    };
    expect(projectAnchorGuide(ring, camera, metrics)).toEqual({ x1: 15, y1: 40, x2: 35, y2: 60 });
  });

  it("separates labels when terminals share a cell", () => {
    const terminal = { cell: { x: 5, y: 2 }, anchorCell: null, filled: false };
    expect(projectConnectorTerminal({ ...terminal, end: "from" }, camera, metrics)).toEqual({
      center: { x: 35, y: 60 },
      label: { text: "From", x: 43, y: 53 },
    });
    expect(projectConnectorTerminal({ ...terminal, end: "to" }, camera, metrics)).toEqual({
      center: { x: 35, y: 60 },
      label: { text: "To", x: 43, y: 67 },
    });
  });

  it("projects the winning target's bounds, not the snapped cell's bounds", () => {
    const geometry = createPictureGeometry([
      {
        id: 2,
        kind: "line",
        bounds: { x: 3, y: 1, width: 4, height: 1 },
        orientation: "horizontal",
        anchors: [] as never,
      },
    ]);
    const snap = {
      targetId: 2,
      anchor: "right",
      cell: { x: 6, y: 1 },
      leaving: "right",
      exact: false,
    } as const;
    expect(projectSnapTargetOutline(snap, geometry, camera, metrics)).toEqual({
      targetId: 2,
      bounds: { x: 10, y: 30, width: 40, height: 20 },
    });
    expect(projectSnapTargetOutline(null, geometry, camera, metrics)).toBeNull();
    expect(
      projectSnapTargetOutline({ ...snap, targetId: 9 }, geometry, camera, metrics),
    ).toBeNull();
  });

  it("uses terminal cursors without overriding pan or creation tools", () => {
    const hover = {
      activeTool: "select",
      isPanning: false,
      spacePressed: false,
      canMove: true,
      resizeHandle: null,
      terminal: "hover",
    } as const;
    expect(semanticCursor(hover)).toBe("grab");
    expect(semanticCursor({ ...hover, terminal: "drag" })).toBe("grabbing");
    expect(semanticCursor({ ...hover, isPanning: true })).toBe("grabbing");
    expect(semanticCursor({ ...hover, terminal: "drag", spacePressed: true })).toBe("grab");
    expect(semanticCursor({ ...hover, activeTool: "connector" })).toBe("crosshair");
  });
});

describe("selection pill text", () => {
  it("formats box sizes and the active line axis", () => {
    expect(
      formatSelectionPill({ id: 1, kind: "box", bounds: BOX, anchors: [] as never }, null),
    ).toBe("Box #1 · 4×3");
    expect(
      formatSelectionPill(
        { id: 2, kind: "line", bounds: BOX, orientation: "horizontal", anchors: [] as never },
        null,
      ),
    ).toBe("Line #2 · len 4");
    expect(
      formatSelectionPill(
        { id: 2, kind: "line", bounds: BOX, orientation: "vertical", anchors: [] as never },
        null,
      ),
    ).toBe("Line #2 · len 3");
  });

  it("formats two referenced IDs or labels a connector with a free endpoint", () => {
    const shape: ShapeGeometry = { id: 3, kind: "connector", from: null, to: null };
    const attached: DescriptionConnectorShape = {
      id: 3,
      kind: "connector",
      from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
      to: { at: { kind: "reference", shape: 2, anchor: "left" }, terminal: { kind: "arm" } },
      stroke: "light",
    };
    expect(formatSelectionPill(shape, attached)).toBe("Connector #3 · #1 → #2");
    expect(
      formatSelectionPill(shape, {
        ...attached,
        to: { at: { kind: "point", x: 0, y: 0 }, leaving: "left", terminal: { kind: "arm" } },
      }),
    ).toBe("Connector #3 · free");
    expect(formatSelectionPill(shape, null)).toBe("Connector #3 · free");
  });

  it("0050-A4: leaves a gap above the shape, or below when the top of the stage is too close", () => {
    const stage = { width: 400, height: 300 };
    const bounds = { x: 220, y: 80, width: 60, height: 50 };
    expect(placeSelectionPill(bounds, stage)).toEqual({ right: 120, top: 72, above: true });
    expect(placeSelectionPill({ ...bounds, x: 0, y: 0 }, stage)).toEqual({
      left: 8,
      top: 58,
      above: false,
    });
    expect(placeSelectionPill(null, stage)).toEqual({ left: 8, top: 8, above: false });
  });
});

describe("pointer overlay geometry (spec 0043)", () => {
  it("0043-A6: clamps the pointer to the visible stage rectangle, exclusive of the far edge", () => {
    expect(clampPointerToStage({ x: 50, y: 40 }, { width: 100, height: 80 })).toEqual({
      x: 50,
      y: 40,
    });
    const clamped = clampPointerToStage({ x: -10, y: 500 }, { width: 100, height: 80 });
    expect(clamped.x).toBe(0);
    expect(clamped.y).toBeLessThan(80);
    expect(clamped.y).toBeGreaterThan(79.99);
    const far = clampPointerToStage({ x: 100.5, y: 80 }, { width: 100, height: 80 });
    expect(far.x).toBeLessThan(100);
    expect(far.y).toBeLessThan(80);
    expect(clampPointerToStage({ x: Number.NaN, y: Infinity }, { width: 0, height: 0 })).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("0043-A1: selects only boxes and lines, exposing bounds and orientation", () => {
    expect(pointerOverlaySelection(null)).toBeNull();
    expect(
      pointerOverlaySelection({
        id: 1,
        kind: "box",
        bounds: BOX,
        anchors: [] as never,
      }),
    ).toEqual({ kind: "box", bounds: BOX, orientation: null });
    expect(
      pointerOverlaySelection({
        id: 2,
        kind: "line",
        bounds: { x: 1, y: 2, width: 5, height: 1 },
        orientation: "horizontal",
        anchors: [] as never,
      }),
    ).toEqual({
      kind: "line",
      bounds: { x: 1, y: 2, width: 5, height: 1 },
      orientation: "horizontal",
    });
    expect(pointerOverlaySelection({ id: 3, kind: "connector", from: null, to: null })).toBeNull();
  });

  it("0043-A1 0043-A4: falls back to horizontal for a line selection without orientation", () => {
    const bounds: Bounds = { x: 3, y: 2, width: 5, height: 1 };
    const selection: PointerOverlaySelection = { kind: "line", bounds, orientation: null };
    const camera = { panX: 0, panY: 0, zoomIndex: 2 };
    const metrics = { charWidth: 10, lineHeight: 20 };
    expect(projectResizeHandles(selection, camera, metrics)).toEqual([
      { id: "w", x: 31, y: 46, width: 8, height: 8 },
      { id: "e", x: 71, y: 46, width: 8, height: 8 },
    ]);
    expect(hitTestProjectedHandle(selection, { x: 35, y: 50 }, camera, metrics)).toBe("w");
    expect(hitTestProjectedHandle(selection, { x: 75, y: 50 }, camera, metrics)).toBe("e");
    expect(hitTestProjectedHandle(selection, { x: 55, y: 50 }, camera, metrics)).toBeNull();
    expect(buildResizeCommand(4, selection, "e", { dx: 2, dy: 0 })).toEqual({
      kind: "resize",
      id: 4,
      by: { dx: 2, dy: 0 },
    });
  });

  it("0043-A4 0043-A5: emits resize from e/s/se and one batch([move, resize]) from origin-moving edges", () => {
    expect(buildResizeCommand(7, BOX_SELECTION, "e", { dx: 1, dy: 0 })).toEqual({
      kind: "resize",
      id: 7,
      by: { dx: 1, dy: 0 },
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "s", { dx: 0, dy: 2 })).toEqual({
      kind: "resize",
      id: 7,
      by: { dx: 0, dy: 2 },
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "se", { dx: 1, dy: 1 })).toEqual({
      kind: "resize",
      id: 7,
      by: { dx: 1, dy: 1 },
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "w", { dx: -2, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: -2, dy: 0 } },
        { kind: "resize", id: 7, by: { dx: 2, dy: 0 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "n", { dx: 0, dy: -1 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: 0, dy: -1 } },
        { kind: "resize", id: 7, by: { dx: 0, dy: 1 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "nw", { dx: -1, dy: -2 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: -1, dy: -2 } },
        { kind: "resize", id: 7, by: { dx: 1, dy: 2 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "ne", { dx: 2, dy: -1 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: 0, dy: -1 } },
        { kind: "resize", id: 7, by: { dx: 2, dy: 1 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "sw", { dx: -1, dy: 3 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: -1, dy: 0 } },
        { kind: "resize", id: 7, by: { dx: 1, dy: 3 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "nw", { dx: 0, dy: 0 })).toBeNull();
    expect(buildResizeCommand(7, BOX_SELECTION, "e", { dx: -4, dy: 0 })).toEqual({
      kind: "resize",
      id: 7,
      by: { dx: -2, dy: 0 },
    });
  });

  it("0043-A5: clamps box edges against minWidth 2, minHeight 2, and keeps the opposite edge fixed", () => {
    expect(buildResizeCommand(7, BOX_SELECTION, "w", { dx: 10, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: 2, dy: 0 } },
        { kind: "resize", id: 7, by: { dx: -2, dy: 0 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "n", { dx: 0, dy: 9 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: 0, dy: 1 } },
        { kind: "resize", id: 7, by: { dx: 0, dy: -1 } },
      ],
    });
    expect(buildResizeCommand(7, BOX_SELECTION, "sw", { dx: 8, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 7, by: { dx: 2, dy: 0 } },
        { kind: "resize", id: 7, by: { dx: -2, dy: 0 } },
      ],
    });
  });

  it("0043-A5: clamps box and line coordinates to signed/unsigned 16-bit limits and normalizes -0", () => {
    const nearMin: Bounds = { x: I16_MIN + 1, y: I16_MIN + 1, width: 4, height: 4 };
    expect(
      buildResizeCommand(1, { kind: "box", bounds: nearMin, orientation: null }, "nw", {
        dx: -10,
        dy: -10,
      }),
    ).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 1, by: { dx: -1, dy: -1 } },
        { kind: "resize", id: 1, by: { dx: 1, dy: 1 } },
      ],
    });

    const nearMax: Bounds = { x: I16_MAX - 3, y: I16_MAX - 3, width: 4, height: 4 };
    expect(
      buildResizeCommand(1, { kind: "box", bounds: nearMax, orientation: null }, "se", {
        dx: 10,
        dy: 10,
      }),
    ).toBeNull();

    const wide: Bounds = { x: 0, y: 0, width: 4, height: 4 };
    expect(buildResizeCommand(1, BOX_SELECTION, "e", { dx: 1e6, dy: 0 })).toEqual({
      kind: "resize",
      id: 1,
      by: { dx: 32754, dy: 0 },
    });
    const wideLine = horizontalLine({ x: 0, y: 0, width: 2, height: 1 });
    expect(buildResizeCommand(1, wideLine, "e", { dx: 1e6, dy: 0 })).toEqual({
      kind: "resize",
      id: 1,
      by: { dx: 32766, dy: 0 },
    });
    const tinyLine = horizontalLine({ x: 2, y: 0, width: 1, height: 1 });
    // Extreme deltas split into i16-safe steps inside one batch (0048-A2).
    expect(buildResizeCommand(1, tinyLine, "w", { dx: -I16_MAX * 4, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 1, by: { dx: I16_MIN, dy: 0 } },
        { kind: "move", id: 1, by: { dx: -2, dy: 0 } },
        { kind: "resize", id: 1, by: { dx: I16_MAX, dy: 0 } },
        { kind: "resize", id: 1, by: { dx: 3, dy: 0 } },
      ],
    });
    const negativeOriginLine = horizontalLine({ x: -100, y: 0, width: 4, height: 1 });
    expect(buildResizeCommand(1, negativeOriginLine, "e", { dx: 1e6, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "resize", id: 1, by: { dx: I16_MAX, dy: 0 } },
        { kind: "resize", id: 1, by: { dx: 97, dy: 0 } },
      ],
    });
    expect(buildMoveCommand(1, { x: -I16_MAX, y: I16_MAX }, { x: I16_MAX, y: -I16_MAX })).toEqual({
      kind: "move",
      id: 1,
      by: { dx: I16_MAX, dy: I16_MIN },
    });
    expect(wide.width).toBe(4);
    expect(normalizeZero(-0)).toBe(0);
  });

  it("0043-A4 0043-A5 0048-A2: keeps line drags on the same axis minimal with minLen 1 at the pivot", () => {
    const horizontal = horizontalLine({ x: 3, y: 2, width: 5, height: 1 });
    expect(buildResizeCommand(4, horizontal, "e", { dx: 2, dy: 0 })).toEqual({
      kind: "resize",
      id: 4,
      by: { dx: 2, dy: 0 },
    });
    expect(buildResizeCommand(4, horizontal, "e", { dx: -2, dy: 0 })).toEqual({
      kind: "resize",
      id: 4,
      by: { dx: -2, dy: 0 },
    });
    // Dragging an endpoint onto the opposite pivot collapses the line to len 1.
    expect(buildResizeCommand(4, horizontal, "w", { dx: 4, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 4, by: { dx: 4, dy: 0 } },
        { kind: "resize", id: 4, by: { dx: -4, dy: 0 } },
      ],
    });
    expect(buildResizeCommand(4, horizontal, "w", { dx: -2, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 4, by: { dx: -2, dy: 0 } },
        { kind: "resize", id: 4, by: { dx: 2, dy: 0 } },
      ],
    });
    expect(buildResizeCommand(4, horizontal, "n", { dx: 0, dy: 3 })).toBeNull();

    const vertical = verticalLine({ x: 2, y: 4, width: 1, height: 5 });
    expect(buildResizeCommand(5, vertical, "s", { dx: 3, dy: 2 })).toEqual({
      kind: "resize",
      id: 5,
      by: { dx: 0, dy: 2 },
    });
    expect(buildResizeCommand(5, vertical, "n", { dx: 0, dy: -2 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 5, by: { dx: 0, dy: -2 } },
        { kind: "resize", id: 5, by: { dx: 0, dy: 2 } },
      ],
    });
    expect(buildResizeCommand(5, vertical, "e", { dx: 1, dy: 0 })).toBeNull();
  });

  it("0043-A4 0043-A5 0048-A2: cross-axis and reverse line endpoint drags rotate or mirror around the pivot", () => {
    const horizontal = horizontalLine({ x: 3, y: 2, width: 5, height: 1 });
    // Dragging the east endpoint across axes rotates to vertical around the west pivot.
    expect(buildResizeCommand(4, horizontal, "e", { dx: 2, dy: 9 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "rotateLine", id: 4 },
        { kind: "resize", id: 4, by: { dx: 0, dy: 5 } },
      ],
    });
    // Dragging past the pivot flips the line to the other side on the same axis.
    expect(buildResizeCommand(4, horizontal, "e", { dx: -9, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 4, by: { dx: -5, dy: 0 } },
        { kind: "resize", id: 4, by: { dx: 1, dy: 0 } },
      ],
    });
    expect(buildResizeCommand(4, horizontal, "w", { dx: 9, dy: 0 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 4, by: { dx: 4, dy: 0 } },
        { kind: "resize", id: 4, by: { dx: 1, dy: 0 } },
      ],
    });

    const vertical = verticalLine({ x: 2, y: 4, width: 1, height: 5 });
    expect(buildResizeCommand(5, vertical, "s", { dx: 0, dy: -9 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 5, by: { dx: 0, dy: -5 } },
        { kind: "resize", id: 5, by: { dx: 0, dy: 1 } },
      ],
    });
    expect(buildResizeCommand(5, vertical, "n", { dx: 0, dy: 9 })).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 5, by: { dx: 0, dy: 4 } },
        { kind: "resize", id: 5, by: { dx: 0, dy: 1 } },
      ],
    });
  });

  it("0043-A2: builds move commands from start and target cells and returns null for zero delta", () => {
    expect(buildMoveCommand(6, { x: 2, y: 3 }, { x: 2, y: 3 })).toBeNull();
    expect(buildMoveCommand(6, { x: 2, y: 3 }, { x: 5, y: 1 })).toEqual({
      kind: "move",
      id: 6,
      by: { dx: 3, dy: -2 },
    });
  });

  it("0043-A4: reads resize deltas and resulting dimensions from resize and batch commands", () => {
    expect(resizeDeltaFromCommand(null)).toBeNull();
    expect(resizeDeltaFromCommand({ kind: "move", id: 1, by: { dx: 1, dy: 0 } })).toBeNull();
    expect(resizeDeltaFromCommand({ kind: "resize", id: 1, by: { dx: 2, dy: 1 } })).toEqual({
      dx: 2,
      dy: 1,
    });
    expect(
      resizeDeltaFromCommand({
        kind: "batch",
        commands: [{ kind: "move", id: 1, by: { dx: 1, dy: 0 } }],
      }),
    ).toBeNull();
    expect(
      resizeDeltaFromCommand({
        kind: "batch",
        commands: [
          { kind: "move", id: 1, by: { dx: 1, dy: 0 } },
          { kind: "resize", id: 1, by: { dx: -1, dy: 2 } },
        ],
      }),
    ).toEqual({ dx: -1, dy: 2 });
    expect(resizedBounds(BOX_SELECTION, null)).toEqual(BOX);
    expect(
      resizedBounds(BOX_SELECTION, {
        kind: "batch",
        commands: [
          { kind: "move", id: 1, by: { dx: 1, dy: 0 } },
          { kind: "resize", id: 1, by: { dx: -1, dy: 2 } },
        ],
      }),
    ).toEqual({ x: 10, y: 5, width: 3, height: 5 });
  });

  it("0044-A1: exposes connector terminal handles for resolved endpoints and tolerates broken references", () => {
    const connector = (
      from: ResolvedEndpoint | null,
      to: ResolvedEndpoint | null,
    ): ShapeGeometry => ({
      id: 9,
      kind: "connector",
      from,
      to,
    });
    const attached = {
      terminalCell: { x: 5, y: 1 },
      anchorCell: { x: 5, y: 1 },
      leaving: "right",
    } as const;
    const hollow = { terminalCell: { x: 12, y: 4 }, anchorCell: null, leaving: "left" } as const;

    const handles = connectorTerminalHandles(connector(attached, hollow));
    expect(handles).toEqual([
      { end: "from", cell: { x: 5, y: 1 }, anchorCell: { x: 5, y: 1 }, filled: true },
      { end: "to", cell: { x: 12, y: 4 }, anchorCell: null, filled: false },
    ]);
    expect(connectorTerminalHandles(connector(null, hollow))).toEqual([
      { end: "to", cell: { x: 12, y: 4 }, anchorCell: null, filled: false },
    ]);
    expect(connectorTerminalHandles(connector(attached, null))).toHaveLength(1);
    expect(connectorTerminalHandles(connector(null, null))).toEqual([]);
    expect(
      connectorTerminalHandles({
        id: 1,
        kind: "box",
        bounds: BOX,
        anchors: [] as never,
      }),
    ).toEqual([]);
    expect(connectorTerminalHandles(null)).toEqual([]);

    expect(hitTestConnectorTerminal(connector(attached, hollow), { x: 5, y: 1 })).toBe("from");
    expect(hitTestConnectorTerminal(connector(attached, hollow), { x: 12, y: 4 })).toBe("to");
    expect(hitTestConnectorTerminal(connector(attached, hollow), { x: 0, y: 0 })).toBeNull();
    const overlapping = {
      terminalCell: { x: 5, y: 1 },
      anchorCell: null,
      leaving: "left",
    } as const;
    expect(hitTestConnectorTerminal(connector(attached, overlapping), { x: 5, y: 1 })).toBe("to");
  });

  it("0044-A1: highlights the anchor cell whenever it differs from the terminal cell", () => {
    const offset = {
      terminalCell: { x: 6, y: 1 },
      anchorCell: { x: 5, y: 1 },
      leaving: "right",
    } as const;
    const same = {
      terminalCell: { x: 5, y: 1 },
      anchorCell: { x: 5, y: 1 },
      leaving: "right",
    } as const;
    const free = { terminalCell: { x: 9, y: 2 }, anchorCell: null, leaving: "down" } as const;
    const connector = {
      id: 9,
      kind: "connector" as const,
      from: offset,
      to: free,
    };
    expect(connectorAnchorRings(connector)).toEqual([
      { end: "from", anchorCell: { x: 5, y: 1 }, terminalCell: { x: 6, y: 1 } },
    ]);
    expect(connectorAnchorRings({ id: 9, kind: "connector", from: same, to: null })).toEqual([]);
    expect(connectorAnchorRings(null)).toEqual([]);
  });

  it("0044-A5 0044-A6 0044-A7: formats terminal and connector body badges", () => {
    expect(formatTerminalBadge("from", { x: 18, y: 4 }, null, null)).toEqual({
      text: "from (18, 4)",
      invalid: false,
    });
    expect(formatTerminalBadge("to", { x: 5, y: 1 }, { targetId: 2, anchor: "top" }, null)).toEqual(
      { text: "to → #2 top", invalid: false },
    );
    expect(formatTerminalBadge("from", { x: 5, y: 1 }, null, "endpoint blocked")).toEqual({
      text: "from · endpoint blocked",
      invalid: true,
    });
    expect(formatSignedDeltaBadge({ dx: 3, dy: -1 })).toBe("(+3, -1)");
    expect(formatSignedDeltaBadge({ dx: 0, dy: 2 })).toBe("(0, +2)");
    expect(formatSignedDeltaBadge({ dx: 0, dy: 0 })).toBe("(0, 0)");
  });

  it("0043-A2 0043-A4: formats compact badges and flips near stage edges", () => {
    expect(formatMoveBadge({ x: 12, y: 4 })).toBe("(12, 4)");
    expect(formatBoxResizeBadge({ x: 0, y: 0, width: 14, height: 5 })).toBe("14 × 5");
    expect(formatLineResizeBadge("horizontal", { x: 0, y: 0, width: 8, height: 1 })).toBe("len 8");
    expect(formatLineResizeBadge("vertical", { x: 0, y: 0, width: 1, height: 8 })).toBe("len 8");

    expect(placeBadge({ x: 10, y: 10 }, { width: 1000, height: 600 })).toEqual({
      x: 22,
      y: 24,
      flipX: false,
      flipY: false,
    });
    expect(placeBadge({ x: 980, y: 590 }, { width: 1000, height: 600 })).toEqual({
      x: 896,
      y: 554,
      flipX: true,
      flipY: true,
    });
    expect(placeBadge({ x: 5, y: 5 }, { width: 20, height: 20 })).toEqual({
      x: 0,
      y: 0,
      flipX: true,
      flipY: true,
    });
  });
});

describe("line endpoint auto-orientation planning (spec 0048)", () => {
  it("0048-A2: selects the fixed opposite pivot for each endpoint and the sole cell of len 1", () => {
    const horizontal = horizontalLine({ x: 3, y: 2, width: 5, height: 1 });
    expect(linePivotCell(horizontal, "e")).toEqual({ x: 3, y: 2 });
    expect(linePivotCell(horizontal, "w")).toEqual({ x: 7, y: 2 });
    const vertical = verticalLine({ x: 2, y: 4, width: 1, height: 5 });
    expect(linePivotCell(vertical, "s")).toEqual({ x: 2, y: 4 });
    expect(linePivotCell(vertical, "n")).toEqual({ x: 2, y: 8 });
    const unit = horizontalLine({ x: 5, y: 5, width: 1, height: 1 });
    expect(linePivotCell(unit, "e")).toEqual({ x: 5, y: 5 });
    expect(linePivotCell(unit, "w")).toEqual({ x: 5, y: 5 });
    const unitVertical = verticalLine({ x: 5, y: 5, width: 1, height: 1 });
    expect(linePivotCell(unitVertical, "s")).toEqual({ x: 5, y: 5 });
    expect(linePivotCell(unitVertical, "n")).toEqual({ x: 5, y: 5 });
  });

  it("0048-A2: returns no command when the target matches the original line span", () => {
    const horizontal = horizontalLine({ x: 3, y: 2, width: 5, height: 1 });
    const plan = planLineEndpointDrag(4, horizontal, "e", { x: 7, y: 2 });
    expect(plan.command).toBeNull();
    expect(plan.target).toEqual({ at: { x: 3, y: 2 }, len: 5, orientation: "horizontal" });
    expect(planLineEndpointDrag(4, horizontal, "n", { x: 3, y: 5 })).toEqual({
      command: null,
      target: { at: { x: 3, y: 2 }, len: 5, orientation: "horizontal" },
    });

    const vertical = verticalLine({ x: 5, y: 0, width: 1, height: 5 });
    expect(planLineEndpointDrag(5, vertical, "s", { x: 5, y: 4 }).command).toBeNull();
    expect(planLineEndpointDrag(5, vertical, "e", { x: 8, y: 0 })).toEqual({
      command: null,
      target: { at: { x: 5, y: 0 }, len: 5, orientation: "vertical" },
    });
  });

  it("0048-A2: emits rotateLine alone, batch([rotateLine, resize, move]), or reverse moves minimally", () => {
    // Horizontal len 5 at (0, 0) dragged vertically to (0, 4): same len, only rotation.
    const horizontal = horizontalLine({ x: 0, y: 0, width: 5, height: 1 });
    expect(planLineEndpointDrag(1, horizontal, "e", { x: 0, y: 4 })).toEqual({
      command: { kind: "rotateLine", id: 1 },
      target: { at: { x: 0, y: 0 }, len: 5, orientation: "vertical" },
    });
    // Dragged to (-3, 4): vertical target at (-3, 0)? No: pivot is west (0, 0), so dx=-3, dy=4
    // picks vertical at (0, 0) len 5; drag to (3, 6) picks vertical len 7 with no move.
    expect(planLineEndpointDrag(1, horizontal, "e", { x: 0, y: 6 })).toEqual({
      command: {
        kind: "batch",
        commands: [
          { kind: "rotateLine", id: 1 },
          { kind: "resize", id: 1, by: { dx: 0, dy: 2 } },
        ],
      },
      target: { at: { x: 0, y: 0 }, len: 7, orientation: "vertical" },
    });
    // Vertical at (0, 0) len 5 dragged to (3, 0): horizontal at (0, 0) len 4 (dx 3, dy 0).
    const vertical = verticalLine({ x: 0, y: 0, width: 1, height: 5 });
    expect(planLineEndpointDrag(2, vertical, "s", { x: 3, y: 0 })).toEqual({
      command: {
        kind: "batch",
        commands: [
          { kind: "rotateLine", id: 2 },
          { kind: "resize", id: 2, by: { dx: -1, dy: 0 } },
        ],
      },
      target: { at: { x: 0, y: 0 }, len: 4, orientation: "horizontal" },
    });
    // Reverse drag past the pivot mirrors the same length: move only.
    const mirrored = planLineEndpointDrag(3, horizontal, "e", { x: -4, y: 0 });
    expect(mirrored.command).toEqual({ kind: "move", id: 3, by: { dx: -4, dy: 0 } });
    expect(mirrored.target).toEqual({ at: { x: -4, y: 0 }, len: 5, orientation: "horizontal" });
  });

  it("0048-A2: preserves a vertical line orientation when the drag returns to the pivot", () => {
    const vertical = verticalLine({ x: 5, y: 0, width: 1, height: 5 });
    const plan = planLineEndpointDrag(6, vertical, "s", { x: 5, y: 0 });
    expect(plan.target).toEqual({ at: { x: 5, y: 0 }, len: 1, orientation: "vertical" });
    expect(plan.command).toEqual({ kind: "resize", id: 6, by: { dx: 0, dy: -4 } });
  });

  it("0048-A2: extends a unit line in all four directions with one atomic command", () => {
    const unit = horizontalLine({ x: 5, y: 5, width: 1, height: 1 });
    const pivot = linePivotCell(unit, "e");
    expect(pivot).toEqual({ x: 5, y: 5 });
    expect(planLineEndpointDrag(7, unit, "e", { x: 9, y: 5 })).toEqual({
      command: { kind: "resize", id: 7, by: { dx: 4, dy: 0 } },
      target: { at: { x: 5, y: 5 }, len: 5, orientation: "horizontal" },
    });
    expect(planLineEndpointDrag(7, unit, "e", { x: 1, y: 5 })).toEqual({
      command: {
        kind: "batch",
        commands: [
          { kind: "move", id: 7, by: { dx: -4, dy: 0 } },
          { kind: "resize", id: 7, by: { dx: 4, dy: 0 } },
        ],
      },
      target: { at: { x: 1, y: 5 }, len: 5, orientation: "horizontal" },
    });
    expect(planLineEndpointDrag(7, unit, "e", { x: 5, y: 9 })).toEqual({
      command: {
        kind: "batch",
        commands: [
          { kind: "rotateLine", id: 7 },
          { kind: "resize", id: 7, by: { dx: 0, dy: 4 } },
        ],
      },
      target: { at: { x: 5, y: 5 }, len: 5, orientation: "vertical" },
    });
    expect(planLineEndpointDrag(7, unit, "e", { x: 5, y: 1 })).toEqual({
      command: {
        kind: "batch",
        commands: [
          { kind: "rotateLine", id: 7 },
          { kind: "resize", id: 7, by: { dx: 0, dy: 4 } },
          { kind: "move", id: 7, by: { dx: 0, dy: -4 } },
        ],
      },
      target: { at: { x: 5, y: 1 }, len: 5, orientation: "vertical" },
    });
  });

  it("0048-A2: splits extreme move and resize deltas into i16-safe steps inside one batch", () => {
    const huge = horizontalLine({ x: -32_768, y: 0, width: 1, height: 1 });
    // East endpoint to x = 32767: len grows from 1 to 65535, a 65534 delta split in two steps.
    expect(planLineEndpointDrag(8, huge, "e", { x: 32_767, y: 0 })).toEqual({
      command: {
        kind: "batch",
        commands: [
          { kind: "resize", id: 8, by: { dx: I16_MAX, dy: 0 } },
          { kind: "resize", id: 8, by: { dx: I16_MAX, dy: 0 } },
        ],
      },
      target: { at: { x: -32_768, y: 0 }, len: 65_535, orientation: "horizontal" },
    });

    const longLine = horizontalLine({ x: -30_000, y: 0, width: 60_000, height: 1 });
    // West endpoint dragged past the east pivot: move +59999 and resize -57231 both split.
    const plan = planLineEndpointDrag(9, longLine, "w", { x: 32_767, y: 0 });
    expect(plan.target).toEqual({ at: { x: 29_999, y: 0 }, len: 2_769, orientation: "horizontal" });
    expect(plan.command).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 9, by: { dx: I16_MAX, dy: 0 } },
        { kind: "move", id: 9, by: { dx: 27_232, dy: 0 } },
        { kind: "resize", id: 9, by: { dx: I16_MIN, dy: 0 } },
        { kind: "resize", id: 9, by: { dx: -24_463, dy: 0 } },
      ],
    });
  });
});
