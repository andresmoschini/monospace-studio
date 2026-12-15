import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactElement } from "react";
import { MonospaceSession } from "monospace-wasm";
import type { Footprint, RenderedPicture, WindowRect } from "monospace-wasm";
import { drawing } from "./drawing.ts";
import { generateFromPrompt } from "./generate.ts";
import type { GenerationTelemetry } from "./generate.ts";
import {
  buildColumnRuler,
  buildRowRuler,
  clampOrigin,
  extentCellsFor,
  measureViewport,
  originForScroll,
  renderCompleteDiagramText,
  rulerYWidthFor,
  scrollableSizePxFor,
  windowSizeFor,
} from "./viewport.ts";
import type {
  CellExtent,
  CellMetrics,
  CellOrigin,
  ScrollableSizePx,
  ViewportMeasurement,
} from "./viewport.ts";
const ZOOM_LEVELS = [75, 100, 125, 150] as const;
const REPO_URL = "https://github.com/andresmoschini/monospace";
const STUDIO_REPO_URL = "https://github.com/andresmoschini/monospace-studio";
const DOCS_URL = "https://github.com/andresmoschini/monospace-studio#readme";
const LIVE_URL = "https://monospace-studio.andresmoschini.workers.dev/";
const SHIPMAS_URL = "https://merryshipmas.com/";

type RenderSource = "scroll" | "resize" | "session";

interface RenderOutcome {
  picture: RenderedPicture | null;
  error: string | null;
  // `owners[row][column]` is the id of the shape that decided that cell of the current window,
  // kept as delivered for the increments that interact with the drawing. Empty cells are `null`.
  owners: RenderedPicture["owners"];
  window: WindowRect | null;
  extentCells: CellExtent;
  scrollableSizePx: ScrollableSizePx;
  metrics: CellMetrics;
  rulerWidth: number;
}

interface LastRender {
  session: MonospaceSession;
  window: WindowRect;
  extentCells: CellExtent;
  footprint: Footprint | null;
}

function sameFootprint(a: Footprint | null, b: Footprint | null): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }
  return a.min.x === b.min.x && a.min.y === b.min.y && a.max.x === b.max.x && a.max.y === b.max.y;
}

interface PendingRender {
  source: RenderSource;
  resetOrigin: boolean;
  scrollObserved: boolean;
}

interface ScrollSync {
  left: number;
  top: number;
}

function emptyOutcome(): RenderOutcome {
  return {
    picture: null,
    error: null,
    owners: [],
    window: null,
    extentCells: { width: 0, height: 0 },
    scrollableSizePx: { width: 0, height: 0 },
    metrics: { charWidth: 0, lineHeight: 0 },
    rulerWidth: 0,
  };
}

function outcomeReducer(_current: RenderOutcome, next: RenderOutcome): RenderOutcome {
  return next;
}

function freeSession(session: MonospaceSession | null): void {
  if (session !== null) {
    session.free();
  }
}

function sameWindow(a: WindowRect | null, b: WindowRect | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function sameMeasurement(a: ViewportMeasurement, b: ViewportMeasurement): boolean {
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

function outcomeDiffers(a: RenderOutcome, b: RenderOutcome): boolean {
  return (
    a.picture !== b.picture ||
    a.error !== b.error ||
    a.owners !== b.owners ||
    !sameWindow(a.window, b.window) ||
    a.extentCells.width !== b.extentCells.width ||
    a.extentCells.height !== b.extentCells.height ||
    a.scrollableSizePx.width !== b.scrollableSizePx.width ||
    a.scrollableSizePx.height !== b.scrollableSizePx.height ||
    a.metrics.charWidth !== b.metrics.charWidth ||
    a.metrics.lineHeight !== b.metrics.lineHeight ||
    a.rulerWidth !== b.rulerWidth
  );
}

function isMobileViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 767px)").matches
  );
}

interface GhostTool {
  id: string;
  icon: string;
  label: string;
  badge: "NEXT" | "LATER";
  horizon: "next" | "later";
  hint: string;
}

const COMING_NEXT_TOOLS: readonly GhostTool[] = [
  {
    id: "open-save",
    icon: "📂",
    label: "Open/Save JSON / TXT",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: open and save JSON and plain-text diagram files.",
  },
  {
    id: "select-move",
    icon: "⬈",
    label: "Select & Move",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: select and move shapes directly on the canvas.",
  },
  {
    id: "undo-redo",
    icon: "⤺",
    label: "Undo / ⤻ Redo",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: step backward and forward through edits.",
  },
];

const LATER_TOOLS: readonly GhostTool[] = [
  {
    id: "draw-shape",
    icon: "✏",
    label: "Draw Shape",
    badge: "LATER",
    horizon: "later",
    hint: "Longer-term goal: richer shape editing controls.",
  },
  {
    id: "text-tool",
    icon: "T",
    label: "Text Tool",
    badge: "LATER",
    horizon: "later",
    hint: "Longer-term goal: direct text placement with keyboard parity.",
  },
];

export default function App(): ReactElement {
  // The active session is held in a ref as the single owner of the diagram. It is opened by the
  // layout effect below — never in a state initializer, whose double invocation under StrictMode
  // would open a session nothing frees — and freed on unmount or replacement (see replaceSession).
  const sessionRef = useRef<MonospaceSession | null>(null);
  const mountedRef = useRef<boolean>(false);
  const [outcome, dispatchOutcome] = useReducer(outcomeReducer, undefined, emptyOutcome);
  const lastOutcomeRef = useRef<RenderOutcome>(emptyOutcome());
  const [prompt, setPrompt] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<GenerationTelemetry | null>(null);
  const [roadmapOpen, setRoadmapOpen] = useState<boolean>(() => !isMobileViewport());
  const [zoomIndex, setZoomIndex] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [shareCopied, setShareCopied] = useState<boolean>(false);
  const [diagramCopied, setDiagramCopied] = useState<boolean>(false);
  const [highlightedHorizon, setHighlightedHorizon] = useState<"next" | "later" | null>(null);

  const shareTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const viewportRef = useRef<HTMLElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const rulerXRef = useRef<HTMLDivElement | null>(null);
  const rulerYRef = useRef<HTMLDivElement | null>(null);
  const originRef = useRef<CellOrigin>({ x: 0, y: 0 });
  const lastRenderRef = useRef<LastRender | null>(null);
  const lastMeasurementRef = useRef<ViewportMeasurement | null>(null);
  const pendingScrollSyncRef = useRef<ScrollSync | null>(null);
  const programmaticScrollRef = useRef<ScrollSync | null>(null);
  const pendingRenderRef = useRef<PendingRender | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const rafIsTimeoutRef = useRef<boolean>(false);

  const zoomPercent = ZOOM_LEVELS[zoomIndex] ?? 100;
  const zoomScale = zoomPercent / 100;
  const zoomScaleRef = useRef<number>(zoomScale);
  const showGridRef = useRef<boolean>(showGrid);
  const resizeTriggerRef = useRef<{ zoomScale: number; showGrid: boolean; roadmapOpen: boolean }>({
    zoomScale,
    showGrid,
    roadmapOpen,
  });

  const applyOutcome = useCallback((next: RenderOutcome): void => {
    lastOutcomeRef.current = next;
    dispatchOutcome(next);
  }, []);

  const measureCurrentViewport = useCallback((): ViewportMeasurement => {
    const viewportEl = viewportRef.current;
    if (viewportEl === null) {
      return {
        viewportWidth: 0,
        viewportHeight: 0,
        charWidth: 13 * zoomScaleRef.current * 0.6,
        lineHeight: 13 * zoomScaleRef.current * 1.15,
        paddingX: 0,
        paddingY: 0,
        rulerHeight: 0,
        rootFontSize: 16,
      };
    }
    return measureViewport({
      viewportEl,
      probeEl: probeRef.current,
      rulerXEl: rulerXRef.current,
      showGrid: showGridRef.current,
      zoomScale: zoomScaleRef.current,
    });
  }, []);

  const applyScrollSyncNow = useCallback((sync: ScrollSync | null): void => {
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
    programmaticScrollRef.current = changed ? sync : null;
  }, []);

  // Single internal entry point for every render flow: opening, session replacement, generation,
  // scroll, resize, zoom, drawer and grid/rulers toggle all go through it.
  const renderCurrentWindow = useCallback(
    (
      session: MonospaceSession,
      options: { source: RenderSource; resetOrigin: boolean; scrollObserved?: boolean },
    ): boolean => {
      const { source, resetOrigin, scrollObserved = false } = options;
      const measurement = measureCurrentViewport();
      lastMeasurementRef.current = measurement;
      const {
        viewportWidth,
        viewportHeight,
        charWidth,
        lineHeight,
        paddingX,
        paddingY,
        rulerHeight,
        rootFontSize,
      } = measurement;

      let footprint: Footprint | null;
      try {
        footprint = session.footprint();
      } catch (error) {
        applyOutcome({ ...lastOutcomeRef.current, error: String(error) });
        return false;
      }

      // The row-ruler width only affects the available width; derive it from the height's
      // extent digits and the current cell metrics so the measurement never reads the previous
      // painted ruler width.
      const provisionalWindowSize = windowSizeFor({
        viewportWidth,
        viewportHeight,
        charWidth,
        lineHeight,
        paddingX,
        paddingY,
        rulerWidth: 0,
        rulerHeight,
      });
      const provisionalExtent = extentCellsFor(footprint, provisionalWindowSize);
      const rulerWidth = showGridRef.current
        ? rulerYWidthFor(provisionalExtent.height, charWidth, rootFontSize)
        : 0;
      const windowSize = windowSizeFor({
        viewportWidth,
        viewportHeight,
        charWidth,
        lineHeight,
        paddingX,
        paddingY,
        rulerWidth,
        rulerHeight,
      });
      const extentCells = extentCellsFor(footprint, windowSize);
      const scrollableSizePx = scrollableSizePxFor({
        viewportWidth,
        viewportHeight,
        rulerWidth,
        rulerHeight,
        paddingX,
        paddingY,
        charWidth,
        lineHeight,
        footprint,
      });
      const viewport = viewportRef.current;
      const scrollLeft = viewport?.scrollLeft ?? 0;
      const scrollTop = viewport?.scrollTop ?? 0;
      const previousOrigin = originRef.current;

      let origin: CellOrigin;
      if (source === "scroll" || (source === "resize" && scrollObserved)) {
        origin = originForScroll({
          scrollLeft,
          scrollTop,
          charWidth,
          lineHeight,
          extentCells,
          windowSize,
        });
      } else if (source === "session" && resetOrigin) {
        origin = { x: 0, y: 0 };
      } else {
        origin = clampOrigin(originRef.current, extentCells, windowSize);
      }

      const windowRect: WindowRect = {
        x: origin.x,
        y: origin.y,
        width: windowSize.width,
        height: windowSize.height,
      };
      const metrics: CellMetrics = { charWidth, lineHeight };
      const previous = lastOutcomeRef.current;
      const lastRender = lastRenderRef.current;
      const sameLastWindow =
        lastRender !== null &&
        lastRender.session === session &&
        lastRender.window.x === windowRect.x &&
        lastRender.window.y === windowRect.y &&
        lastRender.window.width === windowRect.width &&
        lastRender.window.height === windowRect.height &&
        lastRender.extentCells.width === extentCells.width &&
        lastRender.extentCells.height === extentCells.height &&
        sameFootprint(lastRender.footprint, footprint);
      // A session-sourced render follows a session replacement or, in spec 0008, a mutation of the
      // same session. Never deduplicate it even when its footprint and window are unchanged.
      const canDeduplicate = source !== "session" && sameLastWindow && previous.error === null;

      let nextOutcome: RenderOutcome;
      if (canDeduplicate) {
        nextOutcome = {
          picture: previous.picture,
          owners: previous.owners,
          error: null,
          window: windowRect,
          extentCells,
          scrollableSizePx,
          metrics,
          rulerWidth,
        };
      } else {
        let picture: RenderedPicture;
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
          extentCells,
          scrollableSizePx,
          metrics,
          rulerWidth,
        };
        lastRenderRef.current = { session, window: windowRect, extentCells, footprint };
      }

      let scrollSync: ScrollSync | null = null;
      if (source === "session" && resetOrigin) {
        scrollSync = { left: 0, top: 0 };
      } else if (source === "resize") {
        scrollSync = { left: origin.x * charWidth, top: origin.y * lineHeight };
      } else if (source === "session") {
        if (origin.x !== previousOrigin.x || origin.y !== previousOrigin.y) {
          scrollSync = { left: origin.x * charWidth, top: origin.y * lineHeight };
        }
      }

      originRef.current = origin;
      const changed = outcomeDiffers(previous, nextOutcome);
      if (changed) {
        if (scrollSync !== null) {
          pendingScrollSyncRef.current = scrollSync;
        }
        applyOutcome(nextOutcome);
      } else if (scrollSync !== null) {
        applyScrollSyncNow(scrollSync);
      }
      return true;
    },
    [applyOutcome, applyScrollSyncNow, measureCurrentViewport],
  );

  const cancelScheduledRender = useCallback((): void => {
    if (rafIdRef.current === null) {
      return;
    }
    if (rafIsTimeoutRef.current) {
      window.clearTimeout(rafIdRef.current);
    } else if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = null;
    rafIsTimeoutRef.current = false;
    pendingRenderRef.current = null;
  }, []);

  const scheduleRender = useCallback(
    (source: RenderSource, resetOrigin: boolean): void => {
      const existing = pendingRenderRef.current;
      if (source === "scroll") {
        // Remember that a scroll happened in this frame; a pending resize keeps priority but
        // derives its preserved origin cell from the scroll position instead of a stale cell.
        pendingRenderRef.current =
          existing === null
            ? { source: "scroll", resetOrigin: false, scrollObserved: true }
            : { ...existing, scrollObserved: true };
      } else {
        pendingRenderRef.current = {
          source,
          resetOrigin,
          scrollObserved: existing?.scrollObserved ?? false,
        };
      }
      if (rafIdRef.current !== null) {
        return;
      }
      const run = (): void => {
        rafIdRef.current = null;
        rafIsTimeoutRef.current = false;
        const pending = pendingRenderRef.current;
        pendingRenderRef.current = null;
        if (pending === null) {
          return;
        }
        const session = sessionRef.current;
        if (session === null) {
          return;
        }
        renderCurrentWindow(session, {
          source: pending.source,
          resetOrigin: pending.resetOrigin,
          scrollObserved: pending.scrollObserved,
        });
      };
      if (typeof requestAnimationFrame === "function") {
        rafIdRef.current = requestAnimationFrame(run);
        rafIsTimeoutRef.current = false;
      } else {
        rafIdRef.current = window.setTimeout(run, 0);
        rafIsTimeoutRef.current = true;
      }
    },
    [renderCurrentWindow],
  );

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Opens the initial session before the first paint, so the picture (or the error notice) is
  // already in place when the page shows. The cleanup frees the active session; under
  // StrictMode the simulated unmount frees the first session and the remount effect finds the
  // ref empty and reopens, so every open is matched by exactly one free and no call ever
  // lands on a freed instance.
  useLayoutEffect(() => {
    mountedRef.current = true;
    if (sessionRef.current === null) {
      let session: MonospaceSession | null = null;
      let openError: string | null = null;
      try {
        session = MonospaceSession.open(drawing);
      } catch (error) {
        openError = String(error);
      }
      if (session !== null) {
        if (renderCurrentWindow(session, { source: "session", resetOrigin: true })) {
          sessionRef.current = session;
        } else {
          freeSession(session);
        }
      } else if (openError !== null) {
        applyOutcome({ ...emptyOutcome(), error: openError });
      }
    }
    return () => {
      mountedRef.current = false;
      freeSession(sessionRef.current);
      sessionRef.current = null;
      lastRenderRef.current = null;
      pendingScrollSyncRef.current = null;
      programmaticScrollRef.current = null;
    };
  }, [applyOutcome, renderCurrentWindow]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) {
      return;
    }
    const onScroll = (): void => {
      const expected = programmaticScrollRef.current;
      if (expected !== null) {
        programmaticScrollRef.current = null;
        if (
          Math.abs(viewport.scrollLeft - expected.left) < 1 &&
          Math.abs(viewport.scrollTop - expected.top) < 1
        ) {
          return;
        }
      }
      scheduleRender("scroll", false);
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => {
        scheduleRender("resize", false);
      });
      observer.observe(viewport);
    }
    return () => {
      viewport.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      cancelScheduledRender();
    };
  }, [cancelScheduledRender, scheduleRender]);

  useLayoutEffect(() => {
    zoomScaleRef.current = zoomScale;
    showGridRef.current = showGrid;
  }, [zoomScale, showGrid]);

  useEffect(() => {
    const previous = resizeTriggerRef.current;
    if (
      previous.zoomScale === zoomScale &&
      previous.showGrid === showGrid &&
      previous.roadmapOpen === roadmapOpen
    ) {
      return;
    }
    resizeTriggerRef.current = { zoomScale, showGrid, roadmapOpen };
    scheduleRender("resize", false);
  }, [zoomScale, showGrid, roadmapOpen, scheduleRender]);

  // Applies the pixel scroll after React commits the new scrollable content size, so the browser
  // cannot clamp the position against the previous, smaller spacer while zooming in.
  useLayoutEffect(() => {
    const pending = pendingScrollSyncRef.current;
    if (pending === null) {
      return;
    }
    pendingScrollSyncRef.current = null;
    applyScrollSyncNow(pending);
  });

  // On the first commit with a picture the rulers mount after the initial measure; re-settle the
  // measurement once (`useLayoutEffect`) when that changes the measured rect.
  const hasPicture = outcome.picture !== null;
  useLayoutEffect(() => {
    if (!hasPicture) {
      return;
    }
    const session = sessionRef.current;
    if (session === null) {
      return;
    }
    const measurement = measureCurrentViewport();
    const last = lastMeasurementRef.current;
    if (last !== null && sameMeasurement(last, measurement)) {
      return;
    }
    renderCurrentWindow(session, { source: "resize", resetOrigin: false });
  }, [hasPicture, measureCurrentViewport, renderCurrentWindow]);

  useEffect(() => {
    if (!roadmapOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setRoadmapOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [roadmapOpen]);

  function handleCycleZoom(): void {
    setZoomIndex((current) => (current + 1) % ZOOM_LEVELS.length);
  }

  function handleGhostToolClick(horizon: "next" | "later"): void {
    setRoadmapOpen(true);
    setHighlightedHorizon(horizon);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedHorizon(null);
    }, 1800);
  }

  // Single session-replacement path, and atomic: the new session is rendered first, and only
  // a successful render swaps it in — the previous session is freed, the stored picture is
  // replaced, and session-scoped UI resets (any active alert clears and the generation
  // telemetry badge drops, unless the caller sets its own right after). A render refusal
  // frees the failed session and keeps the previous session, picture and badge untouched,
  // showing the error as the alert instead; it answers false so the caller can tell.
  function replaceSession(next: MonospaceSession): boolean {
    const previous = sessionRef.current;
    if (!renderCurrentWindow(next, { source: "session", resetOrigin: true })) {
      if (previous !== next) {
        freeSession(next);
      }
      return false;
    }
    if (previous !== next) {
      sessionRef.current = next;
      freeSession(previous);
    }
    setGenerationError(null);
    setTelemetry(null);
    return true;
  }

  async function handleGenerateSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isGenerating) {
      return;
    }
    if (prompt.trim().length === 0) {
      setGenerationError("Prompt must be 1 to 1000 characters");
      return;
    }

    setIsGenerating(true);
    setGenerationError(null);
    try {
      const result = await generateFromPrompt(prompt);
      if (!mountedRef.current) {
        // Unmounted while the generation was in flight: no cleanup will run again for the
        // accepted session, so free it here instead of storing it on a dead component.
        if (result.status === "success") {
          freeSession(result.session);
        }
        return;
      }
      if (result.status === "success") {
        if (replaceSession(result.session)) {
          setTelemetry(result.telemetry);
        }
      } else {
        // A8/A7: the previous picture and telemetry badge stay untouched on any failure.
        setGenerationError(result.error);
      }
    } catch (error) {
      if (mountedRef.current) {
        setGenerationError(String(error));
      }
    } finally {
      if (mountedRef.current) {
        setIsGenerating(false);
      }
    }
  }

  function handleShare(): void {
    const shareUrl =
      typeof window !== "undefined" && window.location.protocol.startsWith("http")
        ? window.location.href
        : LIVE_URL;

    const markCopied = (): void => {
      setShareCopied(true);
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
      shareTimerRef.current = window.setTimeout(() => {
        setShareCopied(false);
      }, 2000);
    };

    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(shareUrl).then(markCopied, markCopied);
      return;
    }
    markCopied();
  }

  function handleCopyDiagram(): void {
    const session = sessionRef.current;
    if (session === null) return;
    let text: string;
    try {
      text = renderCompleteDiagramText(session);
    } catch (error) {
      applyOutcome({ ...lastOutcomeRef.current, error: String(error) });
      return;
    }
    if (lastOutcomeRef.current.error !== null) {
      applyOutcome({ ...lastOutcomeRef.current, error: null });
    }

    const markCopied = (): void => {
      setDiagramCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setDiagramCopied(false);
      }, 2000);
    };

    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(text).then(markCopied, markCopied);
      return;
    }
    markCopied();
  }

  const canvasStyle = {
    "--zoom": String(zoomScale),
  } as CSSProperties;
  const renderedWindow = outcome.window;
  const originX = renderedWindow?.x ?? 0;
  const originY = renderedWindow?.y ?? 0;
  const rowCount = outcome.owners.length || renderedWindow?.height || 0;
  const colCount = outcome.owners[0]?.length ?? renderedWindow?.width ?? 0;
  const charWidth = outcome.metrics.charWidth;
  const lineHeight = outcome.metrics.lineHeight;
  const columnRuler =
    renderedWindow === null ? null : buildColumnRuler(originX, renderedWindow.width);
  const rowRuler =
    renderedWindow === null
      ? ""
      : buildRowRuler(originY, renderedWindow.height, outcome.extentCells.height);

  return (
    <div className="studio-shell">
      <header className="top-bar">
        <div className="top-bar-left">
          <span className="brand-mark" aria-hidden="true">
            ┌┐
          </span>
          <h1 className="brand-title">Monospace Studio</h1>
          <a className="shipmas-badge" href={SHIPMAS_URL} target="_blank" rel="noreferrer">
            Merry Shipmas &apos;26
          </a>
          <span
            className={`status-pill ${outcome.error !== null ? "status-pill-error" : "status-pill-live"}`}
          >
            <span className="status-dot" aria-hidden="true">
              ●
            </span>{" "}
            {outcome.error !== null ? "WASM Error" : "WASM Live"}
          </span>
        </div>

        <div className="top-bar-right">
          <button
            type="button"
            className={`roadmap-toggle ${roadmapOpen ? "is-open" : ""}`}
            aria-expanded={roadmapOpen}
            aria-controls="roadmap-drawer"
            onClick={() => setRoadmapOpen((open) => !open)}
          >
            <span className="roadmap-toggle-full">Roadmap · Next: Open/Save ➔</span>
            <span className="roadmap-toggle-compact">Roadmap</span>
            <span className="roadmap-chevron" aria-hidden="true">
              {roadmapOpen ? "▾" : "▸"}
            </span>
          </button>

          <div className="top-bar-links">
            <button
              type="button"
              className="top-action-btn"
              title="Copy Monospace Studio URL to share the web app"
              onClick={handleShare}
            >
              {shareCopied ? "Studio link copied" : "Share studio"}
            </button>
            <a className="text-link top-bar-link" href={DOCS_URL} target="_blank" rel="noreferrer">
              Docs
            </a>
            <a
              className="text-link text-link-mono top-bar-link"
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
            >
              andresmoschini/monospace
            </a>
          </div>
        </div>
      </header>

      <div className="studio-body">
        <nav className="toolbar" aria-label="Editor tools">
          <div className="toolbar-section">
            <p className="toolbar-heading">Canvas</p>
            <button
              type="button"
              className={`tool-btn ${diagramCopied ? "is-active" : ""}`}
              disabled={outcome.picture === null}
              onClick={handleCopyDiagram}
              title="Copy diagram as text"
            >
              <span className="tool-icon" aria-hidden="true">
                ⧉
              </span>
              <span className="tool-label">
                {diagramCopied ? "Copied as text" : "Copy diagram as text"}
              </span>
            </button>

            <button
              type="button"
              className="tool-btn"
              onClick={handleCycleZoom}
              title="Cycle canvas zoom level (75%, 100%, 125%, 150%)"
            >
              <span className="tool-icon" aria-hidden="true">
                ⊕
              </span>
              <span className="tool-label">Zoom ({zoomPercent}%)</span>
            </button>

            <button
              type="button"
              className={`tool-btn ${showGrid ? "is-active" : ""}`}
              aria-pressed={showGrid}
              onClick={() => setShowGrid((visible) => !visible)}
              title="Toggle drafting dot grid and cell rulers"
            >
              <span className="tool-icon" aria-hidden="true">
                ⊞
              </span>
              <span className="tool-label">Grid &amp; Rulers</span>
            </button>
          </div>

          <div className="toolbar-section toolbar-section-ghost">
            <p className="toolbar-heading">Coming Next</p>
            {COMING_NEXT_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="tool-btn tool-btn-ghost"
                aria-disabled="true"
                title={tool.hint}
                onClick={() => handleGhostToolClick(tool.horizon)}
              >
                <span className="tool-icon" aria-hidden="true">
                  {tool.icon}
                </span>
                <span className="tool-label">{tool.label}</span>
                <span className="tool-badge tool-badge-next">{tool.badge}</span>
              </button>
            ))}
          </div>

          <div className="toolbar-section toolbar-section-ghost">
            <p className="toolbar-heading">Later</p>
            {LATER_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="tool-btn tool-btn-ghost tool-btn-later"
                aria-disabled="true"
                title={tool.hint}
                onClick={() => handleGhostToolClick(tool.horizon)}
              >
                <span className="tool-icon" aria-hidden="true">
                  {tool.icon}
                </span>
                <span className="tool-label">{tool.label}</span>
                <span className="tool-badge tool-badge-later">{tool.badge}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="canvas-column">
          <form
            className="prompt-bar"
            onSubmit={(event) => {
              void handleGenerateSubmit(event);
            }}
            aria-busy={isGenerating}
          >
            <div className="prompt-bar-main">
              <label className="prompt-label" htmlFor="diagram-prompt">
                ✨ Describe a diagram
              </label>
              <textarea
                id="diagram-prompt"
                className="prompt-input"
                rows={2}
                maxLength={1000}
                disabled={isGenerating}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="A login box with a field above a button, both inside a frame"
              />
              <button type="submit" className="prompt-submit" disabled={isGenerating}>
                {isGenerating ? "Generating…" : "Generate diagram"}
              </button>
              {telemetry !== null ? (
                <span className="generation-telemetry" data-testid="generation-telemetry">
                  ✨ {telemetry.model} · {telemetry.latencyMs} ms ·{" "}
                  {telemetry.tokensPerSec === null
                    ? "tokens/s n/a"
                    : `${String(telemetry.tokensPerSec)} tokens/s`}
                </span>
              ) : null}
            </div>
            {isGenerating ? (
              <p className="prompt-loading" role="status">
                Generating your diagram…
              </p>
            ) : null}
            {generationError !== null ? (
              <p className="prompt-error" role="alert">
                {generationError}
              </p>
            ) : null}
          </form>

          <div
            className="canvas-metrics-probe"
            aria-hidden="true"
            ref={probeRef}
            style={canvasStyle}
          >
            {"MMMMMMMMMM\nMMMMMMMMMM"}
          </div>

          {outcome.error !== null ? (
            <div className="canvas-error-wrap">
              <p className="render-error" role="alert">
                {outcome.error}
              </p>
            </div>
          ) : null}

          <main
            aria-label="Diagram canvas"
            className={`canvas-viewport ${showGrid ? "has-grid" : ""}`}
            ref={viewportRef}
            tabIndex={0}
          >
            {outcome.picture !== null && renderedWindow !== null ? (
              <div
                className={`canvas-grid ${showGrid ? "show-rulers" : "hide-rulers"}`}
                style={canvasStyle}
              >
                {showGrid ? (
                  <>
                    <div className="ruler-corner" aria-hidden="true">
                      0,0
                    </div>
                    <div
                      className="ruler-x"
                      aria-hidden="true"
                      ref={rulerXRef}
                      style={{ width: outcome.scrollableSizePx.width }}
                    >
                      <div className="ruler-x-slice" style={{ left: originX * charWidth }}>
                        <div>{columnRuler?.labels ?? ""}</div>
                        <div className="ruler-x-ticks">{columnRuler?.ticks ?? ""}</div>
                      </div>
                    </div>
                    <div
                      className="ruler-y"
                      aria-hidden="true"
                      ref={rulerYRef}
                      style={{
                        width: outcome.rulerWidth,
                        height: outcome.scrollableSizePx.height,
                      }}
                    >
                      <div className="ruler-y-slice" style={{ top: originY * lineHeight }}>
                        {rowRuler}
                      </div>
                    </div>
                  </>
                ) : null}

                <div
                  className="diagram-surface"
                  style={{
                    width: outcome.scrollableSizePx.width,
                    height: outcome.scrollableSizePx.height,
                  }}
                >
                  <pre
                    className="diagram-canvas"
                    data-testid="diagram-output"
                    style={{
                      left: originX * charWidth,
                      top: originY * lineHeight,
                    }}
                  >
                    {outcome.picture.text}
                  </pre>
                </div>
              </div>
            ) : null}
          </main>
        </div>

        {roadmapOpen ? (
          <>
            <div
              className="drawer-backdrop"
              aria-hidden="true"
              onClick={() => setRoadmapOpen(false)}
            />
            <aside
              id="roadmap-drawer"
              className="roadmap-drawer"
              data-testid="roadmap"
              aria-labelledby="roadmap-heading"
            >
              <div className="roadmap-header">
                <div>
                  <h2 id="roadmap-heading">Roadmap</h2>
                  <p className="roadmap-subtitle">
                    Monospace Studio belongs to the{" "}
                    <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
                      monospace project
                    </a>
                    , whose stages run in order:
                  </p>
                </div>
                <button
                  type="button"
                  className="drawer-close-btn"
                  aria-label="Close roadmap"
                  onClick={() => setRoadmapOpen(false)}
                >
                  ×
                </button>
              </div>

              <div className="roadmap-scroll">
                <ol className="roadmap-stages">
                  <li className="stage-done">
                    <span className="stage-num">1.</span>
                    <div>
                      <strong>core</strong> <span className="stage-check">✓</span> — the foundation
                      that every later stage builds on
                    </div>
                  </li>
                  <li className="stage-done">
                    <span className="stage-num">2.</span>
                    <div>
                      <strong>CLI</strong> <span className="stage-check">✓</span> — the command-line
                      tools
                    </div>
                  </li>
                  <li className="stage-done">
                    <span className="stage-num">3.</span>
                    <div>
                      <strong>terminal editor</strong> <span className="stage-check">✓</span> —
                      editing in a terminal
                    </div>
                  </li>
                  <li className="stage-done">
                    <span className="stage-num">4.</span>
                    <div>
                      <strong>WebAssembly</strong> <span className="stage-check">✓</span> — the
                      renderer compiled for the browser
                    </div>
                  </li>
                  <li className="stage-current">
                    <span className="stage-num">5.</span>
                    <div>
                      <strong>web app</strong>{" "}
                      <span className="stage-current-pill">Current Stage 🚀</span> — Monospace
                      Studio is the beginning of this stage
                    </div>
                  </li>
                </ol>

                <div className="roadmap-horizons">
                  <section className="roadmap-horizon horizon-now" data-testid="roadmap-now">
                    <div className="horizon-head">
                      <h3>Now</h3>
                      <span className="horizon-tag horizon-tag-now">Live</span>
                    </div>
                    <ul>
                      <li>
                        Rendering the initial typed diagram in the browser through monospace-wasm.
                      </li>
                      <li>Generating a diagram from a written prompt through the Worker.</li>
                    </ul>
                  </section>

                  <section
                    className={`roadmap-horizon horizon-next ${highlightedHorizon === "next" ? "is-highlighted" : ""}`}
                    data-testid="roadmap-next"
                  >
                    <div className="horizon-head">
                      <h3>Next</h3>
                      <span className="horizon-tag horizon-tag-next">Up next</span>
                    </div>
                    <p className="horizon-note">Planned next, not yet available:</p>
                    <ul>
                      <li>Opening and saving JSON and plain-text files.</li>
                      <li>Interactive editing: select and move shapes, with undo and redo.</li>
                    </ul>
                  </section>

                  <section
                    className={`roadmap-horizon horizon-later ${highlightedHorizon === "later" ? "is-highlighted" : ""}`}
                    data-testid="roadmap-later"
                  >
                    <div className="horizon-head">
                      <h3>Later</h3>
                      <span className="horizon-tag horizon-tag-later">Future</span>
                    </div>
                    <p className="horizon-note">Longer-term goals:</p>
                    <ul>
                      <li>Richer shape editing controls.</li>
                      <li>Keyboard parity with the terminal editor.</li>
                    </ul>
                  </section>
                </div>

                <p className="roadmap-repo-link">
                  Follow the project in the{" "}
                  <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
                    monospace repository on GitHub
                  </a>
                  .
                </p>
              </div>
            </aside>
          </>
        ) : null}
      </div>

      <footer className="status-bar">
        <div className="status-bar-left">
          {outcome.picture !== null && renderedWindow !== null ? (
            <span className="status-item" data-testid="owners-summary">
              Owners tracked: {outcome.owners.length} rows x {outcome.owners[0]?.length ?? 0}{" "}
              columns at origin ({renderedWindow.x}, {renderedWindow.y}).
            </span>
          ) : (
            <span className="status-item">No rendered diagram</span>
          )}
          <span className="status-sep" aria-hidden="true">
            |
          </span>
          <span className="status-item status-mono">
            {rowCount} × {colCount} @ ({originX}, {originY})
          </span>
        </div>

        <div className="status-bar-right">
          <span className="status-item status-engine">
            Engine: monospace-wasm ({outcome.error !== null ? "error" : "active"})
          </span>
          <span className="status-sep" aria-hidden="true">
            |
          </span>
          <a
            className="text-link text-link-mono status-bar-link"
            href={STUDIO_REPO_URL}
            target="_blank"
            rel="noreferrer"
          >
            andresmoschini/monospace-studio
          </a>
        </div>
      </footer>
    </div>
  );
}
