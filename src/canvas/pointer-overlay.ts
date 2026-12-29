import type { Bounds, Command, Delta, Pos, ShapeGeometry } from "../session/diagram-session.ts";
import { I16_MAX, I16_MIN, U16_MAX } from "./camera.ts";
import type { ScreenPoint, StageSize } from "./camera.ts";

/** A box resize handle, corner first in deterministic hit-test order. */
export type BoxHandle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";
/** A line endpoint handle along the line's current axis. */
export type LineHandle = "w" | "e" | "n" | "s";
export type ResizeHandle = BoxHandle | LineHandle;

export const MIN_BOX_WIDTH = 2;
export const MIN_BOX_HEIGHT = 2;
export const MIN_LINE_LEN = 1;
export const HANDLE_SIZE_PX = 8;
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

interface ResizeDeltas {
  move: Delta;
  resize: Delta;
}

function boxResizeDeltas(bounds: Bounds, handle: BoxHandle, raw: Delta): ResizeDeltas {
  let moveX = 0;
  let moveY = 0;
  let resizeW = 0;
  let resizeH = 0;
  const rawDx = finiteOrZero(raw.dx);
  const rawDy = finiteOrZero(raw.dy);

  if (handle === "nw" || handle === "sw" || handle === "w") {
    const low = Math.max(I16_MIN - bounds.x, bounds.width - U16_MAX);
    const dx = clampToRange(Math.trunc(rawDx), low, bounds.width - MIN_BOX_WIDTH);
    moveX = dx;
    resizeW = -dx;
  } else if (handle === "ne" || handle === "se" || handle === "e") {
    const maxWidth = Math.min(U16_MAX, I16_MAX - bounds.x + 1) - bounds.width;
    resizeW = clampToRange(Math.trunc(rawDx), MIN_BOX_WIDTH - bounds.width, maxWidth);
  }

  if (handle === "nw" || handle === "ne" || handle === "n") {
    const low = Math.max(I16_MIN - bounds.y, bounds.height - U16_MAX);
    const dy = clampToRange(Math.trunc(rawDy), low, bounds.height - MIN_BOX_HEIGHT);
    moveY = dy;
    resizeH = -dy;
  } else if (handle === "sw" || handle === "se" || handle === "s") {
    const maxHeight = Math.min(U16_MAX, I16_MAX - bounds.y + 1) - bounds.height;
    resizeH = clampToRange(Math.trunc(rawDy), MIN_BOX_HEIGHT - bounds.height, maxHeight);
  }

  return {
    move: { dx: normalizeZero(moveX), dy: normalizeZero(moveY) },
    resize: { dx: normalizeZero(resizeW), dy: normalizeZero(resizeH) },
  };
}

function lineResizeDeltas(
  orientation: "horizontal" | "vertical",
  bounds: Bounds,
  handle: LineHandle,
  raw: Delta,
): ResizeDeltas {
  let moveX = 0;
  let moveY = 0;
  let resizeW = 0;
  let resizeH = 0;
  const rawDx = finiteOrZero(raw.dx);
  const rawDy = finiteOrZero(raw.dy);

  if (orientation === "horizontal") {
    if (handle === "w") {
      const low = Math.max(I16_MIN - bounds.x, bounds.width - U16_MAX);
      const dx = clampToRange(Math.trunc(rawDx), low, bounds.width - MIN_LINE_LEN);
      moveX = dx;
      resizeW = -dx;
    } else if (handle === "e") {
      const maxWidth = Math.min(U16_MAX, I16_MAX - bounds.x + 1) - bounds.width;
      resizeW = clampToRange(Math.trunc(rawDx), MIN_LINE_LEN - bounds.width, maxWidth);
    }
  } else if (handle === "n") {
    const low = Math.max(I16_MIN - bounds.y, bounds.height - U16_MAX);
    const dy = clampToRange(Math.trunc(rawDy), low, bounds.height - MIN_LINE_LEN);
    moveY = dy;
    resizeH = -dy;
  } else if (handle === "s") {
    const maxHeight = Math.min(U16_MAX, I16_MAX - bounds.y + 1) - bounds.height;
    resizeH = clampToRange(Math.trunc(rawDy), MIN_LINE_LEN - bounds.height, maxHeight);
  }

  return {
    move: { dx: normalizeZero(moveX), dy: normalizeZero(moveY) },
    resize: { dx: normalizeZero(resizeW), dy: normalizeZero(resizeH) },
  };
}

// 0043-A4 0043-A5: builds the clamped resize command for one handle drag. Edges that do not
// move the origin emit `resize`; edges that do emit one atomic `batch([move, resize])`; a
// zero net change emits null.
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
  const deltas = lineResizeDeltas(
    selection.orientation ?? "horizontal",
    selection.bounds,
    handle as LineHandle,
    raw,
  );
  return resizeOrBatchCommand(id, deltas);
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

// 0043-A2: building a move command from the drag's start and target cells; zero delta is null.
export function buildMoveCommand(id: number, startCell: Pos, targetCell: Pos): Command | null {
  const dx = normalizeZero(Math.trunc(targetCell.x - startCell.x));
  const dy = normalizeZero(Math.trunc(targetCell.y - startCell.y));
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
