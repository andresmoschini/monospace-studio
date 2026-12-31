import { describe, expect, it } from "vitest";
import type {
  ResolvedAnchor,
  SessionPreviewResult,
  ShapeGeometry,
} from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import {
  IDLE_POINTER_STATE,
  applyPreviewToPointer,
  dragBadgeForState,
  finishPointerInteraction,
  movePointerInteraction,
  startPointerInteraction,
} from "./pointer-machine.ts";
import type { PointerStartInput, PointerState } from "./pointer-machine.ts";
import type { CreationTool } from "./pointer-creation.ts";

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

function startInput(overrides: Partial<PointerStartInput> = {}): PointerStartInput {
  return {
    pointerId: 1,
    client: { x: 100, y: 100 },
    point: { x: 100, y: 100 },
    projection: {
      camera: { panX: 0, panY: 0, zoomIndex: 2 },
      metrics: { charWidth: 10, lineHeight: 20 },
    },
    cell: { x: 5, y: 5 },
    button: 0,
    spacePressed: false,
    mutationsLocked: false,
    activeTool: "select",
    selectedShapeId: null,
    selectedDescription: null,
    ownerShapeId: null,
    geometry: GEOMETRY,
    ...overrides,
  };
}

function started(tool: CreationTool, overrides: Partial<PointerStartInput> = {}): PointerState {
  const result = startPointerInteraction(startInput({ activeTool: tool, ...overrides }));
  if (result.kind !== "started") {
    throw new Error(`expected started, got ${result.kind}`);
  }
  return result.state;
}

function appliedPreview(): SessionPreviewResult {
  return {
    kind: "applied",
    affected: 3,
    picture: { text: "", owners: [] },
    geometry: GEOMETRY,
  };
}

describe("pointer machine — direct creation (spec 0045)", () => {
  it("0045-A2: Box drag below threshold stays pending, crosses at 4px, previews, and commits once", () => {
    const pending = started("box");
    expect(pending.kind).toBe("pendingCreate");
    const below = movePointerInteraction(pending, {
      pointerId: 1,
      client: { x: 102, y: 102 },
      point: { x: 102, y: 102 },
      cell: { x: 5, y: 5 },
    });
    expect(below.state.kind).toBe("pendingCreate");
    expect(below.previewCommand).toBeNull();

    const crossing = movePointerInteraction(below.state, {
      pointerId: 1,
      client: { x: 108, y: 104 },
      point: { x: 108, y: 104 },
      cell: { x: 8, y: 7 },
    });
    expect(crossing.capture).toBe(true);
    expect(crossing.state.kind).toBe("draggingCreate");
    expect(crossing.previewCommand).toEqual({
      kind: "add",
      shape: {
        kind: "box",
        at: { x: 5, y: 5 },
        size: { width: 4, height: 3 },
        stroke: "light",
        text: "Box",
      },
    });
    const command = crossing.previewCommand;
    if (command === null) {
      throw new Error("expected a Box preview command");
    }
    const applied = applyPreviewToPointer(crossing.state, command, appliedPreview());
    expect(dragBadgeForState(applied)).toEqual({ text: "4 × 3", invalid: false });
    expect(finishPointerInteraction(applied).creation).toEqual({
      kind: "add",
      command,
      ensureVisible: false,
    });
    expect(finishPointerInteraction(applied).state).toBe(IDLE_POINTER_STATE);
  });

  it("0045-A3: Box single click inserts the default 11x3 box with visibility follow-up", () => {
    const finish = finishPointerInteraction(started("box", { cell: { x: 4, y: 7 } }));
    expect(finish).toEqual({
      state: IDLE_POINTER_STATE,
      release: false,
      suppressClick: true,
      commit: null,
      selectShapeId: null,
      creation: {
        kind: "add",
        command: {
          kind: "add",
          shape: {
            kind: "box",
            at: { x: 4, y: 7 },
            size: { width: 11, height: 3 },
            stroke: "light",
            text: "Box",
          },
        },
        ensureVisible: true,
      },
    });
  });

  it("0045-A4: Line drag picks the dominant axis, previews, and single click inserts default vertical 5", () => {
    const horizontal = movePointerInteraction(started("line", { cell: { x: 2, y: 2 } }), {
      pointerId: 1,
      client: { x: 120, y: 102 },
      point: { x: 120, y: 102 },
      cell: { x: 10, y: 3 },
    });
    const horizontalCommand = horizontal.previewCommand;
    if (horizontalCommand === null) {
      throw new Error("expected a Line preview command");
    }
    expect(horizontalCommand).toEqual({
      kind: "add",
      shape: {
        kind: "line",
        at: { x: 2, y: 2 },
        len: 9,
        orientation: "horizontal",
        stroke: "light",
      },
    });
    const applied = applyPreviewToPointer(horizontal.state, horizontalCommand, appliedPreview());
    expect(dragBadgeForState(applied)).toEqual({ text: "len 9", invalid: false });
    expect(finishPointerInteraction(applied).creation).toEqual({
      kind: "add",
      command: horizontalCommand,
      ensureVisible: false,
    });

    const vertical = movePointerInteraction(started("line", { cell: { x: 2, y: 8 } }), {
      pointerId: 1,
      client: { x: 104, y: 130 },
      point: { x: 104, y: 130 },
      cell: { x: 3, y: 2 },
    });
    expect(vertical.previewCommand).toMatchObject({
      kind: "add",
      shape: { kind: "line", at: { x: 2, y: 2 }, len: 7, orientation: "vertical" },
    });

    const single = finishPointerInteraction(started("line", { cell: { x: 9, y: 4 } }));
    expect(single.creation).toEqual({
      kind: "add",
      command: {
        kind: "add",
        shape: {
          kind: "line",
          at: { x: 9, y: 4 },
          len: 5,
          orientation: "vertical",
          stroke: "light",
        },
      },
      ensureVisible: true,
    });
  });

  it("0045-A5 0045-A6: Connector drag snaps both ends, illuminates anchors, and infers point leaving", () => {
    const snapped = movePointerInteraction(started("connector", { cell: { x: 4, y: 1 } }), {
      pointerId: 1,
      client: { x: 140, y: 100 },
      point: { x: 140, y: 100 },
      cell: { x: 12, y: 1 },
      geometry: GEOMETRY,
    });
    const command = snapped.previewCommand;
    if (command === null) {
      throw new Error("expected a Connector preview command");
    }
    expect(command).toEqual({
      kind: "add",
      shape: {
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
      },
    });
    expect(snapped.state.kind).toBe("draggingCreate");
    if (snapped.state.kind !== "draggingCreate" || snapped.state.connectorPlan === null) {
      throw new Error("expected a connector creation plan");
    }
    expect(snapped.state.connectorPlan.nearby.length).toBeGreaterThan(0);
    expect(snapped.state.connectorPlan.fromSnap).toMatchObject({
      targetId: 1,
      anchor: "right",
    });
    expect(snapped.state.connectorPlan.toSnap).toMatchObject({ targetId: 2, anchor: "left" });
    const applied = applyPreviewToPointer(snapped.state, command, appliedPreview());
    expect(dragBadgeForState(applied)).toEqual({
      text: "from #1 right → to #2 left",
      invalid: false,
    });
    expect(finishPointerInteraction(applied).creation).toEqual({
      kind: "add",
      command,
      ensureVisible: false,
    });

    const free = movePointerInteraction(started("connector", { geometry: null }), {
      pointerId: 1,
      client: { x: 180, y: 102 },
      point: { x: 180, y: 102 },
      cell: { x: 8, y: 5 },
      geometry: null,
    });
    expect(free.previewCommand).toEqual({
      kind: "add",
      shape: {
        kind: "connector",
        from: {
          at: { kind: "point", x: 5, y: 5 },
          leaving: "right",
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 8, y: 5 },
          leaving: "left",
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      },
    });

    const single = finishPointerInteraction(started("connector", { cell: { x: 4, y: 1 } }));
    expect(single.creation).toEqual({ kind: "noop" });
    expect(single.suppressClick).toBe(true);
  });

  it("0045-A7: invalid previews show an invalid badge and finish as a no-op", () => {
    const drag = movePointerInteraction(started("connector", { cell: { x: 4, y: 1 } }), {
      pointerId: 1,
      client: { x: 140, y: 100 },
      point: { x: 140, y: 100 },
      cell: { x: 12, y: 1 },
      geometry: GEOMETRY,
    });
    const command = drag.previewCommand;
    if (command === null) {
      throw new Error("expected a Connector preview command");
    }
    const invalid = applyPreviewToPointer(drag.state, command, {
      kind: "invalid",
      reason: "rejected",
    });
    expect(dragBadgeForState(invalid)).toEqual({ text: "rejected", invalid: true });
    expect(finishPointerInteraction(invalid).creation).toEqual({ kind: "noop" });

    const sameAnchor = movePointerInteraction(started("connector", { cell: { x: 4, y: 1 } }), {
      pointerId: 1,
      client: { x: 102, y: 102 },
      point: { x: 102, y: 102 },
      cell: { x: 4, y: 1 },
      geometry: GEOMETRY,
    });
    expect(sameAnchor.state.kind).toBe("pendingCreate");
    const invalidPlan = movePointerInteraction(started("connector", { cell: { x: 4, y: 1 } }), {
      pointerId: 1,
      client: { x: 180, y: 140 },
      point: { x: 180, y: 140 },
      cell: { x: 4, y: 1 },
      geometry: GEOMETRY,
    });
    expect(invalidPlan.previewCommand).toBeNull();
    expect(dragBadgeForState(invalidPlan.state)).toEqual({
      text: "Same anchor — pick another target",
      invalid: true,
    });
    expect(finishPointerInteraction(invalidPlan.state).creation).toEqual({ kind: "noop" });
  });

  it("0045-A2 0045-A5 0045-A7: pendingCreate tracks sub-threshold cell shifts and draggingCreate updates across valid and invalid cells", () => {
    const pending = started("connector", { cell: { x: 4, y: 1 } });
    const sameCellMove = movePointerInteraction(pending, {
      pointerId: 1,
      client: { x: 101, y: 101 },
      point: { x: 101, y: 101 },
      cell: { x: 4, y: 1 },
      geometry: GEOMETRY,
    });
    expect(sameCellMove.state).toBe(pending);
    expect(sameCellMove.capture).toBe(false);
    expect(sameCellMove.previewCommand).toBeNull();

    const shiftedPending = movePointerInteraction(pending, {
      pointerId: 1,
      client: { x: 102, y: 101 },
      point: { x: 102, y: 101 },
      cell: { x: 5, y: 1 },
      geometry: GEOMETRY,
    });
    expect(shiftedPending.state).toMatchObject({
      kind: "pendingCreate",
      currentCell: { x: 5, y: 1 },
      pointerPoint: { x: 102, y: 101 },
    });
    expect(shiftedPending.capture).toBe(false);
    expect(shiftedPending.previewCommand).toBeNull();

    const crossed = movePointerInteraction(shiftedPending.state, {
      pointerId: 1,
      client: { x: 140, y: 100 },
      point: { x: 140, y: 100 },
      cell: { x: 12, y: 1 },
      geometry: GEOMETRY,
    });
    expect(crossed.capture).toBe(true);
    expect(crossed.state).toMatchObject({ kind: "draggingCreate", status: "pending" });
    if (crossed.previewCommand === null) {
      throw new Error("expected an initial connector preview command");
    }
    const applied = applyPreviewToPointer(crossed.state, crossed.previewCommand, appliedPreview());

    const equivalentMove = movePointerInteraction(applied, {
      pointerId: 1,
      client: { x: 135, y: 100 },
      point: { x: 135, y: 100 },
      cell: { x: 11, y: 1 },
      geometry: GEOMETRY,
    });
    expect(equivalentMove.capture).toBe(false);
    expect(equivalentMove.previewCommand).toEqual(crossed.previewCommand);
    expect(equivalentMove.state).toMatchObject({
      kind: "draggingCreate",
      status: "applied",
      currentCell: { x: 11, y: 1 },
      pointerPoint: { x: 135, y: 100 },
    });

    const movedToTop = movePointerInteraction(equivalentMove.state, {
      pointerId: 1,
      client: { x: 150, y: 90 },
      point: { x: 150, y: 90 },
      cell: { x: 14, y: 0 },
      geometry: GEOMETRY,
    });
    expect(movedToTop.capture).toBe(false);
    expect(movedToTop.previewCommand).toMatchObject({
      kind: "add",
      shape: {
        kind: "connector",
        to: { at: { kind: "reference", shape: 2, anchor: "top" } },
      },
    });
    expect(movedToTop.state).toMatchObject({
      kind: "draggingCreate",
      status: "pending",
      preview: null,
      currentCell: { x: 14, y: 0 },
      pointerPoint: { x: 150, y: 90 },
    });

    const invalidDrag = movePointerInteraction(movedToTop.state, {
      pointerId: 1,
      client: { x: 104, y: 100 },
      point: { x: 104, y: 100 },
      cell: { x: 4, y: 1 },
      geometry: GEOMETRY,
    });
    expect(invalidDrag.capture).toBe(false);
    expect(invalidDrag.previewCommand).toBeNull();
    expect(invalidDrag.state).toMatchObject({
      kind: "draggingCreate",
      status: "invalid",
      preview: null,
      currentCell: { x: 4, y: 1 },
      pointerPoint: { x: 104, y: 100 },
    });
    expect(dragBadgeForState(invalidDrag.state)).toEqual({
      text: "Same anchor — pick another target",
      invalid: true,
    });
    expect(finishPointerInteraction(invalidDrag.state).creation).toEqual({ kind: "noop" });
  });

  it("0050-A7: non-connector invalid creation previews keep the generic invalid badge", () => {
    const pending = started("box");
    const crossing = movePointerInteraction(pending, {
      pointerId: 1,
      client: { x: 108, y: 104 },
      point: { x: 108, y: 104 },
      cell: { x: 8, y: 7 },
      geometry: GEOMETRY,
    });
    expect(crossing.state.kind).toBe("draggingCreate");
    const command = crossing.previewCommand;
    if (command === null) {
      throw new Error("expected a Box preview command");
    }
    const invalid = applyPreviewToPointer(crossing.state, command, {
      kind: "invalid",
      reason: "rejected",
    });
    expect(invalid).toMatchObject({
      kind: "draggingCreate",
      status: "invalid",
      connectorPlan: null,
    });
    expect(dragBadgeForState(invalid)).toEqual({ text: "invalid", invalid: true });
  });
});
