import type {
  DiagramSession,
  Footprint,
  RenderedPicture,
  WindowRect,
} from "../session/diagram-session.ts";
import type { CellMetrics } from "./geometry.ts";

export type RenderSource = "camera" | "session";

export interface RenderOutcome {
  picture: RenderedPicture | null;
  error: string | null;
  // `owners[row][column]` is the id of the shape that decided that cell of the current window.
  // Empty cells are `null`.
  owners: RenderedPicture["owners"];
  window: WindowRect | null;
  metrics: CellMetrics;
  rulerWidth: number;
}

export interface LastRender {
  session: DiagramSession;
  window: WindowRect;
  footprint: Footprint | null;
}

export interface RenderOptions {
  source: RenderSource;
}

export interface CanReuseLastPictureInput {
  source: RenderSource;
  previousError: string | null;
  lastRender: LastRender | null;
  session: DiagramSession;
  window: WindowRect;
  footprint: Footprint | null;
}

export function emptyOutcome(): RenderOutcome {
  return {
    picture: null,
    error: null,
    owners: [],
    window: null,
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

export function outcomeDiffers(a: RenderOutcome, b: RenderOutcome): boolean {
  return (
    a.picture !== b.picture ||
    a.error !== b.error ||
    a.owners !== b.owners ||
    !sameWindow(a.window, b.window) ||
    a.metrics.charWidth !== b.metrics.charWidth ||
    a.metrics.lineHeight !== b.metrics.lineHeight ||
    a.rulerWidth !== b.rulerWidth
  );
}

export function sameLastRenderWindow(
  lastRender: LastRender | null,
  session: DiagramSession,
  window: WindowRect,
  footprint: Footprint | null,
): boolean {
  return (
    lastRender !== null &&
    lastRender.session === session &&
    sameWindow(lastRender.window, window) &&
    sameFootprint(lastRender.footprint, footprint)
  );
}

export function canReuseLastPicture(input: CanReuseLastPictureInput): boolean {
  return (
    input.source !== "session" &&
    input.previousError === null &&
    sameLastRenderWindow(input.lastRender, input.session, input.window, input.footprint)
  );
}
