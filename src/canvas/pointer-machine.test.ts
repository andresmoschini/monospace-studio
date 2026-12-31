import { describe, expect, it } from "vitest";
import type { Command, ShapeGeometry } from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import type { SessionPreviewResult } from "../session/diagram-session.ts";
import { cellCenter } from "./pointer-overlay.ts";
import {
  IDLE_POINTER_STATE,
  activePreviewForState,
  applyPreviewToPointer,
  bodyShapeFor,
  cancelPointerInteraction,
  cursorForPointer,
  dragBadgeForState,
  finishPointerInteraction,
  hasActivePointerDrag,
  isDraggingPointer,
  movePointerInteraction,
  pointerPointForState,
  samePointerCommand,
  shouldPanPointer,
  startPointerInteraction,
} from "./pointer-machine.ts";
import type { PointerStartInput, PointerState } from "./pointer-machine.ts";

// cspell:words nwse nesw
const SHAPES: readonly ShapeGeometry[] = [
  {
    id: 1,
    kind: "box",
    bounds: { x: 10, y: 5, width: 4, height: 3 },
    anchors: [] as never,
  },
  {
    id: 2,
    kind: "line",
    bounds: { x: 0, y: 0, width: 5, height: 1 },
    orientation: "horizontal",
    anchors: [] as never,
  },
  { id: 3, kind: "connector", from: null, to: null },
];
const GEOMETRY = createPictureGeometry(SHAPES);
const PROJECTION = {
  camera: { panX: 0, panY: 0, zoomIndex: 2 },
  metrics: { charWidth: 10, lineHeight: 20 },
};

function startInput(overrides: Partial<PointerStartInput> = {}): PointerStartInput {
  return {
    pointerId: 1,
    client: { x: 100, y: 100 },
    point:
      overrides.cell == null
        ? { x: 100, y: 100 }
        : cellCenter(overrides.cell, PROJECTION.camera, PROJECTION.metrics),
    projection: PROJECTION,
    cell: { x: 11, y: 6 },
    button: 0,
    spacePressed: false,
    mutationsLocked: false,
    selectedShapeId: null,
    selectedDescription: null,
    ownerShapeId: 1,
    geometry: GEOMETRY,
    ...overrides,
  };
}

function started(overrides: Partial<PointerStartInput> = {}): PointerState {
  const result = startPointerInteraction(startInput(overrides));
  if (result.kind !== "started") {
    throw new Error(`expected started, got ${result.kind}`);
  }
  return result.state;
}

function previewApplied(): SessionPreviewResult {
  return {
    kind: "applied",
    affected: 1,
    picture: { text: "ab", owners: [[1, 1]] },
    geometry: GEOMETRY,
  };
}

function moveInput(overrides: Partial<Parameters<typeof movePointerInteraction>[1]> = {}) {
  return {
    pointerId: 1,
    client: { x: 100, y: 100 },
    point: { x: 100, y: 100 },
    cell: { x: 11, y: 6 },
    ...overrides,
  };
}

describe("semantic pointer cursors", () => {
  const idle = {
    activeTool: "select",
    isPanning: false,
    spacePressed: false,
    hoverHandle: null,
    hoverMovable: false,
  } as const;

  it.each([
    ["nw", "nwse-resize"],
    ["ne", "nesw-resize"],
    ["se", "nwse-resize"],
    ["sw", "nesw-resize"],
    ["n", "ns-resize"],
    ["s", "ns-resize"],
    ["e", "ew-resize"],
    ["w", "ew-resize"],
  ] as const)("uses the same directional cursor for hovering or dragging %s", (handle, cursor) => {
    expect(cursorForPointer(IDLE_POINTER_STATE, { ...idle, hoverHandle: handle })).toBe(cursor);
    const state = started({ selectedShapeId: 1, cell: { x: 10, y: 5 } });
    if (state.kind !== "draggingResize") {
      throw new Error("expected resize drag");
    }
    expect(cursorForPointer({ ...state, handle }, idle)).toBe(cursor);
  });

  it("prioritizes pan over creation, active drags, and hovered targets", () => {
    const target = { ...idle, activeTool: "box" as const, hoverHandle: "nw" as const };
    expect(cursorForPointer(IDLE_POINTER_STATE, { ...target, isPanning: true })).toBe("grabbing");
    expect(cursorForPointer(started(), { ...target, spacePressed: true })).toBe("grab");
    expect(cursorForPointer(IDLE_POINTER_STATE, target)).toBe("crosshair");
  });

  it("shows move over movable bodies and while moving, and default over empty space", () => {
    const pending = started();
    const dragging = movePointerInteraction(pending, moveInput({ client: { x: 110, y: 100 } }));
    expect(cursorForPointer(started(), idle)).toBe("move");
    expect(cursorForPointer(dragging.state, idle)).toBe("move");
    expect(cursorForPointer(IDLE_POINTER_STATE, { ...idle, hoverMovable: true })).toBe("move");
    expect(cursorForPointer(IDLE_POINTER_STATE, idle)).toBe("default");
  });
});

describe("pointer interaction state machine (spec 0043)", () => {
  it("0043-A7: gives pan precedence to Space + drag and middle-button drag", () => {
    expect(shouldPanPointer(1, false)).toBe(true);
    expect(shouldPanPointer(0, true)).toBe(true);
    expect(shouldPanPointer(0, false)).toBe(false);
    expect(shouldPanPointer(2, true)).toBe(false);

    expect(startPointerInteraction(startInput({ spacePressed: true, selectedShapeId: 1 }))).toEqual(
      {
        kind: "pan",
      },
    );
    expect(startPointerInteraction(startInput({ button: 1, selectedShapeId: 1 }))).toEqual({
      kind: "pan",
    });
    expect(startPointerInteraction(startInput({ button: 2 }))).toEqual({ kind: "ignored" });
    expect(
      startPointerInteraction(
        startInput({ spacePressed: true, cell: { x: 10, y: 5 }, selectedShapeId: 1 }),
      ),
    ).toEqual({ kind: "pan" });
  });

  it("0043-A1 0050-A2: a press on a selected box corner or midpoint starts a resize immediately", () => {
    const state = started({ selectedShapeId: 1, cell: { x: 10, y: 5 } });
    expect(state).toMatchObject({
      kind: "draggingResize",
      shapeId: 1,
      handle: "nw",
      startCell: { x: 10, y: 5 },
      status: "pending",
      command: null,
      preview: null,
    });
    const edge = started({ selectedShapeId: 1, cell: { x: 13, y: 6 } });
    expect(edge).toMatchObject({ kind: "draggingResize", handle: "e" });
    const lineEnd = started({
      selectedShapeId: 2,
      cell: { x: 4, y: 0 },
      ownerShapeId: 2,
    });
    expect(lineEnd).toMatchObject({ kind: "draggingResize", handle: "e", shapeId: 2 });
  });

  it("0050-A2: padded handles claim the drag before the owner of the adjacent cell", () => {
    expect(
      started({
        selectedShapeId: 1,
        cell: { x: 9, y: 5 },
        point: { x: 99, y: 110 },
        ownerShapeId: 2,
      }),
    ).toMatchObject({ kind: "draggingResize", shapeId: 1, handle: "nw" });
  });

  it("0048-A2 0050-A2: a padded line endpoint drag uses the delta from the press cell", () => {
    const resizing = started({
      selectedShapeId: 2,
      cell: { x: 5, y: 0 },
      point: { x: 50, y: 10 },
      ownerShapeId: null,
    });
    const moved = movePointerInteraction(resizing, moveInput({ cell: { x: 6, y: 0 } }));
    expect(moved.previewCommand).toEqual({ kind: "resize", id: 2, by: { dx: 1, dy: 0 } });
    expect(dragBadgeForState(moved.state)?.text).toBe("len 6");
  });

  it("0043-A2: a press on a box or line body enters pendingMove, even when it is not selected", () => {
    const state = started();
    expect(state).toEqual({
      kind: "pendingMove",
      pointerId: 1,
      shapeId: 1,
      moveKind: "shape",
      startClient: { x: 100, y: 100 },
      startCell: { x: 11, y: 6 },
      currentCell: { x: 11, y: 6 },
      startBounds: { x: 10, y: 5, width: 4, height: 3 },
    });
    const lineBody = started({ cell: { x: 2, y: 0 }, ownerShapeId: 2 });
    expect(lineBody).toMatchObject({ kind: "pendingMove", shapeId: 2 });
  });

  it("0043-A10: locks, empty cells and connectors never start a drag", () => {
    expect(started({ mutationsLocked: true })).toEqual(IDLE_POINTER_STATE);
    expect(started({ cell: null })).toEqual(IDLE_POINTER_STATE);
    expect(started({ ownerShapeId: null })).toEqual(IDLE_POINTER_STATE);
    expect(started({ selectedShapeId: 3, ownerShapeId: 3 })).toEqual(IDLE_POINTER_STATE);
    expect(started({ selectedShapeId: 1, cell: { x: 0, y: 0 }, ownerShapeId: 2 })).toMatchObject({
      kind: "pendingMove",
      shapeId: 2,
    });
    expect(bodyShapeFor(null, 1)).toBeNull();
    expect(bodyShapeFor(GEOMETRY, null)).toBeNull();
    expect(bodyShapeFor(GEOMETRY, 3)).toBeNull();
    expect(bodyShapeFor(GEOMETRY, 99)).toBeNull();
    expect(bodyShapeFor(GEOMETRY, 1)).toBe(1);
  });

  it("0043-A3: a pending move below ~4 px stays pending and requests no preview", () => {
    const pending = started();
    const result = movePointerInteraction(
      pending,
      moveInput({ client: { x: 103, y: 100 }, cell: { x: 12, y: 6 } }),
    );
    expect(result.state).toBe(pending);
    expect(result.capture).toBe(false);
    expect(result.previewCommand).toBeNull();
  });

  it("0043-A2: crossing ~4 px starts dragging, requests capture, and previews the move command", () => {
    const pending = started();
    const result = movePointerInteraction(
      pending,
      moveInput({ client: { x: 130, y: 100 }, cell: { x: 13, y: 6 }, point: { x: 130, y: 100 } }),
    );
    expect(result.capture).toBe(true);
    expect(result.previewCommand).toEqual({ kind: "move", id: 1, by: { dx: 2, dy: 0 } });
    expect(result.state).toMatchObject({
      kind: "draggingMove",
      shapeId: 1,
      currentCell: { x: 13, y: 6 },
      pointerPoint: { x: 130, y: 100 },
      status: "pending",
      command: { kind: "move", id: 1, by: { dx: 2, dy: 0 } },
      preview: null,
    });

    const withoutCell = movePointerInteraction(
      pending,
      moveInput({ client: { x: 130, y: 100 }, cell: null }),
    );
    expect(withoutCell.capture).toBe(true);
    expect(withoutCell.previewCommand).toBeNull();
    expect(withoutCell.state).toMatchObject({
      kind: "draggingMove",
      status: "noop",
      command: null,
    });
  });

  it("0043-A2: a dragging move previews only on cell change and clears back to noop at the origin", () => {
    const pending = started();
    const dragging = movePointerInteraction(
      pending,
      moveInput({ client: { x: 130, y: 100 }, cell: { x: 13, y: 6 } }),
    ).state;
    const sameCell = movePointerInteraction(dragging, moveInput({ cell: { x: 13, y: 6 } }));
    expect(sameCell.state).toBe(dragging);
    expect(sameCell.previewCommand).toBeNull();
    const wrongPointer = movePointerInteraction(
      dragging,
      moveInput({ pointerId: 9, cell: { x: 14, y: 6 } }),
    );
    expect(wrongPointer.state).toBe(dragging);
    expect(wrongPointer.previewCommand).toBeNull();
    const nullCell = movePointerInteraction(dragging, moveInput({ cell: null }));
    expect(nullCell.state).toBe(dragging);
    expect(nullCell.previewCommand).toBeNull();

    const moved = movePointerInteraction(
      dragging,
      moveInput({ client: { x: 140, y: 120 }, cell: { x: 14, y: 7 }, point: { x: 140, y: 120 } }),
    );
    expect(moved.previewCommand).toEqual({ kind: "move", id: 1, by: { dx: 3, dy: 1 } });

    const back = movePointerInteraction(dragging, moveInput({ cell: { x: 11, y: 6 } }));
    expect(back.previewCommand).toBeNull();
    expect(back.state).toMatchObject({
      kind: "draggingMove",
      currentCell: { x: 11, y: 6 },
      status: "noop",
      command: null,
      preview: null,
    });
  });

  it("0043-A4: a resize drag previews clamped commands only when the cell changes", () => {
    const resizing = started({ selectedShapeId: 1, cell: { x: 10, y: 5 } });
    const same = movePointerInteraction(resizing, moveInput({ cell: { x: 10, y: 5 } }));
    expect(same.state).toBe(resizing);
    expect(same.previewCommand).toBeNull();
    const noCell = movePointerInteraction(resizing, moveInput({ cell: null }));
    expect(noCell.previewCommand).toBeNull();

    const widened = movePointerInteraction(
      resizing,
      moveInput({ cell: { x: 8, y: 5 }, point: { x: 80, y: 100 } }),
    );
    expect(widened.previewCommand).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 1, by: { dx: -2, dy: 0 } },
        { kind: "resize", id: 1, by: { dx: 2, dy: 0 } },
      ],
    });
    expect(widened.state).toMatchObject({ kind: "draggingResize", status: "pending" });

    const cleared = movePointerInteraction(resizing, moveInput({ cell: { x: 10, y: 5 } }));
    expect(cleared.state).toBe(resizing);

    const clamped = movePointerInteraction(resizing, moveInput({ cell: { x: 20, y: 5 } }));
    expect(clamped.state).toMatchObject({
      kind: "draggingResize",
      command: {
        kind: "batch",
        commands: [
          { kind: "move", id: 1, by: { dx: 2, dy: 0 } },
          { kind: "resize", id: 1, by: { dx: -2, dy: 0 } },
        ],
      },
    });

    const resizingEdge = started({ selectedShapeId: 1, cell: { x: 13, y: 5 } });
    const edgeCleared = movePointerInteraction(resizingEdge, moveInput({ cell: { x: 13, y: 5 } }));
    expect(edgeCleared.state).toBe(resizingEdge);
  });

  it("0043-A2 0043-A9: stores applied previews and discards noop and invalid previews", () => {
    expect(applyPreviewToPointer(IDLE_POINTER_STATE, { kind: "clear" }, previewApplied())).toBe(
      IDLE_POINTER_STATE,
    );
    const dragging = movePointerInteraction(
      started(),
      moveInput({ client: { x: 130, y: 100 }, cell: { x: 13, y: 6 } }),
    ).state;
    const command: Command = { kind: "move", id: 1, by: { dx: 2, dy: 0 } };
    const applied = applyPreviewToPointer(dragging, command, previewApplied());
    expect(applied).toMatchObject({
      status: "applied",
      command,
      preview: { picture: { text: "ab", owners: [[1, 1]] }, geometry: GEOMETRY },
    });
    expect(activePreviewForState(applied)).toMatchObject({ geometry: GEOMETRY });
    expect(pointerPointForState(applied)).toEqual({ x: 100, y: 100 });
    expect(isDraggingPointer(applied)).toBe(true);
    expect(hasActivePointerDrag(applied)).toBe(true);

    const noop = applyPreviewToPointer(dragging, command, { kind: "noop" });
    expect(noop).toMatchObject({ status: "noop", command, preview: null });
    const invalid = applyPreviewToPointer(dragging, command, { kind: "invalid", reason: "bad" });
    expect(invalid).toMatchObject({ status: "invalid", command, preview: null });
    expect(activePreviewForState(invalid)).toBeNull();
    expect(pointerPointForState(invalid)).toEqual({ x: 100, y: 100 });
  });

  it("0043-A2 0043-A3 0043-A9: finishes with one commit only after a valid applied preview", () => {
    expect(finishPointerInteraction(IDLE_POINTER_STATE)).toEqual({
      state: IDLE_POINTER_STATE,
      release: false,
      suppressClick: false,
      commit: null,
      selectShapeId: null,
      creation: null,
    });
    expect(finishPointerInteraction(started())).toEqual({
      state: IDLE_POINTER_STATE,
      release: false,
      suppressClick: false,
      commit: null,
      selectShapeId: null,
      creation: null,
    });

    const command: Command = { kind: "move", id: 1, by: { dx: 2, dy: 0 } };
    const dragging = movePointerInteraction(
      started(),
      moveInput({ client: { x: 130, y: 100 }, cell: { x: 13, y: 6 } }),
    ).state;
    const pendingFinish = finishPointerInteraction(dragging);
    expect(pendingFinish).toEqual({
      state: IDLE_POINTER_STATE,
      release: true,
      suppressClick: true,
      commit: null,
      selectShapeId: 1,
      creation: null,
    });
    const applied = applyPreviewToPointer(dragging, command, previewApplied());
    expect(finishPointerInteraction(applied).commit).toEqual({ command, shapeId: 1 });
    const invalid = applyPreviewToPointer(dragging, command, { kind: "invalid", reason: "x" });
    expect(finishPointerInteraction(invalid).commit).toBeNull();
    expect(finishPointerInteraction(invalid).release).toBe(true);
  });

  it("0043-A4 0043-A5 0043-A9: preserves applied and invalid preview status across cells with the same command", () => {
    // East edge of box (x: 10..13, y: 5..7) at cell (13, 6).
    const resizing = started({ selectedShapeId: 1, cell: { x: 13, y: 6 } });
    const widened = movePointerInteraction(
      resizing,
      moveInput({ point: { x: 145, y: 125 }, cell: { x: 14, y: 6 } }),
    );
    expect(widened.previewCommand).toEqual({ kind: "resize", id: 1, by: { dx: 1, dy: 0 } });
    const applied = applyPreviewToPointer(
      widened.state,
      widened.previewCommand as Command,
      previewApplied(),
    );

    // Drifting 1 row vertically keeps the same east-edge resize command.
    const drifted = movePointerInteraction(
      applied,
      moveInput({ point: { x: 145, y: 145 }, cell: { x: 14, y: 7 } }),
    );
    expect(drifted.state).toMatchObject({
      status: "applied",
      currentCell: { x: 14, y: 7 },
      pointerPoint: { x: 145, y: 145 },
      preview: { picture: { text: "ab", owners: [[1, 1]] }, geometry: GEOMETRY },
    });
    expect(finishPointerInteraction(drifted.state).commit).toEqual({
      command: { kind: "resize", id: 1, by: { dx: 1, dy: 0 } },
      shapeId: 1,
    });

    const invalid = applyPreviewToPointer(widened.state, widened.previewCommand as Command, {
      kind: "invalid",
      reason: "blocked",
    });
    const driftedInvalid = movePointerInteraction(
      invalid,
      moveInput({ point: { x: 145, y: 145 }, cell: { x: 14, y: 7 } }),
    );
    expect(driftedInvalid.state).toMatchObject({ status: "invalid", preview: null });
    expect(finishPointerInteraction(driftedInvalid.state).commit).toBeNull();
  });

  it("0043-A8: cancellation returns to idle and releases capture only after an active drag", () => {
    expect(cancelPointerInteraction(IDLE_POINTER_STATE)).toEqual({
      state: IDLE_POINTER_STATE,
      release: false,
    });
    expect(cancelPointerInteraction(started())).toEqual({
      state: IDLE_POINTER_STATE,
      release: false,
    });
    const dragging = movePointerInteraction(
      started(),
      moveInput({ client: { x: 130, y: 100 }, cell: { x: 13, y: 6 } }),
    ).state;
    expect(cancelPointerInteraction(dragging)).toEqual({
      state: IDLE_POINTER_STATE,
      release: true,
    });
    const resizing = started({ selectedShapeId: 1, cell: { x: 10, y: 5 } });
    expect(cancelPointerInteraction(resizing)).toEqual({
      state: IDLE_POINTER_STATE,
      release: true,
    });
  });

  it("0043-A2 0043-A4: formats move and resize drag badges and flags invalid previews", () => {
    expect(dragBadgeForState(IDLE_POINTER_STATE)).toBeNull();
    expect(dragBadgeForState(started())).toBeNull();

    const moving = movePointerInteraction(
      started(),
      moveInput({ client: { x: 130, y: 100 }, cell: { x: 13, y: 6 } }),
    ).state;
    expect(dragBadgeForState(moving)).toEqual({ text: "(12, 5)", invalid: false });

    const resizing = started({ selectedShapeId: 1, cell: { x: 13, y: 7 } });
    const movedResize = movePointerInteraction(resizing, moveInput({ cell: { x: 15, y: 8 } }));
    expect(dragBadgeForState(movedResize.state)).toEqual({ text: "6 × 4", invalid: false });
    const command = movedResize.previewCommand;
    if (command === null) {
      throw new Error("expected a resize command");
    }
    const invalidState = applyPreviewToPointer(movedResize.state, command, {
      kind: "invalid",
      reason: "bad",
    });
    expect(dragBadgeForState(invalidState)).toEqual({ text: "6 × 4", invalid: true });

    const lineResize = started({
      selectedShapeId: 2,
      cell: { x: 4, y: 0 },
      ownerShapeId: 2,
    });
    const extended = movePointerInteraction(lineResize, moveInput({ cell: { x: 8, y: 0 } }));
    expect(dragBadgeForState(extended.state)).toEqual({ text: "len 9", invalid: false });
    const verticalResize = started({
      selectedShapeId: 4,
      cell: { x: 0, y: 6 },
      ownerShapeId: 4,
      geometry: createPictureGeometry([
        {
          id: 4,
          kind: "line",
          bounds: { x: 0, y: 4, width: 1, height: 3 },
          orientation: "vertical",
          anchors: [] as never,
        },
      ]),
    });
    const stretched = movePointerInteraction(verticalResize, moveInput({ cell: { x: 0, y: 9 } }));
    expect(dragBadgeForState(stretched.state)).toEqual({ text: "len 6", invalid: false });
  });

  it("0043-A2: compares commands structurally", () => {
    expect(samePointerCommand(null, null)).toBe(true);
    expect(samePointerCommand({ kind: "clear" }, { kind: "clear" })).toBe(true);
    expect(samePointerCommand({ kind: "clear" }, null)).toBe(false);
    expect(
      samePointerCommand(
        { kind: "move", id: 1, by: { dx: 1, dy: 0 } },
        { kind: "move", id: 1, by: { dx: 2, dy: 0 } },
      ),
    ).toBe(false);
  });
});

describe("pointer interaction line endpoint auto-orientation (spec 0048)", () => {
  it("0048-A2 0048-A3: rotates around the fixed pivot and reports the target len while keeping the original selection", () => {
    // Horizontal line id 2 spans (0,0)-(4,0); dragging the east handle to (0,7) makes it vertical.
    const resizing = started({ selectedShapeId: 2, cell: { x: 4, y: 0 }, ownerShapeId: 2 });
    const rotated = movePointerInteraction(resizing, moveInput({ cell: { x: 0, y: 7 } }));
    expect(rotated.previewCommand).toEqual({
      kind: "batch",
      commands: [
        { kind: "rotateLine", id: 2 },
        { kind: "resize", id: 2, by: { dx: 0, dy: 3 } },
      ],
    });
    expect(dragBadgeForState(rotated.state)).toEqual({ text: "len 8", invalid: false });
    expect(rotated.state).toMatchObject({
      kind: "draggingResize",
      currentCell: { x: 0, y: 7 },
      selection: { kind: "line", orientation: "horizontal" },
    });

    // Same length on the new axis: rotateLine alone, badge still reports the target length.
    const rotatedOnly = movePointerInteraction(resizing, moveInput({ cell: { x: 0, y: 4 } }));
    expect(rotatedOnly.previewCommand).toEqual({ kind: "rotateLine", id: 2 });
    expect(dragBadgeForState(rotatedOnly.state)).toEqual({ text: "len 5", invalid: false });

    const invalid = applyPreviewToPointer(rotated.state, rotated.previewCommand as Command, {
      kind: "invalid",
      reason: "blocked",
    });
    expect(dragBadgeForState(invalid)).toEqual({ text: "len 8", invalid: true });
  });

  it("0048-A2 0048-A4: flips a line past its pivot and extends a unit line in multiple directions", () => {
    // East handle of horizontal line id 2 dragged left past the west pivot to (-3, 0).
    const resizing = started({ selectedShapeId: 2, cell: { x: 4, y: 0 }, ownerShapeId: 2 });
    const flipped = movePointerInteraction(resizing, moveInput({ cell: { x: -3, y: 0 } }));
    expect(flipped.previewCommand).toEqual({
      kind: "batch",
      commands: [
        { kind: "move", id: 2, by: { dx: -3, dy: 0 } },
        { kind: "resize", id: 2, by: { dx: -1, dy: 0 } },
      ],
    });
    expect(dragBadgeForState(flipped.state)).toEqual({ text: "len 4", invalid: false });

    const unitGeometry = createPictureGeometry([
      {
        id: 4,
        kind: "line",
        bounds: { x: 0, y: 4, width: 1, height: 1 },
        orientation: "vertical",
        anchors: [] as never,
      },
    ]);
    const unit = started({
      selectedShapeId: 4,
      cell: { x: 0, y: 4 },
      ownerShapeId: 4,
      geometry: unitGeometry,
    });
    const extended = movePointerInteraction(unit, moveInput({ cell: { x: 0, y: 8 } }));
    expect(extended.previewCommand).toEqual({ kind: "resize", id: 4, by: { dx: 0, dy: 4 } });
    expect(dragBadgeForState(extended.state)).toEqual({ text: "len 5", invalid: false });
    const sideways = movePointerInteraction(unit, moveInput({ cell: { x: 3, y: 4 } }));
    expect(sideways.previewCommand).toEqual({
      kind: "batch",
      commands: [
        { kind: "rotateLine", id: 4 },
        { kind: "resize", id: 4, by: { dx: 3, dy: 0 } },
      ],
    });
    expect(dragBadgeForState(sideways.state)).toEqual({ text: "len 4", invalid: false });
  });
});
