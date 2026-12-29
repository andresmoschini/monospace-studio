import type {
  Bounds,
  Command,
  DescriptionShape,
  End,
  PictureGeometry,
  Pos,
  RenderedPicture,
  SessionPreviewResult,
  ShapeGeometry,
} from "../session/diagram-session.ts";
import type { ScreenPoint } from "./camera.ts";
import { exceedsPanThreshold } from "./camera.ts";
import { originalEndpointReference, nearbyAnchors, planTerminalDrop } from "./connector-snap.ts";
import type { NearbyAnchor, OriginalEndpointReference, SnapTarget } from "./connector-snap.ts";
import {
  buildMoveCommand,
  buildResizeCommand,
  formatBoxResizeBadge,
  formatLineResizeBadge,
  formatMoveBadge,
  formatSignedDeltaBadge,
  formatTerminalBadge,
  hitTestConnectorTerminal,
  hitTestResizeHandle,
  pointerOverlaySelection,
  resizedBounds,
} from "./pointer-overlay.ts";
import type { PointerOverlaySelection, ResizeHandle } from "./pointer-overlay.ts";

export const DRAG_THRESHOLD_PX = 4;

export type DragStatus = "pending" | "applied" | "noop" | "invalid";

export interface ActivePreview {
  picture: RenderedPicture;
  geometry: PictureGeometry;
}

export interface IdlePointerState {
  kind: "idle";
}

export type MoveKind = "shape" | "connector";

export interface PendingMoveState {
  kind: "pendingMove";
  pointerId: number;
  shapeId: number;
  moveKind: MoveKind;
  startClient: ScreenPoint;
  startCell: Pos;
  currentCell: Pos;
  startBounds: Bounds;
}

export interface DraggingMoveState {
  kind: "draggingMove";
  pointerId: number;
  shapeId: number;
  moveKind: MoveKind;
  startBounds: Bounds;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  status: DragStatus;
  command: Command | null;
  preview: ActivePreview | null;
}

export interface DraggingResizeState {
  kind: "draggingResize";
  pointerId: number;
  shapeId: number;
  handle: ResizeHandle;
  selection: PointerOverlaySelection;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  status: DragStatus;
  command: Command | null;
  preview: ActivePreview | null;
}

export interface DraggingTerminalState {
  kind: "draggingTerminal";
  pointerId: number;
  shapeId: number;
  end: End;
  original: OriginalEndpointReference | null;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  status: DragStatus;
  command: Command | null;
  preview: ActivePreview | null;
  snap: SnapTarget | null;
  noop: boolean;
  nearby: NearbyAnchor[];
}

export type PointerState =
  | IdlePointerState
  | PendingMoveState
  | DraggingMoveState
  | DraggingResizeState
  | DraggingTerminalState;

export type DraggingPointerState = DraggingMoveState | DraggingResizeState | DraggingTerminalState;

export const IDLE_POINTER_STATE: PointerState = { kind: "idle" };

export interface PointerStartInput {
  pointerId: number;
  client: ScreenPoint;
  point: ScreenPoint;
  cell: Pos | null;
  button: number;
  spacePressed: boolean;
  mutationsLocked: boolean;
  pickModeActive: boolean;
  selectedShapeId: number | null;
  selectedDescription: DescriptionShape | null;
  ownerShapeId: number | null;
  geometry: PictureGeometry | null;
}

export type PointerStartResult =
  { kind: "pan" } | { kind: "ignored" } | { kind: "started"; state: PointerState };

export interface PointerMoveInput {
  pointerId: number;
  client: ScreenPoint;
  point: ScreenPoint;
  cell: Pos | null;
  geometry?: PictureGeometry | null;
}

export interface PointerMoveResult {
  state: PointerState;
  capture: boolean;
  previewCommand: Command | null;
}

export interface PointerFinishResult {
  state: PointerState;
  release: boolean;
  suppressClick: boolean;
  commit: { command: Command; shapeId: number } | null;
  selectShapeId: number | null;
}

export interface PointerCancelResult {
  state: PointerState;
  release: boolean;
}

export interface DragBadge {
  text: string;
  invalid: boolean;
}

// 0043-A7: Space + drag and middle-button drag always pan, even over a shape or handle.
export function shouldPanPointer(button: number, spacePressed: boolean): boolean {
  return button === 1 || (button === 0 && spacePressed);
}

export function isDraggingPointer(state: PointerState): state is DraggingPointerState {
  return (
    state.kind === "draggingMove" ||
    state.kind === "draggingResize" ||
    state.kind === "draggingTerminal"
  );
}

export function hasActivePointerDrag(state: PointerState): boolean {
  return state.kind !== "idle";
}

export function pointerPointForState(state: PointerState): ScreenPoint | null {
  return isDraggingPointer(state) ? state.pointerPoint : null;
}

function sameCell(a: Pos, b: Pos): boolean {
  return a.x === b.x && a.y === b.y;
}

function selectionFor(
  geometry: PictureGeometry | null,
  shapeId: number | null,
): PointerOverlaySelection | null {
  if (geometry === null || shapeId === null) {
    return null;
  }
  return pointerOverlaySelection(geometry.get(shapeId) ?? null);
}

// 0043-A2 0043-A10: only box and line bodies start a pending move; locks and pick modes
// disable starting any drag, while clicks keep selecting.
export interface BodyTarget {
  shapeId: number;
  moveKind: MoveKind;
  bounds: Bounds;
}

function connectorBounds(geometry: Extract<ShapeGeometry, { kind: "connector" }>): Bounds {
  const cells = [geometry.from?.terminalCell, geometry.to?.terminalCell].filter(
    (cell): cell is Pos => cell !== undefined,
  );
  const xs = cells.map((cell) => cell.x);
  const ys = cells.map((cell) => cell.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX + 1,
    height: Math.max(...ys) - minY + 1,
  };
}

// 0044-A7: a connector body drags only when both endpoints resolve as free points.
export function bodyTargetFor(
  geometry: PictureGeometry | null,
  ownerShapeId: number | null,
): BodyTarget | null {
  if (geometry === null || ownerShapeId === null) {
    return null;
  }
  const shape = geometry.get(ownerShapeId);
  if (shape === undefined) {
    return null;
  }
  if (shape.kind === "box" || shape.kind === "line") {
    return { shapeId: ownerShapeId, moveKind: "shape", bounds: { ...shape.bounds } };
  }
  if (
    shape.from === null ||
    shape.to === null ||
    shape.from.anchorCell !== null ||
    shape.to.anchorCell !== null
  ) {
    return null;
  }
  return { shapeId: ownerShapeId, moveKind: "connector", bounds: connectorBounds(shape) };
}

export function bodyShapeFor(
  geometry: PictureGeometry | null,
  ownerShapeId: number | null,
): number | null {
  return bodyTargetFor(geometry, ownerShapeId)?.shapeId ?? null;
}

// 0043-A7 0043-A10 0044-A1: classifies a pointerdown. Pan wins over everything; a selected
// box/line handle starts a resize, a selected connector terminal starts a terminal drag, a
// body enters pendingMove; everything else is left for native click and double-click.
export function startPointerInteraction(input: PointerStartInput): PointerStartResult {
  if (shouldPanPointer(input.button, input.spacePressed)) {
    return { kind: "pan" };
  }
  if (input.button !== 0) {
    return { kind: "ignored" };
  }
  if (input.cell === null || input.mutationsLocked || input.pickModeActive) {
    return { kind: "started", state: IDLE_POINTER_STATE };
  }
  return startHandleOrBody(input, input.cell);
}

function startTerminalState(input: PointerStartInput, cell: Pos, end: End): DraggingTerminalState {
  const description = input.selectedDescription;
  const original =
    description?.kind === "connector" ? originalEndpointReference(description[end]) : null;
  return {
    kind: "draggingTerminal",
    pointerId: input.pointerId,
    shapeId: input.selectedShapeId ?? 0,
    end,
    original,
    startCell: cell,
    currentCell: cell,
    pointerPoint: input.point,
    status: "pending",
    command: null,
    preview: null,
    snap: null,
    noop: false,
    nearby: [],
  };
}

function startResizeState(
  input: PointerStartInput,
  cell: Pos,
  selection: PointerOverlaySelection,
  handle: ResizeHandle,
): DraggingResizeState {
  return {
    kind: "draggingResize",
    pointerId: input.pointerId,
    shapeId: input.selectedShapeId ?? 0,
    handle,
    selection,
    startCell: cell,
    currentCell: cell,
    pointerPoint: input.point,
    status: "pending",
    command: null,
    preview: null,
  };
}

function startHandleOrBody(input: PointerStartInput, cell: Pos): PointerStartResult {
  if (input.selectedShapeId !== null) {
    const selection = selectionFor(input.geometry, input.selectedShapeId);
    const handle = selection === null ? null : hitTestResizeHandle(selection, cell);
    if (selection !== null && handle !== null) {
      return {
        kind: "started",
        state: startResizeState(input, cell, selection, handle),
      };
    }
    const connectorGeometry = input.geometry?.get(input.selectedShapeId) ?? null;
    if (connectorGeometry !== null && connectorGeometry.kind === "connector") {
      const end = hitTestConnectorTerminal(connectorGeometry, cell);
      if (end !== null) {
        return { kind: "started", state: startTerminalState(input, cell, end) };
      }
    }
  }
  const target = bodyTargetFor(input.geometry, input.ownerShapeId);
  if (target === null) {
    return { kind: "started", state: IDLE_POINTER_STATE };
  }
  return {
    kind: "started",
    state: {
      kind: "pendingMove",
      pointerId: input.pointerId,
      shapeId: target.shapeId,
      moveKind: target.moveKind,
      startClient: input.client,
      startCell: cell,
      currentCell: cell,
      startBounds: target.bounds,
    },
  };
}

// 0043-A2 0043-A3: a pending move becomes an active drag only after crossing ~4 px; before
// that the press stays a plain click/double-click.
function advancePendingMove(state: PendingMoveState, input: PointerMoveInput): PointerMoveResult {
  if (!exceedsPanThreshold(state.startClient, input.client, DRAG_THRESHOLD_PX)) {
    return { state, capture: false, previewCommand: null };
  }
  const targetCell = input.cell ?? state.startCell;
  const command = buildMoveCommand(state.shapeId, state.startCell, targetCell);
  const next: DraggingMoveState = {
    kind: "draggingMove",
    pointerId: state.pointerId,
    shapeId: state.shapeId,
    moveKind: state.moveKind,
    startBounds: state.startBounds,
    startCell: state.startCell,
    currentCell: targetCell,
    pointerPoint: input.point,
    status: command === null ? "noop" : "pending",
    command,
    preview: null,
  };
  return { state: next, capture: true, previewCommand: command };
}

function preservedPreview(
  previous: DraggingMoveState | DraggingResizeState | DraggingTerminalState,
  command: Command,
): { status: DragStatus; preview: ActivePreview | null } {
  if (samePointerCommand(previous.command, command)) {
    return { status: previous.status, preview: previous.preview };
  }
  return { status: "pending", preview: null };
}

function moveDragUpdate(
  state: DraggingMoveState,
  cell: Pos,
  point: ScreenPoint,
): PointerMoveResult {
  const command = buildMoveCommand(state.shapeId, state.startCell, cell);
  if (command === null) {
    const cleared: DraggingMoveState = {
      ...state,
      currentCell: cell,
      pointerPoint: point,
      status: "noop",
      command: null,
      preview: null,
    };
    return { state: cleared, capture: false, previewCommand: null };
  }
  const { status, preview } = preservedPreview(state, command);
  const next: DraggingMoveState = {
    ...state,
    currentCell: cell,
    pointerPoint: point,
    status,
    command,
    preview,
  };
  return { state: next, capture: false, previewCommand: command };
}

function resizeDragUpdate(
  state: DraggingResizeState,
  cell: Pos,
  point: ScreenPoint,
): PointerMoveResult {
  const raw = { dx: cell.x - state.startCell.x, dy: cell.y - state.startCell.y };
  const command = buildResizeCommand(state.shapeId, state.selection, state.handle, raw);
  if (command === null) {
    const cleared: DraggingResizeState = {
      ...state,
      currentCell: cell,
      pointerPoint: point,
      status: "noop",
      command: null,
      preview: null,
    };
    return { state: cleared, capture: false, previewCommand: null };
  }
  const { status, preview } = preservedPreview(state, command);
  const next: DraggingResizeState = {
    ...state,
    currentCell: cell,
    pointerPoint: point,
    status,
    command,
    preview,
  };
  return { state: next, capture: false, previewCommand: command };
}

// 0043-A2 0043-A6: evaluates a pointer move; previews are requested only when the discrete
// cell changes, and entering an active drag requests defensive capture.
export function movePointerInteraction(
  state: PointerState,
  input: PointerMoveInput,
): PointerMoveResult {
  if (state.kind === "idle" || state.pointerId !== input.pointerId) {
    return { state, capture: false, previewCommand: null };
  }
  if (state.kind === "pendingMove") {
    return advancePendingMove(state, input);
  }
  if (input.cell === null || sameCell(input.cell, state.currentCell)) {
    return { state, capture: false, previewCommand: null };
  }
  if (state.kind === "draggingMove") {
    return moveDragUpdate(state, input.cell, input.point);
  }
  if (state.kind === "draggingResize") {
    return resizeDragUpdate(state, input.cell, input.point);
  }
  return terminalDragUpdate(state, input.cell, input.point, input.geometry ?? null);
}

function terminalDragUpdate(
  state: DraggingTerminalState,
  cell: Pos,
  point: ScreenPoint,
  geometry: PictureGeometry | null,
): PointerMoveResult {
  const plan =
    geometry === null
      ? {
          command: {
            kind: "setEndpointPoint" as const,
            id: state.shapeId,
            end: state.end,
            at: { ...cell },
          },
          snap: null,
          noop: false,
        }
      : planTerminalDrop(state.shapeId, state.end, cell, geometry, state.original);
  const nearby = geometry === null ? [] : nearbyAnchors(geometry, cell);
  const { status, preview } =
    plan.command === null
      ? { status: "noop" as const, preview: null }
      : preservedPreview(state, plan.command);
  const next: DraggingTerminalState = {
    ...state,
    currentCell: cell,
    pointerPoint: point,
    status,
    command: plan.command,
    preview,
    snap: plan.snap,
    noop: plan.noop,
    nearby,
  };
  return { state: next, capture: false, previewCommand: plan.command };
}

export function samePointerCommand(a: Command | null, b: Command | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// 0043-A2 0043-A9: stores the preview outcome. `applied` keeps the preview for commit;
// `noop` and `invalid` discard it so the confirmed picture stays visible and release commits
// nothing.
export function applyPreviewToPointer(
  state: PointerState,
  command: Command,
  result: SessionPreviewResult,
): PointerState {
  if (!isDraggingPointer(state)) {
    return state;
  }
  if (result.kind === "applied") {
    return {
      ...state,
      status: "applied",
      command,
      preview: { picture: result.picture, geometry: result.geometry },
    };
  }
  const status: DragStatus = result.kind === "noop" ? "noop" : "invalid";
  return { ...state, status, command, preview: null };
}

// 0043-A2 0043-A3 0043-A4 0043-A9: releasing an active drag requests one commit of the last
// valid command; a short click below the threshold commits nothing and keeps native click.
export function finishPointerInteraction(state: PointerState): PointerFinishResult {
  if (state.kind === "idle" || state.kind === "pendingMove") {
    return {
      state: IDLE_POINTER_STATE,
      release: false,
      suppressClick: false,
      commit: null,
      selectShapeId: null,
    };
  }
  const commit =
    state.status === "applied" && state.command !== null
      ? { command: state.command, shapeId: state.shapeId }
      : null;
  return {
    state: IDLE_POINTER_STATE,
    release: true,
    suppressClick: true,
    commit,
    selectShapeId: state.shapeId,
  };
}

// 0043-A8: cancels an active interaction without committing anything.
export function cancelPointerInteraction(state: PointerState): PointerCancelResult {
  return { state: IDLE_POINTER_STATE, release: isDraggingPointer(state) };
}

// 0043-A2 0043-A4 0044-A5 0044-A6 0044-A7: compact badge text during an active drag.
export function dragBadgeForState(state: PointerState): DragBadge | null {
  if (state.kind === "draggingMove") {
    return moveDragBadge(state);
  }
  if (state.kind === "draggingResize") {
    return resizeBadge(state);
  }
  if (state.kind === "draggingTerminal") {
    return formatTerminalBadge(
      state.end,
      state.currentCell,
      state.snap,
      state.status === "invalid",
    );
  }
  return null;
}

function moveDragBadge(state: DraggingMoveState): DragBadge {
  if (state.moveKind === "connector") {
    return {
      text: formatSignedDeltaBadge({
        dx: state.currentCell.x - state.startCell.x,
        dy: state.currentCell.y - state.startCell.y,
      }),
      invalid: state.status === "invalid",
    };
  }
  return {
    text: formatMoveBadge(moveBadgeTarget(state)),
    invalid: state.status === "invalid",
  };
}

function moveBadgeTarget(state: DraggingMoveState): Pos {
  return {
    x: state.startBounds.x + (state.currentCell.x - state.startCell.x),
    y: state.startBounds.y + (state.currentCell.y - state.startCell.y),
  };
}

function resizeBadge(state: DraggingResizeState): DragBadge {
  const bounds = resizedBounds(state.selection, state.command);
  const text =
    state.selection.kind === "box"
      ? formatBoxResizeBadge(bounds)
      : formatLineResizeBadge(state.selection.orientation ?? "horizontal", bounds);
  return { text, invalid: state.status === "invalid" };
}

// Effective preview for the overlay and the picture: the active preview, or null.
export function activePreviewForState(state: PointerState): ActivePreview | null {
  return isDraggingPointer(state) ? state.preview : null;
}
