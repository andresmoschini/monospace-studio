import type { GenerationMode } from "../../shared/generate-contract.ts";
import { DEFAULT_ZOOM_INDEX, ZOOM_LEVELS } from "../config.ts";
import type { Bounds, Footprint, Pos, WindowRect } from "../session/diagram-session.ts";
import type { CellMetrics } from "./geometry.ts";

export const I16_MIN = -32768;
export const I16_MAX = 32767;
export const U16_MAX = 65535;

export const DEFAULT_CAMERA_ZOOM_LEVELS = ZOOM_LEVELS;
export const DEFAULT_CAMERA_ZOOM_INDEX = DEFAULT_ZOOM_INDEX;
export const PAN_DRAG_THRESHOLD_PX = 4;
export const DEFAULT_ENSURE_VISIBLE_MARGIN_CELLS = 2;
export const OVERFLOW_CENTER_MARGIN_CELLS = 2;

export interface Camera {
  /** CSS pixel X offset of cell origin (0, 0) relative to the stage top-left. */
  panX: number;
  /** CSS pixel Y offset of cell origin (0, 0) relative to the stage top-left. */
  panY: number;
  /** Index into the discrete zoom level table. */
  zoomIndex: number;
}

export interface StageSize {
  width: number;
  height: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface CameraWindow {
  window: WindowRect;
  offsetPx: ScreenPoint;
}

export interface RulerTick {
  cell: number;
  screenPx: number;
  label: string | null;
  kind: "major" | "minor" | "tick";
}

export interface SynchronizedRulers {
  columns: RulerTick[];
  rows: RulerTick[];
  rowDigits: number;
}

export interface GridBackgroundStyle {
  backgroundSize: string;
  backgroundPosition: string;
}

export interface PointerPanStartInput {
  button: number;
  spacePressed: boolean;
  overShape: boolean;
}

export type PointerPanMode = "immediate" | "pending" | "none";

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function safeCellSize(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function safeStageAxis(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clampAxisPan(pan: number, cellSize: number): number {
  const safePan = Number.isFinite(pan) ? pan : 0;
  const minPan = -I16_MAX * cellSize;
  const maxPan = -I16_MIN * cellSize;
  return normalizeZero(clamp(safePan, minPan, maxPan));
}

// 0042-A1: keeps camera pan strictly within the pixel range whose top-left cell stays in i16.
export function clampCameraPan(camera: Camera, metrics: CellMetrics): Camera {
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  return {
    panX: clampAxisPan(camera.panX, charWidth),
    panY: clampAxisPan(camera.panY, lineHeight),
    zoomIndex: camera.zoomIndex,
  };
}

// 0042-A2: projects a diagram cell origin into stage-local CSS pixels.
export function cellToScreen(cell: Pos, camera: Camera, metrics: CellMetrics): ScreenPoint {
  return {
    x: normalizeZero(camera.panX + cell.x * safeCellSize(metrics.charWidth)),
    y: normalizeZero(camera.panY + cell.y * safeCellSize(metrics.lineHeight)),
  };
}

// 0042-A2: maps a stage-local CSS pixel coordinate to the discrete diagram cell via Math.floor.
export function screenToCell(point: ScreenPoint, camera: Camera, metrics: CellMetrics): Pos {
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  return {
    x: normalizeZero(Math.floor((point.x - camera.panX) / charWidth)),
    y: normalizeZero(Math.floor((point.y - camera.panY) / lineHeight)),
  };
}

function windowAxisForPan(
  pan: number,
  stageAxis: number,
  cellSize: number,
): { origin: number; offsetPx: number; cells: number } {
  let origin = clamp(Math.floor(-pan / cellSize), I16_MIN, I16_MAX);
  let offsetPx = pan + origin * cellSize;

  if (offsetPx > 0) {
    if (origin > I16_MIN) {
      origin -= 1;
      offsetPx -= cellSize;
    } else {
      offsetPx = 0;
    }
  } else if (offsetPx <= -cellSize) {
    if (origin < I16_MAX) {
      origin += 1;
      offsetPx += cellSize;
    } else {
      offsetPx = 0;
    }
  }

  const normalizedOrigin = normalizeZero(origin);
  const normalizedOffset = normalizeZero(offsetPx);
  const cells = clamp(Math.ceil((stageAxis - normalizedOffset) / cellSize), 1, U16_MAX);
  return { origin: normalizedOrigin, offsetPx: normalizedOffset, cells };
}

// 0042-A1: derives the WASM WindowRect and sub-cell translate3d offset for the current camera.
export function windowRectForCamera(
  camera: Camera,
  stageSize: StageSize,
  metrics: CellMetrics,
): CameraWindow {
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  const clamped = clampCameraPan(camera, { charWidth, lineHeight });
  const xAxis = windowAxisForPan(clamped.panX, safeStageAxis(stageSize.width), charWidth);
  const yAxis = windowAxisForPan(clamped.panY, safeStageAxis(stageSize.height), lineHeight);

  return {
    window: {
      x: xAxis.origin,
      y: yAxis.origin,
      width: xAxis.cells,
      height: yAxis.cells,
    },
    offsetPx: {
      x: xAxis.offsetPx,
      y: yAxis.offsetPx,
    },
  };
}

// 0042-A4: updates zoom while keeping the fractional cell under anchorScreenPx stationary.
export function zoomCameraAtPoint(
  camera: Camera,
  nextZoomIndex: number,
  anchorScreenPx: ScreenPoint,
  prevMetrics: CellMetrics,
  nextMetrics: CellMetrics,
): Camera {
  const prevCharWidth = safeCellSize(prevMetrics.charWidth);
  const prevLineHeight = safeCellSize(prevMetrics.lineHeight);
  const nextCharWidth = safeCellSize(nextMetrics.charWidth);
  const nextLineHeight = safeCellSize(nextMetrics.lineHeight);

  const cellX = (anchorScreenPx.x - camera.panX) / prevCharWidth;
  const cellY = (anchorScreenPx.y - camera.panY) / prevLineHeight;

  return clampCameraPan(
    {
      panX: anchorScreenPx.x - cellX * nextCharWidth,
      panY: anchorScreenPx.y - cellY * nextLineHeight,
      zoomIndex: nextZoomIndex,
    },
    { charWidth: nextCharWidth, lineHeight: nextLineHeight },
  );
}

function centerAxisPan(
  minCell: number,
  maxCell: number,
  stageAxis: number,
  cellSize: number,
): number {
  const spanPx = (maxCell - minCell + 1) * cellSize;
  if (spanPx > stageAxis) {
    return (OVERFLOW_CENTER_MARGIN_CELLS - minCell) * cellSize;
  }
  const leadingPx = (stageAxis - spanPx) / 2;
  return leadingPx - minCell * cellSize;
}

// 0042-A6: centers [min, max + 1] inside stageSize, aligning min with a margin on overflowing axes,
// or places cell (0, 0) at screen (0, 0) when the diagram is empty.
export function centerCameraOnFootprint(
  footprint: Footprint | null,
  stageSize: StageSize,
  metrics: CellMetrics,
  zoomIndex: number,
): Camera {
  if (footprint === null) {
    return { panX: 0, panY: 0, zoomIndex };
  }
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  return clampCameraPan(
    {
      panX: centerAxisPan(
        footprint.min.x,
        footprint.max.x,
        safeStageAxis(stageSize.width),
        charWidth,
      ),
      panY: centerAxisPan(
        footprint.min.y,
        footprint.max.y,
        safeStageAxis(stageSize.height),
        lineHeight,
      ),
      zoomIndex,
    },
    { charWidth, lineHeight },
  );
}

function adjustAxisPanForBounds(
  pan: number,
  startCell: number,
  spanCells: number,
  stageAxis: number,
  cellSize: number,
  marginCells: number,
): number {
  const spanPx = Math.max(1, spanCells) * cellSize;
  const startPx = pan + startCell * cellSize;
  const endPx = startPx + spanPx;

  if (spanPx > stageAxis) {
    if (startPx <= 0 && endPx >= stageAxis) {
      return pan;
    }
    if (startPx > 0) {
      return -startCell * cellSize;
    }
    return stageAxis - (startCell + Math.max(1, spanCells)) * cellSize;
  }

  const desiredMarginPx = Math.max(0, marginCells) * cellSize;
  const marginPx = Math.min(desiredMarginPx, (stageAxis - spanPx) / 2);

  if (startPx < marginPx) {
    return marginPx - startCell * cellSize;
  }
  if (endPx > stageAxis - marginPx) {
    return stageAxis - marginPx - (startCell + Math.max(1, spanCells)) * cellSize;
  }
  return pan;
}

// 0042-A7: minimally shifts pan only when bounds lie outside the visible stage rect with margin.
export function ensureBoundsVisible(
  camera: Camera,
  bounds: Bounds | null,
  stageSize: StageSize,
  metrics: CellMetrics,
  marginCells = DEFAULT_ENSURE_VISIBLE_MARGIN_CELLS,
): Camera {
  if (bounds === null) {
    return camera;
  }
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  const stageWidth = safeStageAxis(stageSize.width);
  const stageHeight = safeStageAxis(stageSize.height);
  if (stageWidth <= 0 || stageHeight <= 0) {
    return camera;
  }

  const nextPanX = adjustAxisPanForBounds(
    camera.panX,
    bounds.x,
    bounds.width,
    stageWidth,
    charWidth,
    marginCells,
  );
  const nextPanY = adjustAxisPanForBounds(
    camera.panY,
    bounds.y,
    bounds.height,
    stageHeight,
    lineHeight,
    marginCells,
  );
  if (nextPanX === camera.panX && nextPanY === camera.panY) {
    return camera;
  }
  return clampCameraPan(
    { panX: nextPanX, panY: nextPanY, zoomIndex: camera.zoomIndex },
    { charWidth, lineHeight },
  );
}

export function footprintIntersectsStage(
  footprint: Footprint,
  camera: Camera,
  stageSize: StageSize,
  metrics: CellMetrics,
): boolean {
  const stageWidth = safeStageAxis(stageSize.width);
  const stageHeight = safeStageAxis(stageSize.height);
  if (stageWidth <= 0 || stageHeight <= 0) {
    return false;
  }
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  const left = camera.panX + footprint.min.x * charWidth;
  const right = camera.panX + (footprint.max.x + 1) * charWidth;
  const top = camera.panY + footprint.min.y * lineHeight;
  const bottom = camera.panY + (footprint.max.y + 1) * lineHeight;
  return right > 0 && left < stageWidth && bottom > 0 && top < stageHeight;
}

// 0042-A6: AI navigation policy by generation mode.
export function cameraForAiCandidate(
  mode: GenerationMode,
  camera: Camera,
  candidateFootprint: Footprint | null,
  resultFootprint: Footprint | null,
  stageSize: StageSize,
  metrics: CellMetrics,
): Camera {
  if (mode === "replace") {
    return centerCameraOnFootprint(resultFootprint, stageSize, metrics, camera.zoomIndex);
  }
  const targetFootprint = mode === "add" ? candidateFootprint : resultFootprint;
  if (targetFootprint === null) {
    return camera;
  }
  if (footprintIntersectsStage(targetFootprint, camera, stageSize, metrics)) {
    return camera;
  }
  return centerCameraOnFootprint(targetFootprint, stageSize, metrics, camera.zoomIndex);
}

// Synchronized ruler helpers aligned to (window, offsetPx, metrics).
export function rowRulerDigitsForWindow(window: WindowRect): number {
  const first = normalizeZero(window.y);
  const last = normalizeZero(window.y + window.height - 1);
  return Math.max(2, String(first).length, String(last).length);
}

export function columnRulerTicks(
  window: WindowRect,
  offsetPx: ScreenPoint,
  metrics: CellMetrics,
): RulerTick[] {
  const charWidth = safeCellSize(metrics.charWidth);
  const ticks: RulerTick[] = [];
  for (let i = 0; i < window.width; i += 1) {
    const cell = normalizeZero(window.x + i);
    const screenPx = normalizeZero(offsetPx.x + i * charWidth);
    const kind = cell % 10 === 0 ? "major" : cell % 5 === 0 ? "minor" : "tick";
    ticks.push({
      cell,
      screenPx,
      label: kind === "major" ? String(cell) : null,
      kind,
    });
  }
  return ticks;
}

export function rowRulerTicks(
  window: WindowRect,
  offsetPx: ScreenPoint,
  metrics: CellMetrics,
): RulerTick[] {
  const lineHeight = safeCellSize(metrics.lineHeight);
  const ticks: RulerTick[] = [];
  for (let i = 0; i < window.height; i += 1) {
    const cell = normalizeZero(window.y + i);
    const screenPx = normalizeZero(offsetPx.y + i * lineHeight);
    const kind = cell % 5 === 0 ? "major" : "tick";
    ticks.push({
      cell,
      screenPx,
      label: kind === "major" ? String(cell) : null,
      kind,
    });
  }
  return ticks;
}

export function synchronizedRulersForWindow(
  window: WindowRect,
  offsetPx: ScreenPoint,
  metrics: CellMetrics,
): SynchronizedRulers {
  return {
    columns: columnRulerTicks(window, offsetPx, metrics),
    rows: rowRulerTicks(window, offsetPx, metrics),
    rowDigits: rowRulerDigitsForWindow(window),
  };
}

function positiveModulo(value: number, divisor: number): number {
  const remainder = value % divisor;
  return normalizeZero(remainder < 0 ? remainder + divisor : remainder);
}

export function gridBackgroundStyleForCamera(
  camera: Camera,
  metrics: CellMetrics,
): GridBackgroundStyle {
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  const posX = positiveModulo(camera.panX, charWidth);
  const posY = positiveModulo(camera.panY, lineHeight);
  return {
    backgroundSize: `${charWidth}px ${lineHeight}px`,
    backgroundPosition: `${posX}px ${posY}px`,
  };
}

// Pure zoom & gesture helpers shared with useCanvasCamera.
export function clampZoomIndex(
  zoomIndex: number,
  zoomLevels: readonly number[] = DEFAULT_CAMERA_ZOOM_LEVELS,
): number {
  if (zoomLevels.length === 0) {
    return 0;
  }
  const safeIndex = Number.isFinite(zoomIndex) ? Math.trunc(zoomIndex) : 0;
  return normalizeZero(clamp(safeIndex, 0, zoomLevels.length - 1));
}

export function zoomPercentForIndex(
  zoomIndex: number,
  zoomLevels: readonly number[] = DEFAULT_CAMERA_ZOOM_LEVELS,
): number {
  const index = clampZoomIndex(zoomIndex, zoomLevels);
  return zoomLevels[index] ?? 100;
}

export function zoomScaleForIndex(
  zoomIndex: number,
  zoomLevels: readonly number[] = DEFAULT_CAMERA_ZOOM_LEVELS,
): number {
  return zoomPercentForIndex(zoomIndex, zoomLevels) / 100;
}

export function stepZoomIndex(
  currentIndex: number,
  delta: number,
  zoomLevels: readonly number[] = DEFAULT_CAMERA_ZOOM_LEVELS,
): number {
  return clampZoomIndex(currentIndex + delta, zoomLevels);
}

export function wheelZoomDelta(deltaY: number): -1 | 0 | 1 {
  if (deltaY < 0) {
    return 1;
  }
  if (deltaY > 0) {
    return -1;
  }
  return 0;
}

// Maps a WheelEvent's deltas into a CSS-pixel pan delta (negative delta shifts content under stage).
export function wheelPanDelta(
  deltaX: number,
  deltaY: number,
  deltaMode: number,
  metrics: CellMetrics,
  stageSize: StageSize,
): ScreenPoint {
  const charWidth = safeCellSize(metrics.charWidth);
  const lineHeight = safeCellSize(metrics.lineHeight);
  let factorX = 1;
  let factorY = 1;
  if (deltaMode === 1) {
    factorX = charWidth;
    factorY = lineHeight;
  } else if (deltaMode === 2) {
    factorX = Math.max(charWidth, safeStageAxis(stageSize.width));
    factorY = Math.max(lineHeight, safeStageAxis(stageSize.height));
  }
  return {
    x: normalizeZero(-deltaX * factorX),
    y: normalizeZero(-deltaY * factorY),
  };
}

export function exceedsPanThreshold(
  start: ScreenPoint,
  current: ScreenPoint,
  thresholdPx = PAN_DRAG_THRESHOLD_PX,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) >= thresholdPx;
}

export function classifyPointerPanStart(input: PointerPanStartInput): PointerPanMode {
  if (input.button === 1) {
    return "immediate";
  }
  if (input.button !== 0) {
    return "none";
  }
  if (input.spacePressed) {
    return "immediate";
  }
  return input.overShape ? "none" : "pending";
}
