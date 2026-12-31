import type {
  Bounds,
  Command,
  Delta,
  DescriptionShape,
  End,
  Pos,
  ShapeGeometry,
} from "../session/diagram-session.ts";
import { I16_MAX, I16_MIN, U16_MAX, cellToScreen } from "./camera.ts";
import type { Camera, ScreenPoint, StageSize } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";
import { buildDraggedLineSpan } from "./pointer-creation.ts";
import type { CreationTool, LineSpan } from "./pointer-creation.ts";

/** A box resize handle, corner first in deterministic hit-test order. */
export type BoxHandle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";
/** A line endpoint handle along the line's current axis. */
export type LineHandle = "w" | "e" | "n" | "s";
export type ResizeHandle = BoxHandle | LineHandle;

export const MIN_BOX_WIDTH = 2;
export const MIN_BOX_HEIGHT = 2;
export const MIN_LINE_LEN = 1;
export const HANDLE_SIZE_PX = 8;
const HANDLE_HIT_SIZE_PX = 12;
const MIDPOINT_MIN_SIDE_PX = 48;
export const BADGE_OFFSET_PX = 12;
export const BADGE_VERTICAL_OFFSET_PX = 14;
export const DEFAULT_BADGE_SIZE = { width: 72, height: 22 };

export const BOX_HANDLES_IN_ORDER: readonly BoxHandle[] = [
  "nw",
  "ne",
  "sw",
  "se",
  "n",
  "e",
  "s",
  "w",
];

export interface OverlayHandle {
  id: ResizeHandle;
  cell: Pos;
}

export interface DragFrame {
  bounds: Bounds;
  handles: OverlayHandle[];
}

export interface OverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProjectedHandle extends OverlayRect {
  id: ResizeHandle;
}

export type CanvasCursor =
  | "default"
  | "move"
  | "nwse-resize"
  | "nesw-resize"
  | "ns-resize"
  | "ew-resize"
  | "grab"
  | "grabbing"
  | "crosshair";

// cspell:words nwse nesw
const RESIZE_CURSORS = {
  nw: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  se: "nwse-resize",
  n: "ns-resize",
  e: "ew-resize",
  s: "ns-resize",
  w: "ew-resize",
} as const;

export interface BadgePlacement {
  x: number;
  y: number;
  flipX: boolean;
  flipY: boolean;
}

export interface PointerOverlaySelection {
  kind: "box" | "line";
  bounds: Bounds;
  orientation: "horizontal" | "vertical" | null;
}

export interface ConnectorTerminalHandle {
  end: End;
  cell: Pos;
  anchorCell: Pos | null;
  filled: boolean;
}

export interface ConnectorAnchorRing {
  end: End;
  anchorCell: Pos;
  terminalCell: Pos;
}

export interface TerminalBadge {
  text: string;
  invalid: boolean;
}

export interface LineEndpointDragPlan {
  command: Command | null;
  target: LineSpan;
}

function sameCell(a: Pos, b: Pos): boolean {
  return a.x === b.x && a.y === b.y;
}

// 0044-A1: resolved connector endpoints expose terminal handles; broken references (`null`) render
// nothing and never throw. A filled handle marks an attached reference, hollow a free point.
export function connectorTerminalHandles(
  geometry: ShapeGeometry | null,
): ConnectorTerminalHandle[] {
  if (geometry === null || geometry.kind !== "connector") {
    return [];
  }
  const handles: ConnectorTerminalHandle[] = [];
  if (geometry.from !== null) {
    handles.push({
      end: "from",
      cell: { x: geometry.from.terminalCell.x, y: geometry.from.terminalCell.y },
      anchorCell:
        geometry.from.anchorCell === null
          ? null
          : { x: geometry.from.anchorCell.x, y: geometry.from.anchorCell.y },
      filled: geometry.from.anchorCell !== null,
    });
  }
  if (geometry.to !== null) {
    handles.push({
      end: "to",
      cell: { x: geometry.to.terminalCell.x, y: geometry.to.terminalCell.y },
      anchorCell:
        geometry.to.anchorCell === null
          ? null
          : { x: geometry.to.anchorCell.x, y: geometry.to.anchorCell.y },
      filled: geometry.to.anchorCell !== null,
    });
  }
  return handles;
}

// 0044-A1: when both terminals resolve to the same cell, `to` wins deterministically.
export function hitTestConnectorTerminal(geometry: ShapeGeometry | null, cell: Pos): End | null {
  const handles = connectorTerminalHandles(geometry);
  const to = handles.find((handle) => handle.end === "to" && sameCell(handle.cell, cell));
  if (to !== undefined) {
    return "to";
  }
  const from = handles.find((handle) => handle.end === "from" && sameCell(handle.cell, cell));
  return from === undefined ? null : "from";
}

// 0044-A1: highlights the base anchor cell whenever it differs from the terminal cell, covering
// non-zero `out`, `offset`, and the effective `out` of symbol/glyph terminals.
export function connectorAnchorRings(geometry: ShapeGeometry | null): ConnectorAnchorRing[] {
  if (geometry === null || geometry.kind !== "connector") {
    return [];
  }
  const rings: ConnectorAnchorRing[] = [];
  for (const handle of connectorTerminalHandles(geometry)) {
    if (handle.anchorCell === null || sameCell(handle.anchorCell, handle.cell)) {
      continue;
    }
    rings.push({
      end: handle.end,
      anchorCell: handle.anchorCell,
      terminalCell: handle.cell,
    });
  }
  return rings;
}

// 0044-A5 0044-A6: badge text while dragging a connector terminal.
export function formatTerminalBadge(
  end: End,
  cell: Pos,
  snap: { targetId: number; anchor: string } | null,
  invalid: boolean,
): TerminalBadge {
  if (invalid) {
    return { text: `${end} · invalid`, invalid: true };
  }
  if (snap !== null) {
    return { text: `${end} → #${snap.targetId} ${snap.anchor}`, invalid: false };
  }
  return { text: `${end} (${cell.x}, ${cell.y})`, invalid: false };
}

// 0044-A7: signed delta badge for dragging a free connector body, e.g. (+3, -1) or (0, +2).
export function formatSignedDeltaBadge(delta: Delta): string {
  const format = (value: number): string => {
    if (value > 0) {
      return `+${value}`;
    }
    return String(value);
  };
  return `(${format(delta.dx)}, ${format(delta.dy)})`;
}

export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clampToRange(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

// 0043-A6: keeps the pointer inside the visible stage rectangle, exclusive of the far edge.
export function clampPointerToStage(point: ScreenPoint, stageSize: StageSize): ScreenPoint {
  const maxX = Math.max(0, finiteOrZero(stageSize.width) - 1e-6);
  const maxY = Math.max(0, finiteOrZero(stageSize.height) - 1e-6);
  return {
    x: normalizeZero(clampToRange(finiteOrZero(point.x), 0, maxX)),
    y: normalizeZero(clampToRange(finiteOrZero(point.y), 0, maxY)),
  };
}

export function isBoxHandle(handle: ResizeHandle): handle is BoxHandle {
  return BOX_HANDLES_IN_ORDER.includes(handle);
}

// 0043-A1: a selected box or line exposes its bounds and resize handles; connectors have none.
export function pointerOverlaySelection(
  geometry: ShapeGeometry | null,
): PointerOverlaySelection | null {
  if (geometry === null) {
    return null;
  }
  if (geometry.kind === "box") {
    return { kind: "box", bounds: geometry.bounds, orientation: null };
  }
  if (geometry.kind === "line") {
    return {
      kind: "line",
      bounds: geometry.bounds,
      orientation: geometry.orientation,
    };
  }
  return null;
}

// 0043-A1: box corners (nw > ne > sw > se) win over edges (n > e > s > w).
export function hitTestBoxHandle(bounds: Bounds, cell: Pos): BoxHandle | null {
  return hitBoxCorner(bounds, cell) ?? hitBoxEdge(bounds, cell);
}

function hitBoxCorner(bounds: Bounds, cell: Pos): BoxHandle | null {
  const left = bounds.x;
  const right = bounds.x + bounds.width - 1;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height - 1;
  if ((cell.x !== left && cell.x !== right) || (cell.y !== top && cell.y !== bottom)) {
    return null;
  }
  return `${cell.y === top ? "n" : "s"}${cell.x === left ? "w" : "e"}`;
}

function hitBoxEdge(bounds: Bounds, cell: Pos): BoxHandle | null {
  const left = bounds.x;
  const right = bounds.x + bounds.width - 1;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height - 1;
  if (cell.y === top && cell.x > left && cell.x < right) {
    return "n";
  }
  if (cell.x === right && cell.y > top && cell.y < bottom) {
    return "e";
  }
  if (cell.y === bottom && cell.x > left && cell.x < right) {
    return "s";
  }
  if (cell.x === left && cell.y > top && cell.y < bottom) {
    return "w";
  }
  return null;
}

// 0043-A1: a horizontal line has w/e endpoints, a vertical line has n/s endpoints; a unit
// segment puts both endpoints on the same cell, so the far end (e for horizontal, s for
// vertical) wins and lets a drag extend it immediately.
export function hitTestLineHandle(
  orientation: "horizontal" | "vertical",
  bounds: Bounds,
  cell: Pos,
): LineHandle | null {
  if (orientation === "horizontal") {
    if (cell.y !== bounds.y) {
      return null;
    }
    const near = bounds.x;
    const far = bounds.x + bounds.width - 1;
    if (bounds.width <= 1) {
      return cell.x === near ? "e" : null;
    }
    if (cell.x === near) {
      return "w";
    }
    if (cell.x === far) {
      return "e";
    }
    return null;
  }
  if (cell.x !== bounds.x) {
    return null;
  }
  const near = bounds.y;
  const far = bounds.y + bounds.height - 1;
  if (bounds.height <= 1) {
    return cell.y === near ? "s" : null;
  }
  if (cell.y === near) {
    return "n";
  }
  if (cell.y === far) {
    return "s";
  }
  return null;
}

export function hitTestResizeHandle(
  selection: PointerOverlaySelection,
  cell: Pos,
): ResizeHandle | null {
  if (selection.kind === "box") {
    return hitTestBoxHandle(selection.bounds, cell);
  }
  return hitTestLineHandle(selection.orientation ?? "horizontal", selection.bounds, cell);
}

// 0043-A4: the four square corner handles sit over the box's corner cells.
function boxCornerHandles(bounds: Bounds): OverlayHandle[] {
  const left = bounds.x;
  const right = bounds.x + bounds.width - 1;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height - 1;
  return [
    { id: "nw", cell: { x: left, y: top } },
    { id: "ne", cell: { x: right, y: top } },
    { id: "sw", cell: { x: left, y: bottom } },
    { id: "se", cell: { x: right, y: bottom } },
  ];
}

// 0043-A4: a line's two endpoint handles sit over its end cells along the active axis.
function lineEndpointHandles(
  orientation: "horizontal" | "vertical",
  bounds: Bounds,
): OverlayHandle[] {
  if (orientation === "horizontal") {
    return [
      { id: "w", cell: { x: bounds.x, y: bounds.y } },
      { id: "e", cell: { x: bounds.x + bounds.width - 1, y: bounds.y } },
    ];
  }
  return [
    { id: "n", cell: { x: bounds.x, y: bounds.y } },
    { id: "s", cell: { x: bounds.x, y: bounds.y + bounds.height - 1 } },
  ];
}

export function overlayDragFrame(selection: PointerOverlaySelection): DragFrame {
  if (selection.kind === "box") {
    return { bounds: selection.bounds, handles: boxCornerHandles(selection.bounds) };
  }
  return {
    bounds: selection.bounds,
    handles: lineEndpointHandles(selection.orientation ?? "horizontal", selection.bounds),
  };
}

export function projectBounds(bounds: Bounds, camera: Camera, metrics: CellMetrics): OverlayRect {
  const origin = cellToScreen(bounds, camera, metrics);
  return {
    ...origin,
    width: bounds.width * metrics.charWidth,
    height: bounds.height * metrics.lineHeight,
  };
}

export function cellCenter(cell: Pos, camera: Camera, metrics: CellMetrics): ScreenPoint {
  const origin = cellToScreen(cell, camera, metrics);
  return { x: origin.x + metrics.charWidth / 2, y: origin.y + metrics.lineHeight / 2 };
}

function handleSquare(id: ResizeHandle, center: ScreenPoint): ProjectedHandle {
  return {
    id,
    x: center.x - HANDLE_SIZE_PX / 2,
    y: center.y - HANDLE_SIZE_PX / 2,
    width: HANDLE_SIZE_PX,
    height: HANDLE_SIZE_PX,
  };
}

function projectBoxMidpoints(
  bounds: Bounds,
  camera: Camera,
  metrics: CellMetrics,
): ProjectedHandle[] {
  const { x, y, width, height } = projectBounds(bounds, camera, metrics);
  const middleX = x + width / 2;
  const middleY = y + height / 2;
  const handles: ProjectedHandle[] = [];
  if (width >= MIDPOINT_MIN_SIDE_PX) {
    handles.push(handleSquare("n", { x: middleX, y: y + metrics.lineHeight / 2 }));
  }
  if (height >= MIDPOINT_MIN_SIDE_PX) {
    handles.push(handleSquare("e", { x: x + width - metrics.charWidth / 2, y: middleY }));
  }
  if (width >= MIDPOINT_MIN_SIDE_PX) {
    handles.push(handleSquare("s", { x: middleX, y: y + height - metrics.lineHeight / 2 }));
  }
  if (height >= MIDPOINT_MIN_SIDE_PX) {
    handles.push(handleSquare("w", { x: x + metrics.charWidth / 2, y: middleY }));
  }
  return handles;
}

export function projectResizeHandles(
  selection: PointerOverlaySelection,
  camera: Camera,
  metrics: CellMetrics,
): ProjectedHandle[] {
  const handles = overlayDragFrame(selection).handles.map(({ id, cell }) =>
    handleSquare(id, cellCenter(cell, camera, metrics)),
  );
  if (selection.kind === "box") {
    handles.push(...projectBoxMidpoints(selection.bounds, camera, metrics));
  }
  return handles;
}

function handleContains(handle: ProjectedHandle, point: ScreenPoint): boolean {
  return (
    Math.abs(point.x - (handle.x + handle.width / 2)) <= HANDLE_HIT_SIZE_PX / 2 &&
    Math.abs(point.y - (handle.y + handle.height / 2)) <= HANDLE_HIT_SIZE_PX / 2
  );
}

export function hitTestProjectedHandle(
  selection: PointerOverlaySelection,
  point: ScreenPoint,
  camera: Camera,
  metrics: CellMetrics,
): ResizeHandle | null {
  const handles = projectResizeHandles(selection, camera, metrics).filter((handle) =>
    handleContains(handle, point),
  );
  if (selection.kind === "box") {
    return handles[0]?.id ?? null;
  }
  // Narrow cells can bring both hit regions under the pointer. Pick the nearer end, with
  // the far end winning ties so the sole cell of a unit line can immediately extend it.
  let best: ResizeHandle | null = null;
  let distance = Infinity;
  for (const handle of handles) {
    const candidateDistance = Math.hypot(
      point.x - (handle.x + handle.width / 2),
      point.y - (handle.y + handle.height / 2),
    );
    if (candidateDistance <= distance) {
      best = handle.id;
      distance = candidateDistance;
    }
  }
  return best;
}

interface CursorTargets {
  activeTool: CreationTool;
  isPanning: boolean;
  spacePressed: boolean;
  resizeHandle: ResizeHandle | null;
  canMove: boolean;
}

export function semanticCursor({
  activeTool,
  isPanning,
  spacePressed,
  resizeHandle,
  canMove,
}: CursorTargets): CanvasCursor {
  if (isPanning) {
    return "grabbing";
  }
  if (spacePressed) {
    return "grab";
  }
  if (activeTool !== "select") {
    return "crosshair";
  }
  if (resizeHandle !== null) {
    return RESIZE_CURSORS[resizeHandle];
  }
  return canMove ? "move" : "default";
}

export function formatSelectionPill(
  shape: ShapeGeometry,
  description: DescriptionShape | null,
): string {
  const id = String(shape.id);
  if (shape.kind === "box") {
    return `Box #${id} · ${String(shape.bounds.width)}×${String(shape.bounds.height)}`;
  }
  if (shape.kind === "line") {
    return `Line #${id} · ${formatLineResizeBadge(shape.orientation, shape.bounds)}`;
  }
  if (
    description?.kind === "connector" &&
    description.from.at.kind === "reference" &&
    description.to.at.kind === "reference"
  ) {
    return `Connector #${id} · #${String(description.from.at.shape)} → #${String(description.to.at.shape)}`;
  }
  return `Connector #${id} · free`;
}

interface ResizeDeltas {
  move: Delta;
  resize: Delta;
}

function clampOriginDelta(origin: number, size: number, minSize: number, raw: number): number {
  const low = Math.max(-I16_MAX, I16_MIN - origin, size - U16_MAX);
  const high = Math.min(I16_MAX, size - minSize);
  return clampToRange(Math.trunc(raw), low, high);
}

function clampFarDelta(origin: number, size: number, minSize: number, raw: number): number {
  const low = Math.max(I16_MIN, minSize - size);
  const high = Math.min(I16_MAX, Math.min(U16_MAX, I16_MAX - origin + 1) - size);
  return clampToRange(Math.trunc(raw), low, high);
}

function boxResizeDeltas(bounds: Bounds, handle: BoxHandle, raw: Delta): ResizeDeltas {
  let moveX = 0;
  let moveY = 0;
  let resizeW = 0;
  let resizeH = 0;
  const rawDx = finiteOrZero(raw.dx);
  const rawDy = finiteOrZero(raw.dy);

  if (handle === "nw" || handle === "sw" || handle === "w") {
    const dx = clampOriginDelta(bounds.x, bounds.width, MIN_BOX_WIDTH, rawDx);
    moveX = dx;
    resizeW = -dx;
  } else if (handle === "ne" || handle === "se" || handle === "e") {
    resizeW = clampFarDelta(bounds.x, bounds.width, MIN_BOX_WIDTH, rawDx);
  }

  if (handle === "nw" || handle === "ne" || handle === "n") {
    const dy = clampOriginDelta(bounds.y, bounds.height, MIN_BOX_HEIGHT, rawDy);
    moveY = dy;
    resizeH = -dy;
  } else if (handle === "sw" || handle === "se" || handle === "s") {
    resizeH = clampFarDelta(bounds.y, bounds.height, MIN_BOX_HEIGHT, rawDy);
  }

  return {
    move: { dx: normalizeZero(moveX), dy: normalizeZero(moveY) },
    resize: { dx: normalizeZero(resizeW), dy: normalizeZero(resizeH) },
  };
}

// 0048-A2: the fixed opposite endpoint of a line handle drag; a unit line uses its sole cell.
export function linePivotCell(selection: PointerOverlaySelection, handle: LineHandle): Pos {
  const { bounds } = selection;
  const orientation = selection.orientation ?? "horizontal";
  if (orientation === "horizontal") {
    if (handle === "w") {
      return { x: bounds.x + bounds.width - 1, y: bounds.y };
    }
    return { x: bounds.x, y: bounds.y };
  }
  if (handle === "n") {
    return { x: bounds.x, y: bounds.y + bounds.height - 1 };
  }
  return { x: bounds.x, y: bounds.y };
}

function lineHandleCell(selection: PointerOverlaySelection, handle: LineHandle): Pos {
  const { bounds } = selection;
  const orientation = selection.orientation ?? "horizontal";
  if (orientation === "horizontal") {
    if (handle === "e") {
      return { x: bounds.x + bounds.width - 1, y: bounds.y };
    }
    return { x: bounds.x, y: bounds.y };
  }
  if (handle === "s") {
    return { x: bounds.x, y: bounds.y + bounds.height - 1 };
  }
  return { x: bounds.x, y: bounds.y };
}

// 0048-A2: splits a delta into signed 16-bit steps so WASM never rejects an out-of-range value.
function splitI16Steps(dx: number, dy: number): Delta[] {
  const steps: Delta[] = [];
  let remainingX = Math.trunc(dx);
  let remainingY = Math.trunc(dy);
  while (remainingX !== 0 || remainingY !== 0) {
    const stepX = clampToRange(remainingX, I16_MIN, I16_MAX);
    const stepY = clampToRange(remainingY, I16_MIN, I16_MAX);
    steps.push({ dx: normalizeZero(stepX), dy: normalizeZero(stepY) });
    remainingX -= stepX;
    remainingY -= stepY;
  }
  return steps;
}

function lineMoveCommands(id: number, dx: number, dy: number): Command[] {
  return splitI16Steps(dx, dy).map((by) => ({ kind: "move", id, by }));
}

function lineResizeCommands(
  id: number,
  orientation: "horizontal" | "vertical",
  deltaLen: number,
): Command[] {
  const steps =
    orientation === "horizontal" ? splitI16Steps(deltaLen, 0) : splitI16Steps(0, deltaLen);
  return steps.map((by) => ({ kind: "resize", id, by }));
}

// 0048-A2: plans the minimal atomic command from the fixed opposite pivot to a dragged line
// endpoint, rotating when the dominant axis changes and splitting extreme deltas into i16 steps.
export function planLineEndpointDrag(
  id: number,
  selection: PointerOverlaySelection,
  handle: LineHandle,
  currentCell: Pos,
): LineEndpointDragPlan {
  const orientation = selection.orientation ?? "horizontal";
  const originAt: Pos = { x: selection.bounds.x, y: selection.bounds.y };
  const originLen = orientation === "horizontal" ? selection.bounds.width : selection.bounds.height;
  const validHandle =
    orientation === "horizontal"
      ? handle === "w" || handle === "e"
      : handle === "n" || handle === "s";
  if (!validHandle) {
    return { command: null, target: { at: originAt, len: originLen, orientation } };
  }
  const target = buildDraggedLineSpan(linePivotCell(selection, handle), currentCell, orientation);
  const orientationChanged = target.orientation !== orientation;
  const lenChanged = target.len !== originLen;
  const moveDx = target.at.x - originAt.x;
  const moveDy = target.at.y - originAt.y;
  const atChanged = moveDx !== 0 || moveDy !== 0;
  if (!orientationChanged && !atChanged && !lenChanged) {
    return { command: null, target };
  }
  const resizes = lenChanged
    ? lineResizeCommands(id, target.orientation, target.len - originLen)
    : [];
  const moves = atChanged ? lineMoveCommands(id, moveDx, moveDy) : [];
  const commands: Command[] = orientationChanged
    ? [{ kind: "rotateLine", id }, ...resizes, ...moves]
    : [...moves, ...resizes];
  if (commands.length === 1) {
    return { command: commands[0] ?? null, target };
  }
  return { command: { kind: "batch", commands }, target };
}

// 0043-A4 0043-A5: builds the clamped resize command for one handle drag. Boxes clamp edges
// against their origin; lines delegate to the shared endpoint planner.
export function buildResizeCommand(
  id: number,
  selection: PointerOverlaySelection,
  handle: ResizeHandle,
  raw: Delta,
): Command | null {
  if (selection.kind === "box") {
    const deltas = boxResizeDeltas(selection.bounds, handle, raw);
    return resizeOrBatchCommand(id, deltas);
  }
  const lineHandle = handle as LineHandle;
  const startCell = lineHandleCell(selection, lineHandle);
  const currentCell = {
    x: startCell.x + Math.trunc(finiteOrZero(raw.dx)),
    y: startCell.y + Math.trunc(finiteOrZero(raw.dy)),
  };
  return planLineEndpointDrag(id, selection, lineHandle, currentCell).command;
}

function resizeOrBatchCommand(id: number, deltas: ResizeDeltas): Command | null {
  const { move, resize } = deltas;
  const moved = move.dx !== 0 || move.dy !== 0;
  const resized = resize.dx !== 0 || resize.dy !== 0;
  if (!moved && !resized) {
    return null;
  }
  if (!moved) {
    return { kind: "resize", id, by: resize };
  }
  return {
    kind: "batch",
    commands: [
      { kind: "move", id, by: move },
      { kind: "resize", id, by: resize },
    ],
  };
}

// 0043-A2 0043-A5: building a move command clamped to signed 16-bit deltas; zero delta is null.
export function buildMoveCommand(id: number, startCell: Pos, targetCell: Pos): Command | null {
  const dx = normalizeZero(clampToRange(Math.trunc(targetCell.x - startCell.x), I16_MIN, I16_MAX));
  const dy = normalizeZero(clampToRange(Math.trunc(targetCell.y - startCell.y), I16_MIN, I16_MAX));
  if (dx === 0 && dy === 0) {
    return null;
  }
  return { kind: "move", id, by: { dx, dy } };
}

export function resizeDeltaFromCommand(command: Command | null): Delta | null {
  if (command === null) {
    return null;
  }
  if (command.kind === "resize") {
    return command.by;
  }
  if (command.kind === "batch") {
    const resize = command.commands.find((entry) => entry.kind === "resize");
    return resize !== undefined && resize.kind === "resize" ? resize.by : null;
  }
  return null;
}

// 0043-A4: resized dimensions of the selection after the current command (or none).
export function resizedBounds(selection: PointerOverlaySelection, command: Command | null): Bounds {
  const delta = resizeDeltaFromCommand(command);
  if (delta === null) {
    return selection.bounds;
  }
  return {
    x: selection.bounds.x,
    y: selection.bounds.y,
    width: Math.max(MIN_LINE_LEN, selection.bounds.width + delta.dx),
    height: Math.max(MIN_LINE_LEN, selection.bounds.height + delta.dy),
  };
}

export function formatMoveBadge(target: Pos): string {
  return `(${target.x}, ${target.y})`;
}

export function formatBoxResizeBadge(bounds: Bounds): string {
  return `${bounds.width} × ${bounds.height}`;
}

export function formatLineResizeBadge(
  orientation: "horizontal" | "vertical",
  bounds: Bounds,
): string {
  const len = orientation === "horizontal" ? bounds.width : bounds.height;
  return `len ${len}`;
}

// 0043-A4: badge placement near the pointer, flipping to the left/top near stage edges.
export function placeBadge(
  pointer: ScreenPoint,
  stageSize: StageSize,
  badgeSize: { width: number; height: number } = DEFAULT_BADGE_SIZE,
): BadgePlacement {
  const width = finiteOrZero(stageSize.width);
  const height = finiteOrZero(stageSize.height);
  const rightX = pointer.x + BADGE_OFFSET_PX;
  const flipX = rightX + badgeSize.width > width;
  const leftX = flipX ? pointer.x - BADGE_OFFSET_PX - badgeSize.width : rightX;

  const belowY = pointer.y + BADGE_VERTICAL_OFFSET_PX;
  const flipY = belowY + badgeSize.height > height;
  const topY = flipY ? pointer.y - BADGE_VERTICAL_OFFSET_PX - badgeSize.height : belowY;

  return {
    x: Math.max(0, finiteOrZero(leftX)),
    y: Math.max(0, finiteOrZero(topY)),
    flipX,
    flipY,
  };
}
