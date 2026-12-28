import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { RefObject } from "react";
import type {
  DescriptionShape,
  DiagramSession,
  Footprint,
  OpenSession,
  WindowRect,
} from "../session/diagram-session.ts";
import { EMPTY_DESCRIPTION } from "../session/diagram-session.ts";
import { useDiagramSession } from "../session/use-diagram-session.ts";
import type { CellExtent, CellOrigin, ViewportMeasurement, WindowSize } from "./geometry.ts";
import { measureViewport } from "./measure.ts";
import {
  canReuseLastPicture,
  computeRenderWindowGeometry,
  emptyOutcome,
  measureWindowSizeForFootprint,
  outcomeDiffers,
  outcomeReducer,
  resolveRenderOrigin,
  sameMeasurement,
  scrollSyncForRender,
} from "./viewport-outcome.ts";
import type { LastRender, RenderOptions, RenderOutcome, ScrollSync } from "./viewport-outcome.ts";
import { useFrameScheduler } from "./use-frame-scheduler.ts";

export interface ViewportRendererRefs {
  viewportRef: RefObject<HTMLElement | null>;
  probeRef: RefObject<HTMLDivElement | null>;
  rulerXRef: RefObject<HTMLDivElement | null>;
  rulerYRef: RefObject<HTMLDivElement | null>;
}

export interface ViewportRendererOptions {
  openSession: OpenSession;
  startupDraft: string | null;
  zoomScale: number;
  showGrid: boolean;
  roadmapOpen: boolean;
  onInitialRejected?: () => void;
}

export interface ViewportRenderer extends ViewportRendererRefs {
  outcome: RenderOutcome;
  shapesById: ReadonlyMap<number, DescriptionShape>;
  getSession: () => DiagramSession | null;
  replaceSession: (next: DiagramSession) => boolean;
  isMounted: () => boolean;
  getOutcome: () => RenderOutcome;
  applyOutcome: (next: RenderOutcome) => void;
  setError: (error: string | null) => void;
  renderCurrentWindow: (session: DiagramSession, options: RenderOptions) => boolean;
  windowSizeForFootprint: (footprint: Footprint) => WindowSize;
  currentOriginForAutoScroll: () => CellOrigin;
  setPendingAdoptionOrigin: (origin: CellOrigin | null) => void;
}

interface ViewportPipeline {
  outcome: RenderOutcome;
  zoomScale: number;
  showGrid: boolean;
  lastRender: LastRender | null;
  lastMeasurement: ViewportMeasurement | null;
  origin: CellOrigin;
  pendingAdoptionOrigin: CellOrigin | null;
  pendingScrollSync: ScrollSync | null;
  programmaticScroll: ScrollSync | null;
}

const EMPTY_SHAPES_BY_ID: ReadonlyMap<number, DescriptionShape> = new Map();

function fallbackMeasurement(zoomScale: number): ViewportMeasurement {
  return {
    viewportWidth: 0,
    viewportHeight: 0,
    charWidth: 13 * zoomScale * 0.6,
    lineHeight: 13 * zoomScale * 1.15,
    paddingX: 0,
    paddingY: 0,
    rulerHeight: 0,
    rootFontSize: 16,
  };
}

export function measureCurrentViewport(
  viewportRef: RefObject<HTMLElement | null>,
  probeRef: RefObject<HTMLDivElement | null>,
  rulerXRef: RefObject<HTMLDivElement | null>,
  showGrid: boolean,
  zoomScale: number,
): ViewportMeasurement {
  const viewportEl = viewportRef.current;
  if (viewportEl === null) {
    return fallbackMeasurement(zoomScale);
  }
  return measureViewport({
    viewportEl,
    probeEl: probeRef.current,
    rulerXEl: rulerXRef.current,
    showGrid,
    zoomScale,
  });
}

export function applyScrollSyncNow(
  sync: ScrollSync | null,
  viewportRef: RefObject<HTMLElement | null>,
  pipeline: { programmaticScroll: ScrollSync | null },
): void {
  if (sync === null) {
    return;
  }
  const viewport = viewportRef.current;
  if (viewport === null) {
    return;
  }
  const changed = viewport.scrollLeft !== sync.left || viewport.scrollTop !== sync.top;
  viewport.scrollLeft = sync.left;
  viewport.scrollTop = sync.top;
  // Browsers may round fractional scroll offsets; ignore the scroll event this write causes so
  // the next scroll-derived origin does not land one cell off.
  pipeline.programmaticScroll = changed ? sync : null;
}

export function useViewportRenderer(options: ViewportRendererOptions): ViewportRenderer {
  const { openSession, startupDraft, zoomScale, showGrid, roadmapOpen, onInitialRejected } =
    options;

  const [outcome, dispatchOutcome] = useReducer(outcomeReducer, undefined, emptyOutcome);
  const [shapesById, setShapesById] =
    useState<ReadonlyMap<number, DescriptionShape>>(EMPTY_SHAPES_BY_ID);
  const viewportRef = useRef<HTMLElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const rulerXRef = useRef<HTMLDivElement | null>(null);
  const rulerYRef = useRef<HTMLDivElement | null>(null);
  const pipelineRef = useRef<ViewportPipeline>({
    outcome: emptyOutcome(),
    zoomScale,
    showGrid,
    lastRender: null,
    lastMeasurement: null,
    origin: { x: 0, y: 0 },
    pendingAdoptionOrigin: null,
    pendingScrollSync: null,
    programmaticScroll: null,
  });

  const applyOutcome = useCallback((next: RenderOutcome): void => {
    pipelineRef.current.outcome = next;
    dispatchOutcome(next);
  }, []);

  function setError(error: string | null): void {
    applyOutcome({ ...pipelineRef.current.outcome, error });
  }

  function getOutcome(): RenderOutcome {
    return pipelineRef.current.outcome;
  }

  function setPendingAdoptionOrigin(origin: CellOrigin | null): void {
    pipelineRef.current.pendingAdoptionOrigin = origin;
  }

  function currentOriginForAutoScroll(): CellOrigin {
    const currentWindow = pipelineRef.current.outcome.window;
    return currentWindow !== null
      ? { x: currentWindow.x, y: currentWindow.y }
      : pipelineRef.current.origin;
  }

  const takeProgrammaticScroll = useCallback((): ScrollSync | null => {
    const pipeline = pipelineRef.current;
    const expected = pipeline.programmaticScroll;
    pipeline.programmaticScroll = null;
    return expected;
  }, []);

  function updateShapesFromSession(session: DiagramSession): void {
    try {
      const nextShapes = new Map<number, DescriptionShape>();
      for (const shape of session.describe().shapes) {
        nextShapes.set(shape.id, shape);
      }
      setShapesById(nextShapes);
    } catch {
      setShapesById(EMPTY_SHAPES_BY_ID);
    }
  }

  // Single internal entry point for every render flow: opening, session replacement, generation,
  // scroll, resize, zoom, drawer and grid/rulers toggle all go through it.
  const renderCurrentWindow = useCallback(
    (session: DiagramSession, renderOptions: RenderOptions): boolean => {
      const { source, resetOrigin, scrollObserved = false } = renderOptions;
      const pipeline = pipelineRef.current;
      const measurement = measureCurrentViewport(
        viewportRef,
        probeRef,
        rulerXRef,
        pipeline.showGrid,
        pipeline.zoomScale,
      );
      pipeline.lastMeasurement = measurement;

      let footprint: Footprint | null;
      try {
        footprint = session.footprint();
      } catch (error) {
        applyOutcome({ ...pipeline.outcome, error: String(error) });
        return false;
      }

      const geometry = computeRenderWindowGeometry({
        footprint,
        measurement,
        showGrid: pipeline.showGrid,
      });
      const viewport = viewportRef.current;
      const previous = pipeline.outcome;
      const previousOrigin = pipeline.origin;
      const origin = resolveRenderOrigin({
        source,
        scrollObserved,
        targetOrigin: renderOptions.targetOrigin,
        resetOrigin,
        scrollLeft: viewport?.scrollLeft ?? 0,
        scrollTop: viewport?.scrollTop ?? 0,
        measurement,
        contentMin: geometry.contentMin,
        extentCells: geometry.extentCells,
        windowSize: geometry.windowSize,
        previousOrigin,
      });
      const windowRect: WindowRect = {
        x: origin.x,
        y: origin.y,
        width: geometry.windowSize.width,
        height: geometry.windowSize.height,
      };
      const extentCells: CellExtent = geometry.extentCells;
      const canDeduplicate = canReuseLastPicture({
        source,
        previousError: previous.error,
        lastRender: pipeline.lastRender,
        session,
        window: windowRect,
        extentCells,
        footprint,
      });

      let nextOutcome: RenderOutcome;
      if (canDeduplicate) {
        nextOutcome = {
          picture: previous.picture,
          owners: previous.owners,
          error: null,
          window: windowRect,
          contentMin: geometry.contentMin,
          extentCells,
          scrollableSizePx: geometry.scrollableSizePx,
          metrics: geometry.metrics,
          rulerWidth: geometry.rulerWidth,
        };
      } else {
        let picture;
        try {
          picture = session.render(windowRect);
        } catch (error) {
          applyOutcome({ ...previous, error: String(error) });
          return false;
        }
        nextOutcome = {
          picture,
          owners: picture.owners,
          error: null,
          window: windowRect,
          contentMin: geometry.contentMin,
          extentCells,
          scrollableSizePx: geometry.scrollableSizePx,
          metrics: geometry.metrics,
          rulerWidth: geometry.rulerWidth,
        };
        pipeline.lastRender = { session, window: windowRect, extentCells, footprint };
      }

      const scrollSync = scrollSyncForRender({
        source,
        resetOrigin,
        origin,
        contentMin: geometry.contentMin,
        metrics: geometry.metrics,
        previousOrigin,
        previousContentMin: previous.contentMin,
      });
      pipeline.origin = origin;
      if (source === "session") {
        updateShapesFromSession(session);
      }
      const changed = outcomeDiffers(previous, nextOutcome);
      if (changed) {
        if (scrollSync !== null) {
          pipeline.pendingScrollSync = scrollSync;
        }
        applyOutcome(nextOutcome);
      } else if (scrollSync !== null) {
        applyScrollSyncNow(scrollSync, viewportRef, pipeline);
      }
      return true;
    },
    [applyOutcome, probeRef, rulerXRef, viewportRef],
  );

  const { getSession, replaceSession, isMounted } = useDiagramSession({
    initial: startupDraft ?? EMPTY_DESCRIPTION,
    initialFallback: startupDraft !== null ? EMPTY_DESCRIPTION : undefined,
    openSession,
    renderSession: (session) => {
      const targetOrigin = pipelineRef.current.pendingAdoptionOrigin;
      pipelineRef.current.pendingAdoptionOrigin = null;
      return renderCurrentWindow(session, {
        source: "session",
        resetOrigin: true,
        ...(targetOrigin !== null ? { targetOrigin } : {}),
      });
    },
    onOpenError: (message) => {
      setShapesById(EMPTY_SHAPES_BY_ID);
      applyOutcome({ ...emptyOutcome(), error: message });
    },
    onInitialRejected,
    onCleanup: () => {
      const pipeline = pipelineRef.current;
      pipeline.lastRender = null;
      pipeline.pendingScrollSync = null;
      pipeline.pendingAdoptionOrigin = null;
      pipeline.programmaticScroll = null;
    },
  });

  useFrameScheduler({
    getSession,
    renderCurrentWindow,
    viewportRef,
    takeProgrammaticScroll,
    zoomScale,
    showGrid,
    roadmapOpen,
  });

  const windowSizeForFootprint = useCallback(
    (footprint: Footprint): WindowSize => {
      const pipeline = pipelineRef.current;
      return measureWindowSizeForFootprint(
        footprint,
        measureCurrentViewport(
          viewportRef,
          probeRef,
          rulerXRef,
          pipeline.showGrid,
          pipeline.zoomScale,
        ),
        pipeline.showGrid,
      );
    },
    [probeRef, rulerXRef, viewportRef],
  );

  useLayoutEffect(() => {
    pipelineRef.current.zoomScale = zoomScale;
    pipelineRef.current.showGrid = showGrid;
  }, [zoomScale, showGrid]);

  // Applies the pixel scroll after React commits the new scrollable content size, so the browser
  // cannot clamp the position against the previous, smaller spacer while zooming in.
  useLayoutEffect(() => {
    const pending = pipelineRef.current.pendingScrollSync;
    if (pending === null) {
      return;
    }
    pipelineRef.current.pendingScrollSync = null;
    applyScrollSyncNow(pending, viewportRef, pipelineRef.current);
  });

  // On the first commit with a picture the rulers mount after the initial measure; re-settle the
  // measurement once (`useLayoutEffect`) when that changes the measured rect.
  const hasPicture = outcome.picture !== null;
  useLayoutEffect(() => {
    if (!hasPicture) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const pipeline = pipelineRef.current;
    const measurement = measureCurrentViewport(
      viewportRef,
      probeRef,
      rulerXRef,
      pipeline.showGrid,
      pipeline.zoomScale,
    );
    const last = pipeline.lastMeasurement;
    if (last !== null && sameMeasurement(last, measurement)) {
      return;
    }
    renderCurrentWindow(session, { source: "resize", resetOrigin: false });
  }, [getSession, hasPicture, probeRef, renderCurrentWindow, rulerXRef, viewportRef]);

  return {
    viewportRef,
    probeRef,
    rulerXRef,
    rulerYRef,
    outcome,
    shapesById,
    getSession,
    replaceSession,
    isMounted,
    getOutcome,
    applyOutcome,
    setError,
    renderCurrentWindow,
    windowSizeForFootprint,
    currentOriginForAutoScroll,
    setPendingAdoptionOrigin,
  };
}
