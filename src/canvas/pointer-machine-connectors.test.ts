import { describe, expect, it } from "vitest";
import type {
  DescriptionShape,
  ResolvedAnchor,
  ShapeGeometry,
} from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import {
  IDLE_POINTER_STATE,
  applyPreviewToPointer,
  bodyTargetFor,
  cancelPointerInteraction,
  connectorDropSnap,
  dragBadgeForState,
  finishPointerInteraction,
  movePointerInteraction,
  startPointerInteraction,
} from "./pointer-machine.ts";
import type { PointerStartInput, PointerState } from "./pointer-machine.ts";

const CONNECTOR_SHAPES: readonly ShapeGeometry[] = [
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
    bounds: { x: 10, y: 0, width: 5, height: 3 },
    anchors: [
      { anchor: "top", cell: { x: 12, y: 0 }, leaving: "up" },
      { anchor: "right", cell: { x: 14, y: 1 }, leaving: "right" },
      { anchor: "bottom", cell: { x: 12, y: 2 }, leaving: "down" },
      { anchor: "left", cell: { x: 10, y: 1 }, leaving: "left" },
    ] as [ResolvedAnchor, ResolvedAnchor, ResolvedAnchor, ResolvedAnchor],
  },
  {
    id: 3,
    kind: "connector",
    from: { terminalCell: { x: 4, y: 1 }, anchorCell: { x: 4, y: 1 }, leaving: "right" },
    to: { terminalCell: { x: 9, y: 1 }, anchorCell: null, leaving: "left" },
  },
];
const CONNECTOR_GEOMETRY = createPictureGeometry(CONNECTOR_SHAPES);

const CONNECTOR_DESCRIPTION: DescriptionShape = {
  kind: "connector",
  id: 3,
  from: {
    at: { kind: "reference", shape: 1, anchor: "right" },
    terminal: { kind: "arm" },
  },
  to: {
    at: { kind: "point", x: 9, y: 1 },
    leaving: "left",
    terminal: { kind: "arm" },
  },
  stroke: "light",
};

const FREE_CONNECTOR_GEOMETRY = createPictureGeometry([
  {
    id: 4,
    kind: "connector",
    from: { terminalCell: { x: 0, y: 0 }, anchorCell: null, leaving: "right" },
    to: { terminalCell: { x: 3, y: 0 }, anchorCell: null, leaving: "left" },
  },
]);

function startInput(overrides: Partial<PointerStartInput> = {}): PointerStartInput {
  return {
    pointerId: 1,
    client: { x: 100, y: 100 },
    point: { x: 100, y: 100 },
    projection: {
      camera: { panX: 0, panY: 0, zoomIndex: 2 },
      metrics: { charWidth: 10, lineHeight: 20 },
    },
    cell: { x: 4, y: 1 },
    button: 0,
    spacePressed: false,
    mutationsLocked: false,
    selectedShapeId: null,
    selectedDescription: null,
    ownerShapeId: null,
    geometry: CONNECTOR_GEOMETRY,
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

function terminalStart(cell: { x: number; y: number }, overrides: Partial<PointerStartInput> = {}) {
  return started({
    selectedShapeId: 3,
    selectedDescription: CONNECTOR_DESCRIPTION,
    geometry: CONNECTOR_GEOMETRY,
    cell,
    ownerShapeId: 3,
    ...overrides,
  });
}

function moveInput(cell: { x: number; y: number } | null) {
  return {
    pointerId: 1,
    client: { x: 120, y: 100 },
    point: { x: 120, y: 100 },
    cell,
  };
}

function previewApplied(): {
  kind: "applied";
  affected: number;
  picture: { text: string; owners: (number | null)[][] };
  geometry: typeof CONNECTOR_GEOMETRY;
} {
  return {
    kind: "applied",
    affected: 3,
    picture: { text: "ab", owners: [] },
    geometry: CONNECTOR_GEOMETRY,
  };
}

describe("pointer interaction state machine — connector terminals (spec 0044)", () => {
  it("provides a drop target only for a non-invalid connector drag with a destination snap", () => {
    const geometry = CONNECTOR_GEOMETRY;
    const creation = started({ activeTool: "connector" });
    const free = movePointerInteraction(creation, { ...moveInput({ x: 7, y: 8 }), geometry });
    expect(connectorDropSnap(free.state)).toBeNull();
    const sameAnchor = movePointerInteraction(creation, { ...moveInput({ x: 5, y: 1 }), geometry });
    expect(connectorDropSnap(sameAnchor.state)).toBeNull();

    const target = { targetId: 2, anchor: "top", exact: true };
    const overTarget = { ...moveInput({ x: 12, y: 0 }), geometry };
    const snappedCreation = movePointerInteraction(creation, overTarget);
    expect(connectorDropSnap(snappedCreation.state)).toMatchObject(target);
    const terminal = terminalStart({ x: 4, y: 1 });
    const snappedTerminal = movePointerInteraction(terminal, overTarget);
    expect(connectorDropSnap(snappedTerminal.state)).toMatchObject(target);
    if (snappedTerminal.previewCommand === null) {
      throw new Error("expected a hang command");
    }
    const refused = applyPreviewToPointer(snappedTerminal.state, snappedTerminal.previewCommand, {
      kind: "invalid",
      reason: "Endpoint blocked",
    });
    expect(connectorDropSnap(refused)).toBeNull();
    expect(connectorDropSnap(IDLE_POINTER_STATE)).toBeNull();
  });

  it("0044-A1: a press on a selected connector terminal starts a terminal drag with its original reference", () => {
    const fromState = terminalStart({ x: 4, y: 1 });
    expect(fromState).toMatchObject({
      kind: "draggingTerminal",
      shapeId: 3,
      end: "from",
      original: { target: 1, anchor: "right" },
      status: "pending",
      command: null,
      snap: null,
      nearby: [],
    });
    const toState = terminalStart({ x: 9, y: 1 });
    expect(toState).toMatchObject({ kind: "draggingTerminal", end: "to", original: null });
    expect(terminalStart({ x: 20, y: 20 })).toEqual(IDLE_POINTER_STATE);
    expect(
      started({
        selectedShapeId: 3,
        selectedDescription: null,
        geometry: CONNECTOR_GEOMETRY,
        cell: { x: 4, y: 1 },
        ownerShapeId: 3,
      }),
    ).toMatchObject({ kind: "draggingTerminal", end: "from", original: null });
    const freeBody = started({
      geometry: FREE_CONNECTOR_GEOMETRY,
      cell: { x: 1, y: 0 },
      ownerShapeId: 4,
    });
    expect(freeBody).toMatchObject({ kind: "pendingMove", moveKind: "connector" });
  });

  it("0044-A2 0044-A3 0044-A5: moving a terminal onto a new anchor previews a hang with nearby anchors and snap badge", () => {
    const state = terminalStart({ x: 4, y: 1 });
    const result = movePointerInteraction(state, {
      ...moveInput({ x: 12, y: 0 }),
      geometry: CONNECTOR_GEOMETRY,
    });
    expect(result.previewCommand).toEqual({
      kind: "hang",
      id: 3,
      end: "from",
      target: 2,
      anchor: "top",
    });
    expect(result.state).toMatchObject({
      kind: "draggingTerminal",
      status: "pending",
      command: { kind: "hang", id: 3, end: "from", target: 2, anchor: "top" },
      snap: { targetId: 2, anchor: "top", cell: { x: 12, y: 0 }, exact: true },
      nearby: [
        { targetId: 2, anchor: "top", cell: { x: 12, y: 0 }, leaving: "up" },
        { targetId: 2, anchor: "right", cell: { x: 14, y: 1 }, leaving: "right" },
        { targetId: 2, anchor: "bottom", cell: { x: 12, y: 2 }, leaving: "down" },
        { targetId: 2, anchor: "left", cell: { x: 10, y: 1 }, leaving: "left" },
      ],
    });
    expect(dragBadgeForState(result.state)).toEqual({ text: "from → #2 top", invalid: false });

    const command = result.previewCommand;
    if (command === null) {
      throw new Error("expected a hang command");
    }
    const applied = applyPreviewToPointer(result.state, command, previewApplied());
    expect(finishPointerInteraction(applied)).toMatchObject({
      release: true,
      suppressClick: true,
      commit: { command, shapeId: 3 },
      selectShapeId: 3,
    });

    // Crossing from anchor.cell + leaving onto anchor.cell yields the same hang command;
    // both applied and invalid preview statuses stay intact instead of resetting to pending.
    const adjacent = movePointerInteraction(state, {
      ...moveInput({ x: 9, y: 1 }),
      geometry: CONNECTOR_GEOMETRY,
    });
    expect(adjacent.previewCommand).toEqual({
      kind: "hang",
      id: 3,
      end: "from",
      target: 2,
      anchor: "left",
    });
    const adjacentCommand = adjacent.previewCommand;
    if (adjacentCommand === null) {
      throw new Error("expected a hang command");
    }
    const appliedAdjacent = applyPreviewToPointer(
      adjacent.state,
      adjacentCommand,
      previewApplied(),
    );
    const exactAfterAdjacent = movePointerInteraction(appliedAdjacent, {
      ...moveInput({ x: 10, y: 1 }),
      geometry: CONNECTOR_GEOMETRY,
    });
    expect(exactAfterAdjacent.state).toMatchObject({
      status: "applied",
      snap: { targetId: 2, anchor: "left", cell: { x: 10, y: 1 }, exact: true },
      preview: { picture: { text: "ab", owners: [] }, geometry: CONNECTOR_GEOMETRY },
    });
    expect(finishPointerInteraction(exactAfterAdjacent.state).commit).toEqual({
      command: adjacentCommand,
      shapeId: 3,
    });

    const invalidAdjacent = applyPreviewToPointer(adjacent.state, adjacentCommand, {
      kind: "invalid",
      reason: "blocked",
    });
    const exactAfterInvalid = movePointerInteraction(invalidAdjacent, {
      ...moveInput({ x: 10, y: 1 }),
      geometry: CONNECTOR_GEOMETRY,
    });
    expect(exactAfterInvalid.state).toMatchObject({ status: "invalid", preview: null });
    expect(dragBadgeForState(exactAfterInvalid.state)).toEqual({
      text: "from · blocked",
      invalid: true,
    });
    expect(finishPointerInteraction(exactAfterInvalid.state).commit).toBeNull();
  });

  it("0044-A6: moving a terminal into free space previews setEndpointPoint without leaving", () => {
    const state = terminalStart({ x: 4, y: 1 });
    const result = movePointerInteraction(state, {
      ...moveInput({ x: 9, y: 5 }),
      geometry: CONNECTOR_GEOMETRY,
    });
    expect(result.previewCommand).toEqual({
      kind: "setEndpointPoint",
      id: 3,
      end: "from",
      at: { x: 9, y: 5 },
    });
    const command = result.previewCommand;
    if (command === null) {
      throw new Error("expected a setEndpointPoint command");
    }
    expect("leaving" in command).toBe(false);
    expect(result.state).toMatchObject({
      snap: null,
      nearby: [
        { targetId: 2, anchor: "top" },
        { targetId: 2, anchor: "right" },
        { targetId: 2, anchor: "bottom" },
        { targetId: 2, anchor: "left" },
      ],
    });
    expect(dragBadgeForState(result.state)).toEqual({ text: "from (9, 5)", invalid: false });

    const invalidState = applyPreviewToPointer(result.state, command, {
      kind: "invalid",
      reason: "blocked",
    });
    expect(dragBadgeForState(invalidState)).toEqual({ text: "from · blocked", invalid: true });
    expect(finishPointerInteraction(invalidState).commit).toBeNull();
  });

  it("0044-A4: dropping an attached terminal onto its original reference is a protective no-op", () => {
    const geometry = createPictureGeometry([
      ...CONNECTOR_SHAPES.slice(0, 2),
      {
        id: 3,
        kind: "connector",
        from: { terminalCell: { x: 5, y: 1 }, anchorCell: { x: 4, y: 1 }, leaving: "right" },
        to: null,
      },
    ]);
    const state = started({
      selectedShapeId: 3,
      selectedDescription: CONNECTOR_DESCRIPTION,
      geometry,
      cell: { x: 5, y: 1 },
      ownerShapeId: 3,
    });
    expect(state).toMatchObject({
      kind: "draggingTerminal",
      original: { target: 1, anchor: "right" },
    });
    const result = movePointerInteraction(state, {
      ...moveInput({ x: 4, y: 1 }),
      geometry,
    });
    expect(result.previewCommand).toBeNull();
    expect(result.state).toMatchObject({
      kind: "draggingTerminal",
      status: "noop",
      command: null,
      noop: true,
      snap: { targetId: 1, anchor: "right", exact: true },
    });
    expect(dragBadgeForState(result.state)).toEqual({ text: "from → #1 right", invalid: false });
    expect(finishPointerInteraction(result.state).commit).toBeNull();
  });

  it("0044-A2: without geometry a terminal drag still emits setEndpointPoint and no nearby anchors", () => {
    const state = terminalStart({ x: 4, y: 1 });
    const result = movePointerInteraction(state, {
      ...moveInput({ x: 7, y: 1 }),
      geometry: null,
    });
    expect(result.previewCommand).toEqual({
      kind: "setEndpointPoint",
      id: 3,
      end: "from",
      at: { x: 7, y: 1 },
    });
    expect(result.state).toMatchObject({ nearby: [], snap: null });
  });

  it("0044-A7: only connectors with both endpoints free can start a body drag with a signed delta badge", () => {
    expect(bodyTargetFor(CONNECTOR_GEOMETRY, 3)).toBeNull();
    expect(bodyTargetFor(CONNECTOR_GEOMETRY, 1)).toEqual({
      shapeId: 1,
      moveKind: "shape",
      bounds: { x: 0, y: 0, width: 5, height: 3 },
    });
    expect(bodyTargetFor(FREE_CONNECTOR_GEOMETRY, 4)).toEqual({
      shapeId: 4,
      moveKind: "connector",
      bounds: { x: 0, y: 0, width: 4, height: 1 },
    });
    expect(
      bodyTargetFor(
        createPictureGeometry([
          {
            id: 5,
            kind: "connector",
            from: null,
            to: { terminalCell: { x: 1, y: 1 }, anchorCell: null, leaving: "left" },
          },
        ]),
        5,
      ),
    ).toBeNull();
    expect(bodyTargetFor(CONNECTOR_GEOMETRY, 99)).toBeNull();

    const attachedBody = started({
      geometry: CONNECTOR_GEOMETRY,
      cell: { x: 4, y: 1 },
      ownerShapeId: 3,
    });
    expect(attachedBody).toEqual(IDLE_POINTER_STATE);

    const pending = started({
      geometry: FREE_CONNECTOR_GEOMETRY,
      cell: { x: 1, y: 0 },
      ownerShapeId: 4,
    });
    expect(pending).toMatchObject({ kind: "pendingMove", shapeId: 4, moveKind: "connector" });
    const dragging = movePointerInteraction(pending, moveInput({ x: 3, y: 0 }));
    expect(dragging.previewCommand).toEqual({ kind: "move", id: 4, by: { dx: 2, dy: 0 } });
    expect(dragBadgeForState(dragging.state)).toEqual({ text: "(+2, 0)", invalid: false });
  });

  it("0044-A7 0044-A9: an invalid preview during a free connector body drag marks the badge invalid and commits nothing", () => {
    const pending = started({
      geometry: FREE_CONNECTOR_GEOMETRY,
      cell: { x: 1, y: 0 },
      ownerShapeId: 4,
    });
    const dragging = movePointerInteraction(pending, moveInput({ x: 3, y: 0 }));
    const command = dragging.previewCommand;
    if (command === null) {
      throw new Error("expected a move command");
    }
    const invalid = applyPreviewToPointer(dragging.state, command, {
      kind: "invalid",
      reason: "blocked",
    });
    expect(dragBadgeForState(invalid)).toEqual({ text: "(+2, 0)", invalid: true });
    expect(finishPointerInteraction(invalid).commit).toBeNull();
  });

  it("0044-A8: cancelling a terminal drag returns to idle and releases capture", () => {
    const state = terminalStart({ x: 4, y: 1 });
    expect(cancelPointerInteraction(state)).toEqual({
      state: IDLE_POINTER_STATE,
      release: true,
    });
  });

  it("0044-A7: connector move command commits one move shape id on release", () => {
    const pending = started({
      geometry: FREE_CONNECTOR_GEOMETRY,
      cell: { x: 1, y: 0 },
      ownerShapeId: 4,
    });
    const dragging = movePointerInteraction(pending, moveInput({ x: 3, y: 0 }));
    const command = dragging.previewCommand;
    if (command === null) {
      throw new Error("expected a move command");
    }
    const applied = applyPreviewToPointer(dragging.state, command, {
      ...previewApplied(),
      affected: 4,
    });
    expect(finishPointerInteraction(applied).commit).toEqual({ command, shapeId: 4 });
    expect(command.kind).toBe("move");
  });
});
