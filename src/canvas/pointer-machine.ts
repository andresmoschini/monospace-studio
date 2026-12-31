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
import type { Camera, ScreenPoint } from "./camera.ts";
import { exceedsPanThreshold } from "./camera.ts";
import {
  cellDistanceToBounds,
  originalEndpointReference,
  nearbyAnchors,
  planTerminalDrop,
} from "./connector-snap.ts";
import type { NearbyAnchor, OriginalEndpointReference, SnapTarget } from "./connector-snap.ts";
import type { CellMetrics } from "./geometry.ts";
import {
  buildConnectorCreationPlan,
  buildDefaultBox,
  buildDefaultLine,
  buildDraggedBox,
  buildDraggedLine,
  connectorCreationInvalidReason,
  connectorDropReason,
  formatBoxCreationBadge,
  formatConnectorCreationBadge,
  formatLineCreationBadge,
} from "./pointer-creation.ts";
import type { ConnectorCreationPlan, CreationShapeTool, CreationTool } from "./pointer-creation.ts";
import {
  buildMoveCommand,
  buildResizeCommand,
  formatBoxResizeBadge,
  formatLineResizeBadge,
  formatMoveBadge,
  formatSignedDeltaBadge,
  formatTerminalBadge,
  hitTestConnectorTerminal,
  hitTestProjectedHandle,
  planLineResizeDrag,
  pointerOverlaySelection,
  resizedBounds,
  semanticCursor,
} from "./pointer-overlay.ts";
import type {
  CanvasCursor,
  LineHandle,
  PointerOverlaySelection,
  ResizeHandle,
} from "./pointer-overlay.ts";

export const DRAG_THRESHOLD_PX = 4;

export type DragStatus = "pending" | "applied" | "noop" | "invalid";

export interface ActivePreview {
  picture: RenderedPicture;
  geometry: PictureGeometry;
}

interface DragFeedback {
  status: DragStatus;
  preview: ActivePreview | null;
  invalidReason?: string;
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

export interface DraggingMoveState extends DragFeedback {
  kind: "draggingMove";
  pointerId: number;
  shapeId: number;
  moveKind: MoveKind;
  startBounds: Bounds;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  command: Command | null;
}

export interface DraggingResizeState extends DragFeedback {
  kind: "draggingResize";
  pointerId: number;
  shapeId: number;
  handle: ResizeHandle;
  selection: PointerOverlaySelection;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  command: Command | null;
}

export interface DraggingTerminalState extends DragFeedback {
  kind: "draggingTerminal";
  pointerId: number;
  shapeId: number;
  end: End;
  original: OriginalEndpointReference | null;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  command: Command | null;
  snap: SnapTarget | null;
  noop: boolean;
  nearby: NearbyAnchor[];
}

export interface PendingCreateState {
  kind: "pendingCreate";
  pointerId: number;
  tool: CreationShapeTool;
  startClient: ScreenPoint;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
}

export interface DraggingCreateState extends DragFeedback {
  kind: "draggingCreate";
  pointerId: number;
  tool: CreationShapeTool;
  startClient: ScreenPoint;
  startCell: Pos;
  currentCell: Pos;
  pointerPoint: ScreenPoint;
  command: Command | null;
  connectorPlan: ConnectorCreationPlan | null;
}

export type PointerState =
  | IdlePointerState
  | PendingMoveState
  | PendingCreateState
  | DraggingMoveState
  | DraggingResizeState
  | DraggingTerminalState
  | DraggingCreateState;

export type DraggingPointerState =
  DraggingMoveState | DraggingResizeState | DraggingTerminalState | DraggingCreateState;

export const IDLE_POINTER_STATE: PointerState = { kind: "idle" };

interface PointerCursorInput {
  activeTool: CreationTool;
  isPanning: boolean;
  spacePressed: boolean;
  hoverHandle: ResizeHandle | null;
  hoverMovable: boolean;
  hoverTerminal?: boolean;
}

export function cursorForPointer(state: PointerState, input: PointerCursorInput): CanvasCursor {
  let terminal: "hover" | "drag" | undefined;
  if (state.kind === "draggingTerminal") {
    terminal = "drag";
  } else if (state.kind === "idle" && input.hoverTerminal) {
    terminal = "hover";
  }
  return semanticCursor({
    activeTool: input.activeTool,
    isPanning: input.isPanning,
    spacePressed: input.spacePressed,
    resizeHandle: state.kind === "draggingResize" ? state.handle : input.hoverHandle,
    canMove: state.kind === "draggingMove" || state.kind === "pendingMove" || input.hoverMovable,
    terminal,
  });
}

interface SelectTargetInput {
  point: ScreenPoint;
  projection: { camera: Camera; metrics: CellMetrics };
  selectedShapeId: number | null;
  ownerShapeId: number | null;
  geometry: PictureGeometry | null;
}

export interface PointerStartInput extends SelectTargetInput {
  pointerId: number;
  client: ScreenPoint;
  cell: Pos | null;
  button: number;
  spacePressed: boolean;
  mutationsLocked: boolean;
  activeTool?: CreationTool;
  selectedDescription: DescriptionShape | null;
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

export type PointerFinishCreation =
  { kind: "add"; command: Command; ensureVisible: boolean } | { kind: "noop" };

export interface PointerFinishResult {
  state: PointerState;
  release: boolean;
  suppressClick: boolean;
  commit: { command: Command; shapeId: number } | null;
  selectShapeId: number | null;
  creation: PointerFinishCreation | null;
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
    state.kind === "draggingTerminal" ||
    state.kind === "draggingCreate"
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

function resizeTargetFor(input: SelectTargetInput): {
  selection: PointerOverlaySelection;
  handle: ResizeHandle;
} | null {
  if (input.selectedShapeId === null) {
    return null;
  }
  const selection = pointerOverlaySelection(input.geometry?.get(input.selectedShapeId) ?? null);
  if (selection === null) {
    return null;
  }
  const { camera, metrics } = input.projection;
  const handle = hitTestProjectedHandle(selection, input.point, camera, metrics);
  return handle === null ? null : { selection, handle };
}

// 0043-A2 0043-A10: only box and line bodies start a pending move; locks disable starting
// any drag, while clicks keep selecting.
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

function bodyTargetAt(input: SelectTargetInput, cell: Pos): BodyTarget | null {
  if (input.ownerShapeId !== null) {
    return bodyTargetFor(input.geometry, input.ownerShapeId);
  }
  if (input.selectedShapeId === null) {
    return null;
  }
  // A hollow box has unowned interior cells. Give a drag there to the selected box while
  // preserving the owner lookup for overlapping shapes and for native short clicks.
  const shape = input.geometry?.get(input.selectedShapeId);
  if (shape?.kind !== "box" || cellDistanceToBounds(cell, shape.bounds) !== 0) {
    return null;
  }
  return { shapeId: shape.id, moveKind: "shape", bounds: shape.bounds };
}

export function connectorDropSnap(state: PointerState): SnapTarget | null {
  if (state.kind === "draggingTerminal") {
    return state.status === "invalid" ? null : state.snap;
  }
  if (state.kind === "draggingCreate" && state.status !== "invalid") {
    return state.connectorPlan?.toSnap ?? null;
  }
  return null;
}

function terminalTargetAt(input: SelectTargetInput, cell: Pos): End | null {
  if (input.selectedShapeId === null) {
    return null;
  }
  return hitTestConnectorTerminal(input.geometry?.get(input.selectedShapeId) ?? null, cell);
}

export function selectCursorTargets(
  input: SelectTargetInput,
  cell: Pos,
): {
  hoverHandle: ResizeHandle | null;
  hoverMovable: boolean;
  hoverTerminal: boolean;
} {
  const resize = resizeTargetFor(input);
  const hoverTerminal = terminalTargetAt(input, cell) !== null;
  return {
    hoverHandle: resize?.handle ?? null,
    hoverMovable: resize === null && !hoverTerminal && bodyTargetAt(input, cell) !== null,
    hoverTerminal,
  };
}

// 0043-A7 0043-A10 0044-A1 0045-A2 0045-A4 0045-A5: classifies a pointerdown. Pan wins over
// everything; an active creation tool enters pendingCreate instead of touching existing shapes;
// otherwise a selected handle/terminal/body starts its drag.
export function startPointerInteraction(input: PointerStartInput): PointerStartResult {
  if (shouldPanPointer(input.button, input.spacePressed)) {
    return { kind: "pan" };
  }
  if (input.button !== 0) {
    return { kind: "ignored" };
  }
  if (input.cell === null || input.mutationsLocked) {
    return { kind: "started", state: IDLE_POINTER_STATE };
  }
  const tool = input.activeTool ?? "select";
  if (tool !== "select") {
    return { kind: "started", state: startPendingCreate(input, input.cell, tool) };
  }
  return startHandleOrBody(input, input.cell);
}

function startPendingCreate(
  input: PointerStartInput,
  cell: Pos,
  tool: CreationShapeTool,
): PointerState {
  return {
    kind: "pendingCreate",
    pointerId: input.pointerId,
    tool,
    startClient: input.client,
    startCell: cell,
    currentCell: cell,
    pointerPoint: input.point,
  };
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
  const resize = resizeTargetFor(input);
  if (resize !== null) {
    return {
      kind: "started",
      state: startResizeState(input, cell, resize.selection, resize.handle),
    };
  }
  const end = terminalTargetAt(input, cell);
  if (end !== null) {
    return { kind: "started", state: startTerminalState(input, cell, end) };
  }
  const target = bodyTargetAt(input, cell);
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

function preservedPreview(previous: DraggingPointerState, command: Command): DragFeedback {
  if (samePointerCommand(previous.command, command)) {
    return {
      status: previous.status,
      preview: previous.preview,
      invalidReason: previous.invalidReason,
    };
  }
  return { status: "pending", preview: null, invalidReason: undefined };
}

interface CreationBuild {
  command: Command;
  connectorPlan: ConnectorCreationPlan | null;
  invalid: boolean;
}

function buildCreationCommand(
  tool: CreationShapeTool,
  startCell: Pos,
  currentCell: Pos,
  geometry: PictureGeometry | null,
): CreationBuild {
  if (tool === "box") {
    return {
      command: { kind: "add", shape: buildDraggedBox(startCell, currentCell) },
      connectorPlan: null,
      invalid: false,
    };
  }
  if (tool === "line") {
    return {
      command: { kind: "add", shape: buildDraggedLine(startCell, currentCell) },
      connectorPlan: null,
      invalid: false,
    };
  }
  const plan = buildConnectorCreationPlan(geometry, startCell, currentCell);
  return {
    command: { kind: "add", shape: plan.shape },
    connectorPlan: plan,
    invalid: plan.invalid,
  };
}

function advancePendingCreate(
  state: PendingCreateState,
  input: PointerMoveInput,
): PointerMoveResult {
  if (!exceedsPanThreshold(state.startClient, input.client, DRAG_THRESHOLD_PX)) {
    const currentCell = input.cell ?? state.startCell;
    if (sameCell(currentCell, state.currentCell)) {
      return { state, capture: false, previewCommand: null };
    }
    return {
      state: { ...state, currentCell, pointerPoint: input.point },
      capture: false,
      previewCommand: null,
    };
  }
  const cell = input.cell ?? state.startCell;
  const built = buildCreationCommand(state.tool, state.startCell, cell, input.geometry ?? null);
  const next: DraggingCreateState = {
    kind: "draggingCreate",
    pointerId: state.pointerId,
    tool: state.tool,
    startClient: state.startClient,
    startCell: state.startCell,
    currentCell: cell,
    pointerPoint: input.point,
    status: built.invalid ? "invalid" : "pending",
    command: built.command,
    preview: null,
    connectorPlan: built.connectorPlan,
  };
  return {
    state: next,
    capture: true,
    previewCommand: built.invalid ? null : built.command,
  };
}

function creationDragUpdate(
  state: DraggingCreateState,
  cell: Pos,
  point: ScreenPoint,
  geometry: PictureGeometry | null,
): PointerMoveResult {
  const built = buildCreationCommand(state.tool, state.startCell, cell, geometry);
  if (built.invalid) {
    return {
      state: {
        ...state,
        currentCell: cell,
        pointerPoint: point,
        status: "invalid",
        command: built.command,
        preview: null,
        invalidReason: undefined,
        connectorPlan: built.connectorPlan,
      },
      capture: false,
      previewCommand: null,
    };
  }
  const next: DraggingCreateState = {
    ...state,
    ...preservedPreview(state, built.command),
    currentCell: cell,
    pointerPoint: point,
    command: built.command,
    connectorPlan: built.connectorPlan,
  };
  return { state: next, capture: false, previewCommand: built.command };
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
      invalidReason: undefined,
    };
    return { state: cleared, capture: false, previewCommand: null };
  }
  const next: DraggingMoveState = {
    ...state,
    ...preservedPreview(state, command),
    currentCell: cell,
    pointerPoint: point,
    command,
  };
  return { state: next, capture: false, previewCommand: command };
}

function resizePointerDelta(state: DraggingResizeState, cell: Pos) {
  return { dx: cell.x - state.startCell.x, dy: cell.y - state.startCell.y };
}

function resizeDragUpdate(
  state: DraggingResizeState,
  cell: Pos,
  point: ScreenPoint,
): PointerMoveResult {
  const command = buildResizeCommand(
    state.shapeId,
    state.selection,
    state.handle,
    resizePointerDelta(state, cell),
  );
  if (command === null) {
    const cleared: DraggingResizeState = {
      ...state,
      currentCell: cell,
      pointerPoint: point,
      status: "noop",
      command: null,
      preview: null,
      invalidReason: undefined,
    };
    return { state: cleared, capture: false, previewCommand: null };
  }
  const next: DraggingResizeState = {
    ...state,
    ...preservedPreview(state, command),
    currentCell: cell,
    pointerPoint: point,
    command,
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
  if (state.kind === "pendingCreate") {
    return advancePendingCreate(state, input);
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
  if (state.kind === "draggingCreate") {
    return creationDragUpdate(state, input.cell, input.point, input.geometry ?? null);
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
  const feedback: DragFeedback =
    plan.command === null
      ? { status: "noop", preview: null, invalidReason: undefined }
      : preservedPreview(state, plan.command);
  const next: DraggingTerminalState = {
    ...state,
    ...feedback,
    currentCell: cell,
    pointerPoint: point,
    command: plan.command,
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
      invalidReason: undefined,
    };
  }
  return {
    ...state,
    status: result.kind,
    command,
    preview: null,
    invalidReason: result.kind === "invalid" ? result.reason : undefined,
  };
}

function singleClickCreation(tool: CreationShapeTool, cell: Pos): PointerFinishCreation {
  if (tool === "box") {
    return {
      kind: "add",
      command: { kind: "add", shape: buildDefaultBox(cell) },
      ensureVisible: true,
    };
  }
  if (tool === "line") {
    return {
      kind: "add",
      command: { kind: "add", shape: buildDefaultLine(cell) },
      ensureVisible: true,
    };
  }
  return { kind: "noop" };
}

// 0043-A2 0043-A3 0043-A4 0043-A9 0045-A2 0045-A3 0045-A4 0045-A5: releasing an active drag
// requests one commit of the last valid command; a short move click keeps native click, while a
// creation click inserts Box/Line defaults or cancels Connector as a no-op.
export function finishPointerInteraction(state: PointerState): PointerFinishResult {
  if (state.kind === "idle" || state.kind === "pendingMove") {
    return {
      state: IDLE_POINTER_STATE,
      release: false,
      suppressClick: false,
      commit: null,
      selectShapeId: null,
      creation: null,
    };
  }
  if (state.kind === "pendingCreate") {
    return {
      state: IDLE_POINTER_STATE,
      release: false,
      suppressClick: true,
      commit: null,
      selectShapeId: null,
      creation: singleClickCreation(state.tool, state.startCell),
    };
  }
  if (state.kind === "draggingCreate") {
    return {
      state: IDLE_POINTER_STATE,
      release: true,
      suppressClick: true,
      commit: null,
      selectShapeId: null,
      creation:
        state.status === "applied" && state.command !== null
          ? { kind: "add", command: state.command, ensureVisible: false }
          : { kind: "noop" },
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
    creation: null,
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
      state.status === "invalid" ? connectorDropReason(state.invalidReason) : null,
    );
  }
  if (state.kind === "draggingCreate") {
    return creationBadge(state);
  }
  return null;
}

function creationBadge(state: DraggingCreateState): DragBadge | null {
  if (state.status === "invalid") {
    const text =
      state.connectorPlan === null
        ? "invalid"
        : connectorCreationInvalidReason(state.connectorPlan, state.invalidReason);
    return { text, invalid: true };
  }
  const shape = state.command?.kind === "add" ? state.command.shape : null;
  if (shape?.kind === "box") {
    return { text: formatBoxCreationBadge(shape), invalid: false };
  }
  if (shape?.kind === "line") {
    return { text: formatLineCreationBadge(shape), invalid: false };
  }
  if (state.connectorPlan !== null) {
    return { text: formatConnectorCreationBadge(state.connectorPlan), invalid: false };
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
  if (state.selection.kind === "line") {
    const target = planLineResizeDrag(
      state.shapeId,
      state.selection,
      state.handle as LineHandle,
      resizePointerDelta(state, state.currentCell),
    ).target;
    const bounds: Bounds =
      target.orientation === "horizontal"
        ? { x: target.at.x, y: target.at.y, width: target.len, height: 1 }
        : { x: target.at.x, y: target.at.y, width: 1, height: target.len };
    return {
      text: formatLineResizeBadge(target.orientation, bounds),
      invalid: state.status === "invalid",
    };
  }
  const bounds = resizedBounds(state.selection, state.command);
  return { text: formatBoxResizeBadge(bounds), invalid: state.status === "invalid" };
}

// Effective preview for the overlay and the picture: the active preview, or null.
export function activePreviewForState(state: PointerState): ActivePreview | null {
  return isDraggingPointer(state) ? state.preview : null;
}
