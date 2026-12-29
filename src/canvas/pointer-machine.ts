import type {
  Bounds,
  Command,
  PictureGeometry,
  Pos,
  RenderedPicture,
  SessionPreviewResult,
} from "../session/diagram-session.ts";
import type { ScreenPoint } from "./camera.ts";
import { exceedsPanThreshold } from "./camera.ts";
import {
  buildMoveCommand,
  buildResizeCommand,
  formatBoxResizeBadge,
  formatLineResizeBadge,
  formatMoveBadge,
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

export interface PendingMoveState {
  kind: "pendingMove";
  pointerId: number;
  shapeId: number;
  startClient: ScreenPoint;
  startCell: Pos;
  currentCell: Pos;
  startBounds: Bounds;
}

export interface DraggingMoveState {
  kind: "draggingMove";
  pointerId: number;
  shapeId: number;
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

export type PointerState =
  IdlePointerState | PendingMoveState | DraggingMoveState | DraggingResizeState;

export type DraggingPointerState = DraggingMoveState | DraggingResizeState;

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
  return state.kind === "draggingMove" || state.kind === "draggingResize";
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
export function bodyShapeFor(
  geometry: PictureGeometry | null,
  ownerShapeId: number | null,
): number | null {
  if (geometry === null || ownerShapeId === null) {
    return null;
  }
  const shape = geometry.get(ownerShapeId);
  return shape !== undefined && (shape.kind === "box" || shape.kind === "line")
    ? ownerShapeId
    : null;
}

// 0043-A7 0043-A10: classifies a pointerdown. Pan wins over everything; a selected box or
// line handle starts a resize immediately; a body enters pendingMove; everything else is
// left for native click and double-click.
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
  }
  const ownerShapeId = bodyShapeFor(input.geometry, input.ownerShapeId);
  const ownerShape = ownerShapeId === null ? undefined : input.geometry?.get(ownerShapeId);
  if (ownerShapeId === null || ownerShape === undefined || ownerShape.kind === "connector") {
    return { kind: "started", state: IDLE_POINTER_STATE };
  }
  return {
    kind: "started",
    state: {
      kind: "pendingMove",
      pointerId: input.pointerId,
      shapeId: ownerShapeId,
      startClient: input.client,
      startCell: cell,
      currentCell: cell,
      startBounds: { ...ownerShape.bounds },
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
  previous: DraggingMoveState | DraggingResizeState,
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
  return resizeDragUpdate(state, input.cell, input.point);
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

// 0043-A2 0043-A4: compact badge text during an active drag.
export function dragBadgeForState(state: PointerState): DragBadge | null {
  if (state.kind === "draggingMove") {
    return {
      text: formatMoveBadge(moveBadgeTarget(state)),
      invalid: state.status === "invalid",
    };
  }
  if (state.kind === "draggingResize") {
    return resizeBadge(state);
  }
  return null;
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
