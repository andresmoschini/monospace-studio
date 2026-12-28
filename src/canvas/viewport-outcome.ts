import type {
  DiagramSession,
  Footprint,
  RenderedPicture,
  WindowRect,
} from "../session/diagram-session.ts";
import type {
  CellExtent,
  CellMetrics,
  CellOrigin,
  ScrollableSizePx,
  ViewportMeasurement,
  WindowSize,
} from "./geometry.ts";
import {
  clampOrigin,
  contentMinFor,
  extentCellsFor,
  farFor,
  originForScroll,
  scrollableSizePxFor,
  scrollForOrigin,
  windowSizeFor,
} from "./geometry.ts";
import { rowRulerDigitsForRange, rulerYWidthForDigits } from "./rulers.ts";

export type RenderSource = "scroll" | "resize" | "session";

export interface RenderOutcome {
  picture: RenderedPicture | null;
  error: string | null;
  // `owners[row][column]` is the id of the shape that decided that cell of the current window,
  // kept as delivered for the increments that interact with the drawing. Empty cells are `null`.
  owners: RenderedPicture["owners"];
  window: WindowRect | null;
  contentMin: CellOrigin;
  extentCells: CellExtent;
  scrollableSizePx: ScrollableSizePx;
  metrics: CellMetrics;
  rulerWidth: number;
}

export interface LastRender {
  session: DiagramSession;
  window: WindowRect;
  extentCells: CellExtent;
  footprint: Footprint | null;
}

export interface PendingRender {
  source: RenderSource;
  resetOrigin: boolean;
  scrollObserved: boolean;
}

export interface ScrollSync {
  left: number;
  top: number;
}

export interface RenderOptions {
  source: RenderSource;
  resetOrigin: boolean;
  scrollObserved?: boolean;
  targetOrigin?: CellOrigin;
}

export interface RenderWindowGeometry {
  contentMin: CellOrigin;
  windowSize: WindowSize;
  extentCells: CellExtent;
  scrollableSizePx: ScrollableSizePx;
  metrics: CellMetrics;
  rulerWidth: number;
}

export interface ResolveRenderOriginInput {
  source: RenderSource;
  scrollObserved: boolean;
  targetOrigin: CellOrigin | undefined;
  resetOrigin: boolean;
  scrollLeft: number;
  scrollTop: number;
  measurement: ViewportMeasurement;
  contentMin: CellOrigin;
  extentCells: CellExtent;
  windowSize: WindowSize;
  previousOrigin: CellOrigin;
}

export interface CanReuseLastPictureInput {
  source: RenderSource;
  previousError: string | null;
  lastRender: LastRender | null;
  session: DiagramSession;
  window: WindowRect;
  extentCells: CellExtent;
  footprint: Footprint | null;
}

export interface ScrollSyncForRenderInput {
  source: RenderSource;
  resetOrigin: boolean;
  origin: CellOrigin;
  contentMin: CellOrigin;
  metrics: CellMetrics;
  previousOrigin: CellOrigin;
  previousContentMin: CellOrigin;
}

export function emptyOutcome(): RenderOutcome {
  return {
    picture: null,
    error: null,
    owners: [],
    window: null,
    contentMin: { x: 0, y: 0 },
    extentCells: { width: 0, height: 0 },
    scrollableSizePx: { width: 0, height: 0 },
    metrics: { charWidth: 0, lineHeight: 0 },
    rulerWidth: 0,
  };
}

export function outcomeReducer(_current: RenderOutcome, next: RenderOutcome): RenderOutcome {
  return next;
}

export function sameFootprint(a: Footprint | null, b: Footprint | null): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }
  return a.min.x === b.min.x && a.min.y === b.min.y && a.max.x === b.max.x && a.max.y === b.max.y;
}

export function sameWindow(a: WindowRect | null, b: WindowRect | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export function sameMeasurement(a: ViewportMeasurement, b: ViewportMeasurement): boolean {
  return (
    a.viewportWidth === b.viewportWidth &&
    a.viewportHeight === b.viewportHeight &&
    a.charWidth === b.charWidth &&
    a.lineHeight === b.lineHeight &&
    a.paddingX === b.paddingX &&
    a.paddingY === b.paddingY &&
    a.rulerHeight === b.rulerHeight &&
    a.rootFontSize === b.rootFontSize
  );
}

export function outcomeDiffers(a: RenderOutcome, b: RenderOutcome): boolean {
  return (
    a.picture !== b.picture ||
    a.error !== b.error ||
    a.owners !== b.owners ||
    !sameWindow(a.window, b.window) ||
    a.contentMin.x !== b.contentMin.x ||
    a.contentMin.y !== b.contentMin.y ||
    a.extentCells.width !== b.extentCells.width ||
    a.extentCells.height !== b.extentCells.height ||
    a.scrollableSizePx.width !== b.scrollableSizePx.width ||
    a.scrollableSizePx.height !== b.scrollableSizePx.height ||
    a.metrics.charWidth !== b.metrics.charWidth ||
    a.metrics.lineHeight !== b.metrics.lineHeight ||
    a.rulerWidth !== b.rulerWidth
  );
}

function rulerWidthForFootprint(
  footprint: Footprint | null,
  measurement: ViewportMeasurement,
  showGrid: boolean,
): number {
  const contentMin = contentMinFor(footprint);
  const provisionalWindowSize = windowSizeFor({
    viewportWidth: measurement.viewportWidth,
    viewportHeight: measurement.viewportHeight,
    charWidth: measurement.charWidth,
    lineHeight: measurement.lineHeight,
    paddingX: measurement.paddingX,
    paddingY: measurement.paddingY,
    rulerWidth: 0,
    rulerHeight: measurement.rulerHeight,
  });
  const provisionalFar = farFor(footprint, provisionalWindowSize);
  const digits = rowRulerDigitsForRange(contentMin.y, provisionalFar.height);
  return showGrid
    ? rulerYWidthForDigits(digits, measurement.charWidth, measurement.rootFontSize)
    : 0;
}

export function computeRenderWindowGeometry(input: {
  footprint: Footprint | null;
  measurement: ViewportMeasurement;
  showGrid: boolean;
}): RenderWindowGeometry {
  const { footprint, measurement, showGrid } = input;
  const contentMin = contentMinFor(footprint);
  const rulerWidth = rulerWidthForFootprint(footprint, measurement, showGrid);
  const windowSize = windowSizeFor({
    viewportWidth: measurement.viewportWidth,
    viewportHeight: measurement.viewportHeight,
    charWidth: measurement.charWidth,
    lineHeight: measurement.lineHeight,
    paddingX: measurement.paddingX,
    paddingY: measurement.paddingY,
    rulerWidth,
    rulerHeight: measurement.rulerHeight,
  });
  const extentCells = extentCellsFor(footprint, windowSize);
  const scrollableSizePx = scrollableSizePxForMeasurement({
    measurement,
    rulerWidth,
    footprint,
  });
  return {
    contentMin,
    windowSize,
    extentCells,
    scrollableSizePx,
    metrics: { charWidth: measurement.charWidth, lineHeight: measurement.lineHeight },
    rulerWidth,
  };
}

export function scrollableSizePxForMeasurement(input: {
  measurement: ViewportMeasurement;
  rulerWidth: number;
  footprint: Footprint | null;
}): ScrollableSizePx {
  const { measurement, rulerWidth, footprint } = input;
  return scrollableSizePxFor({
    viewportWidth: measurement.viewportWidth,
    viewportHeight: measurement.viewportHeight,
    rulerWidth,
    rulerHeight: measurement.rulerHeight,
    paddingX: measurement.paddingX,
    paddingY: measurement.paddingY,
    charWidth: measurement.charWidth,
    lineHeight: measurement.lineHeight,
    footprint,
  });
}

export function measureWindowSizeForFootprint(
  footprint: Footprint | null,
  measurement: ViewportMeasurement,
  showGrid: boolean,
): WindowSize {
  const rulerWidth = rulerWidthForFootprint(footprint, measurement, showGrid);
  return windowSizeFor({
    viewportWidth: measurement.viewportWidth,
    viewportHeight: measurement.viewportHeight,
    charWidth: measurement.charWidth,
    lineHeight: measurement.lineHeight,
    paddingX: measurement.paddingX,
    paddingY: measurement.paddingY,
    rulerWidth,
    rulerHeight: measurement.rulerHeight,
  });
}

export function resolveRenderOrigin(input: ResolveRenderOriginInput): CellOrigin {
  if (input.source === "scroll" || (input.source === "resize" && input.scrollObserved)) {
    return originForScroll({
      scrollLeft: input.scrollLeft,
      scrollTop: input.scrollTop,
      charWidth: input.measurement.charWidth,
      lineHeight: input.measurement.lineHeight,
      extentCells: input.extentCells,
      windowSize: input.windowSize,
      contentMin: input.contentMin,
    });
  }
  if (input.targetOrigin !== undefined) {
    return clampOrigin(input.targetOrigin, input.extentCells, input.windowSize, input.contentMin);
  }
  if (input.source === "session" && input.resetOrigin) {
    return { x: 0, y: 0 };
  }
  return clampOrigin(input.previousOrigin, input.extentCells, input.windowSize, input.contentMin);
}

export function sameLastRenderWindow(
  lastRender: LastRender | null,
  session: DiagramSession,
  window: WindowRect,
  extentCells: CellExtent,
  footprint: Footprint | null,
): boolean {
  return (
    lastRender !== null &&
    lastRender.session === session &&
    sameWindow(lastRender.window, window) &&
    lastRender.extentCells.width === extentCells.width &&
    lastRender.extentCells.height === extentCells.height &&
    sameFootprint(lastRender.footprint, footprint)
  );
}

export function canReuseLastPicture(input: CanReuseLastPictureInput): boolean {
  return (
    input.source !== "session" &&
    input.previousError === null &&
    sameLastRenderWindow(
      input.lastRender,
      input.session,
      input.window,
      input.extentCells,
      input.footprint,
    )
  );
}

export function scrollSyncForRender(input: ScrollSyncForRenderInput): ScrollSync | null {
  if ((input.source === "session" && input.resetOrigin) || input.source === "resize") {
    return scrollForOrigin(input.origin, input.contentMin, input.metrics);
  }
  if (input.source !== "session") {
    return null;
  }
  const contentMinChanged =
    input.previousContentMin.x !== input.contentMin.x ||
    input.previousContentMin.y !== input.contentMin.y;
  const originChanged =
    input.origin.x !== input.previousOrigin.x || input.origin.y !== input.previousOrigin.y;
  return originChanged || contentMinChanged
    ? scrollForOrigin(input.origin, input.contentMin, input.metrics)
    : null;
}
