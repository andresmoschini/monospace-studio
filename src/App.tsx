import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactElement } from "react";
import type {
  DescriptionShape,
  DiagramSession,
  Footprint,
  OpenSession,
  RenderedPicture,
  ShapeInput,
  WindowRect,
} from "./session/diagram-session.ts";
import { EMPTY_DESCRIPTION, freeDiagramSession } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { useDiagramSession } from "./session/use-diagram-session.ts";
import {
  readDiagramDraft,
  removeDiagramDraft,
  writeDiagramDraft,
} from "./session/diagram-storage.ts";
import type {
  GenerationMode,
  GenerationProfile,
  OccupiedRect,
} from "../shared/generate-contract.ts";
import { useGeneration } from "./generation/use-generation.ts";
import { isEditableTarget, isInteractiveControlTarget, isTargetInside } from "./shortcuts.ts";
import {
  buildAnchoredBox,
  buildAttachedConnector,
  buildCenteredBox,
  buildCenteredLine,
  buildDuplicateShape,
  canDuplicateShape,
} from "./editing/create-shape.ts";
import { runConnectorAnchorChange, runConnectorCommand } from "./editing/connector-commands.ts";
import { buildResizeCommand, resizeDeltaForKey } from "./editing/resize-shape.ts";
import type { ResizeDelta } from "./editing/resize-shape.ts";
import { buildZOrderCommand, zOrderActionForKey } from "./editing/z-order.ts";
import type { ZOrderAction } from "./editing/z-order.ts";
import type { ConnectorCommandRuntime } from "./editing/connector-commands.ts";
import {
  buildDetachEndpointCommand,
  buildHangCommand,
  buildInvertTerminalsCommand,
  buildMoveEndpointCommand,
  buildResetEndpointCommand,
  buildSetEndpointLeavingCommand,
  buildSetEndpointTerminalCommand,
  defaultAttachAnchor,
  isAttachableTargetShape,
  type ConnectorAnchor,
  type ConnectorDelta,
  type ConnectorDirection,
  type ConnectorEnd,
  type ConnectorTerminal,
} from "./workspace/connector-endpoint-options.ts";
import type { ActiveEndpointPick, EndpointPickMode } from "./workspace/ConnectorEndpointEditor.tsx";
import { importCandidate, replaceWithCandidate } from "./generation/apply.ts";
import { autoScrollOriginFor } from "./generation/auto-scroll.ts";
import {
  clampOrigin,
  contentMinFor,
  extentCellsFor,
  farFor,
  originForScroll,
  scrollForOrigin,
  scrollableSizePxFor,
  windowSizeFor,
} from "./canvas/geometry.ts";
import type {
  CellExtent,
  CellMetrics,
  CellOrigin,
  ScrollableSizePx,
  WindowSize,
} from "./canvas/geometry.ts";
import {
  buildColumnRuler,
  buildRowRulerForRange,
  rowRulerDigitsForRange,
  rulerYWidthForDigits,
} from "./canvas/rulers.ts";
import { measureViewport } from "./canvas/measure.ts";
import type { ViewportMeasurement } from "./canvas/measure.ts";
import { formatDiagramAsMarkdown, renderCompleteDiagramText } from "./canvas/complete-text.ts";
import { shapeIdAtCell } from "./canvas/selection.ts";
import { ZOOM_LEVELS } from "./config.ts";
import { isMobileViewport } from "./ui/media.ts";
import { StatusBar } from "./workspace/StatusBar.tsx";
import { TopBar } from "./workspace/TopBar.tsx";
import { copyText } from "./ui/clipboard.ts";
import { downloadTextFile } from "./ui/download.ts";
import { useTimedFeedback } from "./ui/use-timed-feedback.ts";
import { PromptBar } from "./workspace/PromptBar.tsx";
import {
  MAX_SHARE_URL_LENGTH,
  decodeDiagramHash,
  encodeDiagramHash,
  extractDiagramHashParam,
} from "./share/url-codec.ts";
import { CanvasViewport } from "./canvas/CanvasViewport.tsx";
import { RoadmapDrawer } from "./workspace/RoadmapDrawer.tsx";
import { Toolbar } from "./workspace/Toolbar.tsx";
import type { MoveBy } from "./workspace/Toolbar.tsx";

type RenderSource = "scroll" | "resize" | "session";

const EMPTY_SHAPES_BY_ID: ReadonlyMap<number, DescriptionShape> = new Map();

interface RenderOutcome {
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

interface LastRender {
  session: DiagramSession;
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

interface ReplacementOptions {
  clearHash: boolean;
  clearAlert: boolean;
  persist: boolean;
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
    contentMin: { x: 0, y: 0 },
    extentCells: { width: 0, height: 0 },
    scrollableSizePx: { width: 0, height: 0 },
    metrics: { charWidth: 0, lineHeight: 0 },
    rulerWidth: 0,
  };
}

function outcomeReducer(_current: RenderOutcome, next: RenderOutcome): RenderOutcome {
  return next;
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

const browserFetch = (input: string, init?: RequestInit): Promise<Response> => fetch(input, init);

function dialogFocusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

// Spec 0027: write exactly `session.serialize()` after a successful visible change. The storage
// helper swallows storage failures; a serialize throw also stays silent.
function persistSessionDraft(session: DiagramSession): void {
  let serialized: string;
  try {
    serialized = session.serialize();
  } catch {
    return;
  }
  writeDiagramDraft(serialized);
}

export interface AppProps {
  // Test seam, not product API: tests inject a fake session factory here
  // instead of mocking the monospace-wasm package module.
  openSession?: OpenSession;
}

interface EndpointPickState {
  connectorId: number;
  end: ConnectorEnd;
  mode: EndpointPickMode;
}

export default function App({ openSession = openWasmSession }: AppProps = {}): ReactElement {
  // The session lifecycle itself is owned by useDiagramSession below (see its module
  // comment); App only renders through the session it exposes.
  const [outcome, dispatchOutcome] = useReducer(outcomeReducer, undefined, emptyOutcome);
  const lastOutcomeRef = useRef<RenderOutcome>(emptyOutcome());
  const [selectedShapeId, setSelectedShapeId] = useState<number | null>(null);
  const [editingShapeId, setEditingShapeId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState<string>("");
  const [editingError, setEditingError] = useState<string | null>(null);
  const [shapesById, setShapesById] =
    useState<ReadonlyMap<number, DescriptionShape>>(EMPTY_SHAPES_BY_ID);
  const [addConnectorMode, setAddConnectorMode] = useState<boolean>(false);
  const [endpointPick, setEndpointPick] = useState<EndpointPickState | null>(null);
  const activeEndpointPick: ActiveEndpointPick | null =
    endpointPick !== null && endpointPick.connectorId === selectedShapeId
      ? { end: endpointPick.end, mode: endpointPick.mode }
      : null;
  const [newDiagramModalOpen, setNewDiagramModalOpen] = useState<boolean>(false);
  const [mutationsLocked, setMutationsLocked] = useState<boolean>(false);
  const mutationsLockedRef = useRef<boolean>(false);
  const [connectorSourceId, setConnectorSourceId] = useState<number | null>(null);
  const [generationMode, setGenerationMode] = useState<GenerationMode>("modify");
  const starterReplacePendingRef = useRef<boolean>(false);
  const [generationProfile, setGenerationProfile] = useState<GenerationProfile>("luna-medium");
  const [roadmapOpen, setRoadmapOpen] = useState<boolean>(() => !isMobileViewport());
  const [zoomIndex, setZoomIndex] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  // Spec 0027: with no shared link, resolve the saved draft before the initial session opens so
  // the first paint already shows the recovered diagram, never an empty frame.
  const [startupDraft] = useState<string | null>(() => {
    if (typeof window === "undefined") {
      return null;
    }
    try {
      if (extractDiagramHashParam(window.location.hash) !== null) {
        return null;
      }
    } catch {
      return null;
    }
    return readDiagramDraft();
  });
  const shareFeedback = useTimedFeedback<boolean>(false, false, 2000);
  const diagramFeedback = useTimedFeedback<boolean>(false, false, 2000);
  const highlightFeedback = useTimedFeedback<"next" | "later" | null>(null, null, 1800);

  const viewportRef = useRef<HTMLElement | null>(null);
  const textEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const newDiagramCancelRef = useRef<HTMLButtonElement | null>(null);
  const newDiagramDialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef<boolean>(false);
  const shouldRestoreNewDiagramFocusRef = useRef<boolean>(false);
  const keyDownHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  const probeRef = useRef<HTMLDivElement | null>(null);
  const rulerXRef = useRef<HTMLDivElement | null>(null);
  const rulerYRef = useRef<HTMLDivElement | null>(null);
  const originRef = useRef<CellOrigin>({ x: 0, y: 0 });
  const pendingAdoptionOriginRef = useRef<CellOrigin | null>(null);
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

  // Spec 0029: one central gate for every user-initiated mutation. The synchronous ref blocks
  // same-tick events before React re-renders; the state drives native disabled props.
  const runUserMutation = useCallback((action?: () => void): boolean => {
    if (mutationsLockedRef.current) {
      return false;
    }
    action?.();
    return true;
  }, []);

  const handleGenerationFlightChange = useCallback((locked: boolean): void => {
    mutationsLockedRef.current = locked;
    setMutationsLocked(locked);
    if (locked) {
      setAddConnectorMode(false);
      setConnectorSourceId(null);
      setEndpointPick(null);
    }
  }, []);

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
      session: DiagramSession,
      options: {
        source: RenderSource;
        resetOrigin: boolean;
        scrollObserved?: boolean;
        targetOrigin?: CellOrigin;
      },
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

      const contentMin = contentMinFor(footprint);
      // The row-ruler width only affects the available width; derive it from the signed row
      // range and the current cell metrics so the measurement never reads the previous painted
      // ruler width.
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
      const provisionalFar = farFor(footprint, provisionalWindowSize);
      const provisionalDigits = rowRulerDigitsForRange(contentMin.y, provisionalFar.height);
      const rulerWidth = showGridRef.current
        ? rulerYWidthForDigits(provisionalDigits, charWidth, rootFontSize)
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
          contentMin,
        });
      } else if (options.targetOrigin !== undefined) {
        origin = clampOrigin(options.targetOrigin, extentCells, windowSize, contentMin);
      } else if (source === "session" && resetOrigin) {
        origin = { x: 0, y: 0 };
      } else {
        origin = clampOrigin(originRef.current, extentCells, windowSize, contentMin);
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
          contentMin,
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
          contentMin,
          extentCells,
          scrollableSizePx,
          metrics,
          rulerWidth,
        };
        lastRenderRef.current = { session, window: windowRect, extentCells, footprint };
      }

      let scrollSync: ScrollSync | null = null;
      if (source === "session" && resetOrigin) {
        scrollSync = scrollForOrigin(origin, contentMin, metrics);
      } else if (source === "resize") {
        scrollSync = scrollForOrigin(origin, contentMin, metrics);
      } else if (source === "session") {
        const contentMinChanged =
          previous.contentMin.x !== contentMin.x || previous.contentMin.y !== contentMin.y;
        if (origin.x !== previousOrigin.x || origin.y !== previousOrigin.y || contentMinChanged) {
          scrollSync = scrollForOrigin(origin, contentMin, metrics);
        }
      }

      originRef.current = origin;
      if (source === "session") {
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

  const {
    getSession,
    replaceSession: replaceDiagramSession,
    isMounted,
  } = useDiagramSession({
    initial: startupDraft ?? EMPTY_DESCRIPTION,
    initialFallback: startupDraft !== null ? EMPTY_DESCRIPTION : undefined,
    openSession,
    renderSession: (session) => {
      const targetOrigin = pendingAdoptionOriginRef.current;
      pendingAdoptionOriginRef.current = null;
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
    onInitialRejected: () => {
      removeDiagramDraft();
    },
    onCleanup: () => {
      lastRenderRef.current = null;
      pendingScrollSyncRef.current = null;
      programmaticScrollRef.current = null;
      pendingAdoptionOriginRef.current = null;
    },
  });

  const resetTextEditor = useCallback((): void => {
    shouldRestoreFocusRef.current = false;
    previousFocusRef.current = null;
    setEditingShapeId(null);
    setEditingText("");
    setEditingError(null);
  }, []);

  function clearDiagramHash(): void {
    if (typeof window === "undefined" || !window.location.hash.startsWith("#d=")) {
      return;
    }
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }

  const clearStarterReplacePending = useCallback((): void => {
    if (starterReplacePendingRef.current) {
      starterReplacePendingRef.current = false;
      setGenerationMode("modify");
    }
  }, []);

  // Session replacement resets session-scoped UI state (spec 0003): a successful
  // adoption clears the selection and closes any open editor, beside the
  // generation funnel's badge clearing.
  const replaceSessionAndClearSelection = useCallback(
    (next: DiagramSession, options: ReplacementOptions): boolean => {
      const previousError = lastOutcomeRef.current.error;
      const adopted = replaceDiagramSession(next);
      if (adopted) {
        setSelectedShapeId(null);
        resetTextEditor();
        setAddConnectorMode(false);
        setConnectorSourceId(null);
        setEndpointPick(null);
        clearStarterReplacePending();
        if (options.clearHash) {
          clearDiagramHash();
        }
        if (options.persist) {
          persistSessionDraft(next);
        }
        if (!options.clearAlert && previousError !== null) {
          applyOutcome({ ...lastOutcomeRef.current, error: previousError });
        }
      }
      return adopted;
    },
    [applyOutcome, clearStarterReplacePending, replaceDiagramSession, resetTextEditor],
  );

  // 0031: derive the visible window size for a footprint the same way renderCurrentWindow does,
  // including the ruler width implied by that footprint's signed row range.
  const windowSizeForFootprint = useCallback(
    (footprint: Footprint): WindowSize => {
      const measurement = measureCurrentViewport();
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
      const rulerWidth = showGridRef.current
        ? rulerYWidthForDigits(digits, measurement.charWidth, measurement.rootFontSize)
        : 0;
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
    },
    [measureCurrentViewport],
  );

  // 0031-A4: when there is no live session, compute the auto-scroll target from the
  // candidate's footprint and the current viewport/window before replacing the session, so the
  // first render already uses the target origin (no intermediate origin-zero render).
  const autoScrollTargetForAdoption = useCallback(
    (session: DiagramSession): CellOrigin | null => {
      let footprint: Footprint | null;
      try {
        footprint = session.footprint();
      } catch {
        return null;
      }
      if (footprint === null) {
        return null;
      }
      const currentWindow = lastOutcomeRef.current.window;
      const origin: CellOrigin =
        currentWindow !== null ? { x: currentWindow.x, y: currentWindow.y } : originRef.current;
      return autoScrollOriginFor({
        footprint,
        window: windowSizeForFootprint(footprint),
        origin,
      });
    },
    [windowSizeForFootprint],
  );

  // Spec 0013: a validated candidate mutates the live session as undoable steps
  // (clear then import), keeping the render window origin and scroll position;
  // spec 0031 auto-scrolls to the minimal target when triggered.
  // With no active session it is adopted through the replacement path instead.
  const applyCandidate = useCallback(
    (candidate: DiagramSession, options: { mode: GenerationMode }): boolean => {
      const session = getSession();
      if (session === null) {
        const shouldResetStarterMode = starterReplacePendingRef.current;
        pendingAdoptionOriginRef.current = autoScrollTargetForAdoption(candidate);
        try {
          const adopted = replaceSessionAndClearSelection(candidate, {
            clearHash: true,
            clearAlert: true,
            persist: true,
          });
          if (adopted && shouldResetStarterMode) {
            setGenerationMode("modify");
          }
          return adopted;
        } finally {
          pendingAdoptionOriginRef.current = null;
        }
      }
      // 0031: capture the accepted candidate's footprint before import consumes it. The
      // candidate block drives the trigger and the minimal target; the resulting session
      // footprint only clamps the target to the content bounds.
      let candidateFootprint: Footprint | null;
      try {
        candidateFootprint = candidate.footprint();
      } catch {
        candidateFootprint = null;
      }
      try {
        if (options.mode === "add") {
          importCandidate(session, candidate);
        } else {
          replaceWithCandidate(session, candidate);
        }
      } catch (error) {
        // In replace mode the rollback already undid the clear; in keep mode
        // no clear ran. Render whatever the session holds now and show the
        // error as an alert.
        renderCurrentWindow(session, { source: "session", resetOrigin: false });
        applyOutcome({ ...lastOutcomeRef.current, error: String(error) });
        return false;
      }
      let targetOrigin: CellOrigin | undefined;
      try {
        const resultFootprint = session.footprint();
        const currentWindow = lastOutcomeRef.current.window;
        if (candidateFootprint !== null && resultFootprint !== null && currentWindow !== null) {
          targetOrigin = autoScrollOriginFor({
            footprint: candidateFootprint,
            clampFootprint: resultFootprint,
            window: windowSizeForFootprint(resultFootprint),
            origin: { x: currentWindow.x, y: currentWindow.y },
          });
        }
      } catch {
        targetOrigin = undefined;
      }
      if (
        !renderCurrentWindow(session, {
          source: "session",
          resetOrigin: false,
          ...(targetOrigin !== undefined ? { targetOrigin } : {}),
        })
      ) {
        return false;
      }
      persistSessionDraft(session);
      clearDiagramHash();
      setSelectedShapeId(null);
      resetTextEditor();
      setAddConnectorMode(false);
      setConnectorSourceId(null);
      setEndpointPick(null);
      if (starterReplacePendingRef.current) {
        starterReplacePendingRef.current = false;
        setGenerationMode("modify");
      }
      return true;
    },
    [
      applyOutcome,
      autoScrollTargetForAdoption,
      getSession,
      renderCurrentWindow,
      replaceSessionAndClearSelection,
      resetTextEditor,
      windowSizeForFootprint,
    ],
  );

  const generation = useGeneration({
    applyCandidate,
    isMounted,
    openSession,
    fetchFn: browserFetch,
    onFlightChange: handleGenerationFlightChange,
  });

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
        const session = getSession();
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
    [getSession, renderCurrentWindow],
  );

  useEffect(() => {
    if (newDiagramModalOpen) {
      newDiagramCancelRef.current?.focus();
      return;
    }
    // The shell is inert while the modal is open; restore focus only after the commit that
    // removes inert, or the browser ignores the focus call.
    if (shouldRestoreNewDiagramFocusRef.current) {
      shouldRestoreNewDiagramFocusRef.current = false;
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previousFocus !== null && previousFocus.isConnected) {
        previousFocus.focus();
      }
    }
  }, [newDiagramModalOpen]);

  useEffect(() => {
    if (editingShapeId !== null) {
      textEditorRef.current?.focus();
      return;
    }
    if (shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false;
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previousFocus !== null && previousFocus.isConnected) {
        previousFocus.focus();
      }
    }
  }, [editingShapeId]);

  useLayoutEffect(() => {
    keyDownHandlerRef.current = handleGlobalKeyDown;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      keyDownHandlerRef.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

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
    const session = getSession();
    if (session === null) {
      return;
    }
    const measurement = measureCurrentViewport();
    const last = lastMeasurementRef.current;
    if (last !== null && sameMeasurement(last, measurement)) {
      return;
    }
    renderCurrentWindow(session, { source: "resize", resetOrigin: false });
  }, [getSession, hasPicture, measureCurrentViewport, renderCurrentWindow]);

  // Spec 0027: a valid saved draft opens through the same session factory and replacement path
  // with empty history, no selection and origin (0,0). An unopenable draft is removed silently.
  function restoreSavedDraft(clearAlert: boolean): boolean {
    const draft = readDiagramDraft();
    if (draft === null) {
      return false;
    }
    let session: DiagramSession;
    try {
      session = openSession(draft);
    } catch {
      removeDiagramDraft();
      return false;
    }
    const previousError = lastOutcomeRef.current.error;
    const adopted = replaceSessionAndClearSelection(session, {
      clearHash: true,
      clearAlert,
      persist: false,
    });
    if (adopted) {
      generation.clearGenerationState();
      return true;
    }
    removeDiagramDraft();
    if (lastOutcomeRef.current.error !== previousError) {
      applyOutcome({ ...lastOutcomeRef.current, error: clearAlert ? null : previousError });
    }
    return false;
  }

  useEffect(() => {
    let cancelled = false;
    const hash = window.location.hash;
    let payload: string | null;
    try {
      payload = extractDiagramHashParam(hash);
    } catch (error) {
      applyOutcome({
        ...lastOutcomeRef.current,
        error: `Invalid shared diagram link: ${String(error)}`,
      });
      void (async () => {
        await Promise.resolve();
        if (!cancelled) {
          restoreSavedDraft(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    if (payload === null) {
      // Spec 0027: the saved draft already resolved as the initial session above.
      return;
    }
    void (async () => {
      let json: string;
      try {
        json = await decodeDiagramHash(hash);
      } catch (error) {
        if (!cancelled && window.location.hash === hash) {
          applyOutcome({
            ...lastOutcomeRef.current,
            error: `Invalid shared diagram link: ${String(error)}`,
          });
          restoreSavedDraft(false);
        }
        return;
      }
      if (cancelled || window.location.hash !== hash) {
        return;
      }
      let session: DiagramSession;
      try {
        session = openSession(json);
      } catch (error) {
        if (!cancelled && window.location.hash === hash) {
          applyOutcome({
            ...lastOutcomeRef.current,
            error: `Invalid shared diagram link: ${String(error)}`,
          });
          restoreSavedDraft(false);
        }
        return;
      }
      if (cancelled || window.location.hash !== hash) {
        freeDiagramSession(session);
        return;
      }
      if (
        replaceSessionAndClearSelection(session, {
          clearHash: false,
          clearAlert: true,
          persist: false,
        })
      ) {
        generation.clearGenerationState();
      } else {
        restoreSavedDraft(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function closeNewDiagramModal(restoreFocus: boolean): void {
    shouldRestoreNewDiagramFocusRef.current = restoreFocus;
    if (!restoreFocus) {
      previousFocusRef.current = null;
    }
    setNewDiagramModalOpen(false);
  }

  // Spec 0026: New diagram opens a fresh empty session through the factory and adopts it
  // through the single replacement path. A failed open or refused render keeps the previous
  // session, picture, selection and telemetry, and shows the error in role="alert".
  function startNewDiagram(): void {
    let adopted = false;
    try {
      const next = openSession({ next_id: 1, shapes: [] });
      adopted = replaceSessionAndClearSelection(next, {
        clearHash: true,
        clearAlert: true,
        persist: true,
      });
    } catch (error) {
      applyOutcome({ ...lastOutcomeRef.current, error: String(error) });
    }
    if (adopted) {
      generation.clearGenerationState();
    }
    if (newDiagramModalOpen) {
      closeNewDiagramModal(false);
    }
  }

  function handleNewDiagramClick(): void {
    if (!runUserMutation()) {
      return;
    }
    if (shapesById.size > 0) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setNewDiagramModalOpen(true);
      return;
    }
    startNewDiagram();
  }

  function handleCancelNewDiagram(): void {
    closeNewDiagramModal(true);
  }

  function handleConfirmNewDiagram(): void {
    if (!runUserMutation()) {
      return;
    }
    startNewDiagram();
  }

  function handleCycleZoom(): void {
    setZoomIndex((current) => (current + 1) % ZOOM_LEVELS.length);
  }

  function handleGenerationModeChange(mode: GenerationMode): void {
    starterReplacePendingRef.current = false;
    setGenerationMode(mode);
  }

  function handleStarterReplace(): void {
    starterReplacePendingRef.current = true;
    setGenerationMode("replace");
  }

  function handleGhostToolClick(horizon: "next" | "later"): void {
    setRoadmapOpen(true);
    highlightFeedback.activate(horizon);
  }

  async function handleShare(): Promise<void> {
    const session = getSession();
    if (session === null) {
      return;
    }
    let serialized: string;
    try {
      serialized = session.serialize();
    } catch (error) {
      shareFeedback.reset();
      showSessionActionError(error);
      return;
    }
    let hash: string;
    try {
      hash = await encodeDiagramHash(serialized);
    } catch (error) {
      if (!isMounted()) {
        return;
      }
      shareFeedback.reset();
      showSessionActionError(error);
      return;
    }
    if (!isMounted()) {
      return;
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    if (shareUrl.length > MAX_SHARE_URL_LENGTH) {
      shareFeedback.reset();
      applyOutcome({
        ...lastOutcomeRef.current,
        error: "This diagram is too large for a shareable link. Use Save diagram as JSON instead.",
      });
      return;
    }
    copyText(
      shareUrl,
      () => {
        if (!isMounted()) {
          return;
        }
        if (lastOutcomeRef.current.error !== null) {
          applyOutcome({ ...lastOutcomeRef.current, error: null });
        }
        shareFeedback.activate(true);
      },
      (error) => {
        if (!isMounted()) {
          return;
        }
        shareFeedback.reset();
        applyOutcome({
          ...lastOutcomeRef.current,
          error: `Could not share diagram: ${String(error)}`,
        });
      },
    );
  }

  function handleCopyDiagram(): void {
    const session = getSession();
    if (session === null) return;
    let text: string;
    try {
      text = renderCompleteDiagramText(session);
    } catch (error) {
      diagramFeedback.reset();
      applyOutcome({ ...lastOutcomeRef.current, error: String(error) });
      return;
    }

    copyText(
      formatDiagramAsMarkdown(text),
      () => {
        if (!isMounted()) return;
        if (lastOutcomeRef.current.error !== null) {
          applyOutcome({ ...lastOutcomeRef.current, error: null });
        }
        diagramFeedback.activate(true);
      },
      (error) => {
        if (!isMounted()) return;
        diagramFeedback.reset();
        applyOutcome({
          ...lastOutcomeRef.current,
          error: `Could not copy diagram: ${String(error)}`,
        });
      },
    );
  }

  // Spec 0007 open: the file is read in the browser and opened through the same
  // session factory as every other open, then adopted through the single
  // replacement path (which frees the previous session, renders the new one and
  // clears the selection); a refusal at any step alerts and leaves the previous
  // session and picture untouched.
  async function handleOpenFile(file: File): Promise<void> {
    if (!runUserMutation()) {
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (!runUserMutation()) {
      return;
    }
    let session: DiagramSession;
    try {
      session = openSession(text);
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (!runUserMutation()) {
      freeDiagramSession(session);
      return;
    }
    if (
      replaceSessionAndClearSelection(session, {
        clearHash: true,
        clearAlert: true,
        persist: true,
      })
    ) {
      generation.clearGenerationState();
    }
  }

  // Spec 0007 save: JSON is the session's saved description; text is the
  // complete diagram over its footprint, never clipped to the visible window.
  function handleSaveJson(): void {
    const session = getSession();
    if (session === null) {
      return;
    }
    try {
      downloadTextFile("diagram.json", session.serialize(), "application/json");
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (lastOutcomeRef.current.error !== null) {
      applyOutcome({ ...lastOutcomeRef.current, error: null });
    }
  }

  function handleSaveText(): void {
    const session = getSession();
    if (session === null) {
      return;
    }
    try {
      downloadTextFile("diagram.txt", renderCompleteDiagramText(session), "text/plain");
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (lastOutcomeRef.current.error !== null) {
      applyOutcome({ ...lastOutcomeRef.current, error: null });
    }
  }

  // Spec 0008 selection: the press arrives in absolute window coordinates and
  // the lookup reads the owners of the current rendered window.
  function handleCellPress(cell: { row: number; column: number }): void {
    if (addConnectorMode) {
      handleConnectorPick(cell);
      return;
    }
    if (activeEndpointPick !== null) {
      handleEndpointPick(cell);
      return;
    }
    const current = lastOutcomeRef.current;
    setSelectedShapeId(shapeIdAtCell(current.owners, current.window, cell));
  }

  function showSessionActionError(error: unknown): void {
    applyOutcome({ ...lastOutcomeRef.current, error: String(error) });
  }

  // Shared tail of every recorded session mutation: re-render the session into
  // the current window (origin and scroll preserved), clear the generation
  // badge, and settle the selection. `"whole"` names no single shape, so the
  // selection clears; `"follow"` looks up a returned shape id, while `"keep"`
  // leaves the current selection alone.
  function settleRecordedStep(
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ): boolean {
    if (!renderCurrentWindow(session, { source: "session", resetOrigin: false })) {
      return false;
    }
    persistSessionDraft(session);
    clearDiagramHash();
    generation.clearTelemetryBadge();
    if (addConnectorMode) {
      try {
        const boxes = session.describe().shapes.filter((shape) => shape.kind === "box");
        if (boxes.length < 2) {
          cancelConnectorPickMode();
        } else if (
          connectorSourceId !== null &&
          !boxes.some((box) => box.id === connectorSourceId)
        ) {
          setConnectorSourceId(null);
        }
      } catch {
        cancelConnectorPickMode();
      }
    }
    if (endpointPick !== null) {
      if (touched === "whole" || (selection === "follow" && touched !== endpointPick.connectorId)) {
        cancelEndpointPickMode();
      } else {
        try {
          const shapes = session.describe().shapes;
          const connector = shapes.find((candidate) => candidate.id === endpointPick.connectorId);
          const targetIds = shapes.filter(isAttachableTargetShape).map((candidate) => candidate.id);
          if (connector === undefined || connector.kind !== "connector") {
            cancelEndpointPickMode();
          } else {
            const endpoint = connector[endpointPick.end];
            if (endpointPick.mode === "attach") {
              if (endpoint.at.kind !== "point" || targetIds.length === 0) {
                cancelEndpointPickMode();
              }
            } else {
              const currentTarget = endpoint.at.kind === "reference" ? endpoint.at.shape : null;
              if (currentTarget === null || !targetIds.some((id) => id !== currentTarget)) {
                cancelEndpointPickMode();
              }
            }
          }
        } catch {
          cancelEndpointPickMode();
        }
      }
    }
    if (touched === "whole") {
      setSelectedShapeId(null);
      return true;
    }
    if (selection === "keep") {
      return true;
    }
    try {
      const present = session.describe().shapes.some((shape) => shape.id === touched);
      setSelectedShapeId(present ? touched : null);
    } catch (error) {
      // The mutation already changed the picture; without a readable
      // description the returned id cannot be confirmed present, so the
      // selection clears instead of pointing at a possibly stale shape.
      setSelectedShapeId(null);
      showSessionActionError(error);
    }
    return true;
  }

  // A recorded move re-renders the same session into the current window (its
  // origin and scroll preserved) and clears the generation badge. A `null`
  // return changed nothing: no re-render, no alert, nothing cleared.
  function handleMoveShape(by: MoveBy): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "move", id: selectedShapeId, by });
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      return;
    }
    settleRecordedStep(session, touched, "keep");
  }

  // A recorded resize re-renders the same session into the current window
  // (origin and scroll preserved) and clears the generation badge. A `null`
  // return (e.g. at minimum box or line size) changed nothing: no re-render,
  // no alert, nothing cleared.
  function handleResizeShape(by: ResizeDelta): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform(buildResizeCommand(selectedShapeId, by));
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      return;
    }
    settleRecordedStep(session, touched, "keep");
  }

  // A recorded Z-order step re-renders the current window (origin and scroll
  // preserved), clears the telemetry badge, and keeps the shape selected.
  // Boundary `null` responses (already at front or back) are silent no-ops.
  function handleZOrder(action: ZOrderAction): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform(buildZOrderCommand(selectedShapeId, action));
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      return;
    }
    settleRecordedStep(session, touched, "keep");
  }

  function handleStrokeChange(stroke: string): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "setStroke", id: selectedShapeId, stroke });
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      // Silent no-op: force a render so the controlled select snaps back to the session value.
      applyOutcome({ ...lastOutcomeRef.current });
      return;
    }
    settleRecordedStep(session, touched, "keep");
  }

  function resyncConnectorSession(session: DiagramSession): void {
    renderCurrentWindow(session, { source: "session", resetOrigin: false });
  }

  function connectorCommandRuntime(): ConnectorCommandRuntime {
    return {
      runUserMutation,
      getSession,
      settleRecordedStep,
      showError: showSessionActionError,
      snapBack: () => applyOutcome({ ...lastOutcomeRef.current }),
      resyncSession: resyncConnectorSession,
    };
  }

  function handleConnectorAnchorChange(
    end: ConnectorEnd,
    anchor: ConnectorAnchor,
    target: number,
  ): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorAnchorChange(connectorCommandRuntime(), selectedShapeId, end, target, anchor);
  }

  function handleConnectorMakeFreePoint(end: ConnectorEnd): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(
      connectorCommandRuntime(),
      buildDetachEndpointCommand(selectedShapeId, end),
    );
  }

  function handleConnectorExitChange(end: ConnectorEnd, leaving: ConnectorDirection): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(
      connectorCommandRuntime(),
      buildSetEndpointLeavingCommand(selectedShapeId, end, leaving),
    );
  }

  function handleConnectorMoveEndpoint(end: ConnectorEnd, by: ConnectorDelta, out: number): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(
      connectorCommandRuntime(),
      buildMoveEndpointCommand(selectedShapeId, end, by, out),
    );
  }

  function handleConnectorResetEndpoint(end: ConnectorEnd): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(connectorCommandRuntime(), buildResetEndpointCommand(selectedShapeId, end));
  }

  function handleConnectorTerminalChange(end: ConnectorEnd, terminal: ConnectorTerminal): boolean {
    if (selectedShapeId === null) {
      return false;
    }
    return runConnectorCommand(
      connectorCommandRuntime(),
      buildSetEndpointTerminalCommand(selectedShapeId, end, terminal),
    );
  }

  function handleConnectorSwapEnds(): void {
    if (selectedShapeId === null) {
      return;
    }
    runConnectorCommand(connectorCommandRuntime(), buildInvertTerminalsCommand(selectedShapeId));
  }

  function handleToggleEndpointPick(end: ConnectorEnd, mode: EndpointPickMode): void {
    if (!runUserMutation()) {
      return;
    }
    if (selectedShapeId === null) {
      return;
    }
    if (
      activeEndpointPick !== null &&
      activeEndpointPick.end === end &&
      activeEndpointPick.mode === mode
    ) {
      setEndpointPick(null);
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    let shapes: DescriptionShape[];
    try {
      shapes = session.describe().shapes;
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    const shape = shapes.find((candidate) => candidate.id === selectedShapeId) ?? null;
    if (shape === null || shape.kind !== "connector") {
      return;
    }
    const endpoint = shape[end];
    const targetIds = shapes.filter(isAttachableTargetShape).map((candidate) => candidate.id);
    if (mode === "attach") {
      if (endpoint.at.kind !== "point" || targetIds.length === 0) {
        return;
      }
    } else {
      if (endpoint.at.kind !== "reference") {
        return;
      }
      const currentTarget = endpoint.at.shape;
      if (!targetIds.some((id) => id !== currentTarget)) {
        return;
      }
    }
    cancelConnectorPickMode();
    setEndpointPick({ connectorId: selectedShapeId, end, mode });
  }

  function handleEndpointPick(cell: { row: number; column: number }): void {
    if (!runUserMutation()) {
      return;
    }
    if (activeEndpointPick === null || endpointPick === null) {
      return;
    }
    const pick = endpointPick;
    const session = getSession();
    if (session === null) {
      return;
    }
    const current = lastOutcomeRef.current;
    const targetId = shapeIdAtCell(current.owners, current.window, cell);
    if (targetId === null) {
      return;
    }
    const target = findShape(session, targetId);
    if (target === null || !isAttachableTargetShape(target)) {
      return;
    }
    const connector = findShape(session, pick.connectorId);
    if (connector === null || connector.kind !== "connector") {
      cancelEndpointPickMode();
      return;
    }
    const endpoint = connector[pick.end];
    if (pick.mode === "attach") {
      if (endpoint.at.kind !== "point") {
        cancelEndpointPickMode();
        return;
      }
      if (
        runConnectorCommand(
          connectorCommandRuntime(),
          buildHangCommand(pick.connectorId, pick.end, target.id, defaultAttachAnchor(endpoint)),
        )
      ) {
        cancelEndpointPickMode();
      }
      return;
    }
    if (endpoint.at.kind !== "reference") {
      cancelEndpointPickMode();
      return;
    }
    if (target.id === endpoint.at.shape) {
      return;
    }
    if (
      runConnectorAnchorChange(
        connectorCommandRuntime(),
        pick.connectorId,
        pick.end,
        target.id,
        endpoint.at.anchor,
      )
    ) {
      cancelEndpointPickMode();
    }
  }

  function handleDeleteShape(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "remove", id: selectedShapeId });
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      return;
    }
    resetTextEditor();
    settleRecordedStep(session, touched, "follow");
  }

  function findShape(session: DiagramSession, id: number): DescriptionShape | null {
    try {
      return session.describe().shapes.find((shape) => shape.id === id) ?? null;
    } catch (error) {
      showSessionActionError(error);
      return null;
    }
  }

  function openTextEditorForBox(shape: DescriptionShape): void {
    if (shape.kind !== "box") {
      return;
    }
    if (editingShapeId === null) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    shouldRestoreFocusRef.current = false;
    setEditingShapeId(shape.id);
    setEditingText(shape.text ?? "");
    setEditingError(null);
  }

  function closeTextEditor(): void {
    shouldRestoreFocusRef.current = true;
    setEditingShapeId(null);
    setEditingText("");
    setEditingError(null);
  }

  function handleEditText(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const shape = findShape(session, selectedShapeId);
    if (shape !== null) {
      openTextEditorForBox(shape);
    }
  }

  function handleCellDoubleClick(cell: { row: number; column: number }): void {
    if (!runUserMutation()) {
      return;
    }
    if (addConnectorMode || activeEndpointPick !== null) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const current = lastOutcomeRef.current;
    const shapeId = shapeIdAtCell(current.owners, current.window, cell);
    if (shapeId === null) {
      return;
    }
    const shape = findShape(session, shapeId);
    if (shape === null || shape.kind !== "box") {
      return;
    }
    setSelectedShapeId(shapeId);
    openTextEditorForBox(shape);
  }

  function handleCancelTextEdit(): void {
    closeTextEditor();
  }

  function handleSaveTextEdit(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || editingShapeId === null) {
      return;
    }
    const text = editingText === "" ? null : editingText;
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "setText", id: editingShapeId, text });
    } catch (error) {
      setEditingError(String(error));
      return;
    }
    closeTextEditor();
    if (touched === null) {
      return;
    }
    settleRecordedStep(session, touched, "keep");
  }

  function handleTextEditorKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (
      event.key === "Enter" &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault();
      event.stopPropagation();
      handleSaveTextEdit();
    }
  }

  function performAddShape(session: DiagramSession, shape: ShapeInput): boolean {
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "add", shape });
    } catch (error) {
      showSessionActionError(error);
      return false;
    }
    if (touched === null) {
      return false;
    }
    settleRecordedStep(session, touched, "follow");
    return true;
  }

  function cancelConnectorPickMode(): void {
    setAddConnectorMode(false);
    setConnectorSourceId(null);
  }

  function cancelEndpointPickMode(): void {
    setEndpointPick(null);
  }

  function handleAddBox(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const window = lastOutcomeRef.current.window ?? { x: 0, y: 0, width: 0, height: 0 };
    const selected = selectedShapeId === null ? null : findShape(session, selectedShapeId);
    const shape = selected?.kind === "box" ? buildAnchoredBox(selected) : buildCenteredBox(window);
    performAddShape(session, shape);
  }

  function handleAddLine(): void {
    if (!runUserMutation()) {
      return;
    }
    cancelConnectorPickMode();
    cancelEndpointPickMode();
    const session = getSession();
    if (session === null) {
      return;
    }
    const window = lastOutcomeRef.current.window ?? { x: 0, y: 0, width: 0, height: 0 };
    performAddShape(session, buildCenteredLine(window));
  }

  function handleRotateLine(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const shape = findShape(session, selectedShapeId);
    if (shape === null || shape.kind !== "line") {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "rotateLine", id: selectedShapeId });
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      return;
    }
    settleRecordedStep(session, touched, "keep");
  }

  function handleToggleAddConnector(): void {
    if (!runUserMutation()) {
      return;
    }
    if (addConnectorMode) {
      cancelConnectorPickMode();
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    let boxes: number;
    try {
      boxes = session.describe().shapes.filter((shape) => shape.kind === "box").length;
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (boxes < 2) {
      return;
    }
    cancelEndpointPickMode();
    setAddConnectorMode(true);
    setConnectorSourceId(null);
  }

  function handleConnectorPick(cell: { row: number; column: number }): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const current = lastOutcomeRef.current;
    const shapeId = shapeIdAtCell(current.owners, current.window, cell);
    if (shapeId === null) {
      return;
    }
    const shape = findShape(session, shapeId);
    if (shape === null || shape.kind !== "box") {
      return;
    }
    if (connectorSourceId === null) {
      setConnectorSourceId(shapeId);
      return;
    }
    if (shapeId === connectorSourceId) {
      return;
    }
    const source = findShape(session, connectorSourceId);
    if (source === null || source.kind !== "box") {
      setConnectorSourceId(null);
      return;
    }
    if (performAddShape(session, buildAttachedConnector(source, shape))) {
      cancelConnectorPickMode();
    }
  }

  function handleDuplicate(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const shape = findShape(session, selectedShapeId);
    if (shape === null || !canDuplicateShape(shape)) {
      return;
    }
    performAddShape(session, buildDuplicateShape(shape));
  }

  function handleGlobalKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
      return;
    }
    if (newDiagramModalOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        handleCancelNewDiagram();
        return;
      }
      const dialog = newDiagramDialogRef.current;
      if (event.key === "Tab") {
        event.preventDefault();
        if (dialog === null) {
          return;
        }
        const focusable = dialogFocusableElements(dialog);
        if (focusable.length === 0) {
          return;
        }
        const active = document.activeElement;
        const currentIndex = active instanceof HTMLElement ? focusable.indexOf(active) : -1;
        const nextIndex = event.shiftKey
          ? currentIndex <= 0
            ? focusable.length - 1
            : currentIndex - 1
          : currentIndex === -1 || currentIndex === focusable.length - 1
            ? 0
            : currentIndex + 1;
        focusable[nextIndex]?.focus();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        if (dialog === null || !(event.target instanceof Node) || !dialog.contains(event.target)) {
          event.preventDefault();
        }
      }
      return;
    }
    if (event.key === "Escape") {
      if (editingShapeId !== null) {
        event.preventDefault();
        handleCancelTextEdit();
        return;
      }
      if (addConnectorMode) {
        event.preventDefault();
        cancelConnectorPickMode();
        return;
      }
      if (activeEndpointPick !== null) {
        event.preventDefault();
        cancelEndpointPickMode();
        return;
      }
      if (roadmapOpen) {
        event.preventDefault();
        setRoadmapOpen(false);
        return;
      }
      if (selectedShapeId !== null) {
        event.preventDefault();
        setSelectedShapeId(null);
      }
      return;
    }
    if (isEditableTarget(event.target) || editingShapeId !== null) {
      return;
    }
    const canMutate = runUserMutation();
    const key = event.key;
    const plainModifier = event.ctrlKey || event.metaKey || event.altKey;
    const pickModeActive = addConnectorMode || activeEndpointPick !== null;
    const roadmapBlocksCanvas =
      (roadmapOpen && isMobileViewport()) || isTargetInside(event.target, "#roadmap-drawer");
    if (key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight") {
      if (
        !canMutate ||
        plainModifier ||
        selectedShapeId === null ||
        roadmapBlocksCanvas ||
        pickModeActive
      ) {
        return;
      }
      if (event.shiftKey) {
        const session = getSession();
        const shape = session === null ? null : findShape(session, selectedShapeId);
        const delta = shape === null ? null : resizeDeltaForKey(shape, key);
        if (delta === null) {
          return;
        }
        event.preventDefault();
        handleResizeShape(delta);
        return;
      }
      event.preventDefault();
      if (key === "ArrowUp") handleMoveShape({ dx: 0, dy: -1 });
      else if (key === "ArrowDown") handleMoveShape({ dx: 0, dy: 1 });
      else if (key === "ArrowLeft") handleMoveShape({ dx: -1, dy: 0 });
      else handleMoveShape({ dx: 1, dy: 0 });
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      if (
        !canMutate ||
        plainModifier ||
        selectedShapeId === null ||
        roadmapBlocksCanvas ||
        pickModeActive
      ) {
        return;
      }
      event.preventDefault();
      handleDeleteShape();
      return;
    }
    if (key === "Enter") {
      if (
        !canMutate ||
        plainModifier ||
        event.shiftKey ||
        editTextDisabled ||
        roadmapBlocksCanvas ||
        pickModeActive ||
        isInteractiveControlTarget(event.target)
      ) {
        return;
      }
      event.preventDefault();
      handleEditText();
      return;
    }
    if (key.toLowerCase() === "r") {
      if (
        event.repeat ||
        !canMutate ||
        plainModifier ||
        event.shiftKey ||
        rotateLineDisabled ||
        roadmapBlocksCanvas ||
        pickModeActive
      ) {
        return;
      }
      event.preventDefault();
      handleRotateLine();
      return;
    }
    const zOrderAction = zOrderActionForKey(key);
    if (zOrderAction !== null) {
      if (
        !canMutate ||
        plainModifier ||
        event.shiftKey ||
        selectedShapeId === null ||
        roadmapBlocksCanvas ||
        pickModeActive
      ) {
        return;
      }
      event.preventDefault();
      handleZOrder(zOrderAction);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const lower = key.toLowerCase();
      if (lower === "z" && !event.shiftKey) {
        if (canMutate && canUndo) {
          event.preventDefault();
          handleHistoryStep("undo");
        }
        return;
      }
      if (
        (lower === "z" && event.shiftKey) ||
        (event.ctrlKey && !event.metaKey && lower === "y" && !event.shiftKey)
      ) {
        if (canMutate && canRedo) {
          event.preventDefault();
          handleHistoryStep("redo");
        }
      }
    }
  }

  function handleHistoryStep(kind: "undo" | "redo"): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = kind === "undo" ? session.undo() : session.redo();
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      setSelectedShapeId(null);
      resetTextEditor();
      cancelEndpointPickMode();
      return;
    }
    resetTextEditor();
    settleRecordedStep(session, touched, "follow");
  }

  // Clear is one recorded whole-diagram step: a successful answer re-renders
  // the emptied session in the current window, clears the selection, badge and
  // alert; `null` (empty diagram) and a throw change nothing.
  function handleClear(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    let touched: number | "whole" | null;
    try {
      touched = session.perform({ kind: "clear" });
    } catch (error) {
      showSessionActionError(error);
      return;
    }
    if (touched === null) {
      return;
    }
    resetTextEditor();
    settleRecordedStep(session, touched, "follow");
    cancelConnectorPickMode();
    cancelEndpointPickMode();
    clearStarterReplacePending();
    // A successful clear clears the generation badge and alert even when the
    // post-clear re-render fails and surfaces its own error.
    generation.clearGenerationState();
  }

  const canvasStyle = {
    "--zoom": String(zoomScale),
  } as CSSProperties;
  const renderedWindow = outcome.window;
  const originX = renderedWindow?.x ?? 0;
  const originY = renderedWindow?.y ?? 0;
  const contentMinX = outcome.contentMin.x;
  const contentMinY = outcome.contentMin.y;
  const rowCount = outcome.owners.length || renderedWindow?.height || 0;
  const colCount = outcome.owners[0]?.length ?? renderedWindow?.width ?? 0;
  const charWidth = outcome.metrics.charWidth;
  const lineHeight = outcome.metrics.lineHeight;
  const columnRuler =
    renderedWindow === null ? null : buildColumnRuler(originX, renderedWindow.width);
  const rowRuler =
    renderedWindow === null
      ? ""
      : buildRowRulerForRange(
          originY,
          renderedWindow.height,
          contentMinY,
          contentMinY + outcome.extentCells.height,
        );

  // Undo/redo availability is read from the active session on every render, so
  // the buttons are disabled exactly when the session reports no history step.
  // Clear availability, `boxCount`, and selected-shape metadata are derived from
  // `shapesById` (cached on session-sourced renders) instead of calling
  // `describe()` in render.
  const activeSession = getSession();
  const hasShapes = activeSession !== null && shapesById.size > 0;
  const clearDisabled = !hasShapes;
  const copyDisabled = !hasShapes || outcome.picture === null;
  const deleteDisabled = activeSession === null || selectedShapeId === null;
  const selectedShape: DescriptionShape | null =
    activeSession !== null && selectedShapeId !== null
      ? (shapesById.get(selectedShapeId) ?? null)
      : null;
  let boxCount = 0;
  const attachableTargetIds: number[] = [];
  if (activeSession !== null) {
    for (const shape of shapesById.values()) {
      if (shape.kind === "box") {
        boxCount += 1;
      }
      if (isAttachableTargetShape(shape)) {
        attachableTargetIds.push(shape.id);
      }
    }
  }
  const editTextDisabled = selectedShape?.kind !== "box";
  const rotateLineDisabled = selectedShape?.kind !== "line";
  const addBoxDisabled = activeSession === null;
  const addLineDisabled = activeSession === null;
  const addConnectorDisabled = activeSession === null || boxCount < 2;
  const duplicateDisabled =
    activeSession === null || selectedShape === null || !canDuplicateShape(selectedShape);
  const effectiveGenerationMode: GenerationMode = hasShapes ? generationMode : "replace";
  let canUndo = false;
  let canRedo = false;
  if (activeSession !== null) {
    try {
      canUndo = activeSession.canUndo();
    } catch {
      canUndo = false;
    }
    try {
      canRedo = activeSession.canRedo();
    } catch {
      canRedo = false;
    }
  }

  const ownersSummary =
    outcome.picture !== null && renderedWindow !== null
      ? {
          rows: outcome.owners.length,
          columns: outcome.owners[0]?.length ?? 0,
          originX: renderedWindow.x,
          originY: renderedWindow.y,
        }
      : null;

  return (
    <>
      <div className="studio-shell" inert={newDiagramModalOpen ? true : undefined}>
        <TopBar
          hasError={outcome.error !== null}
          roadmapOpen={roadmapOpen}
          shareCopied={shareFeedback.value}
          shareDisabled={activeSession === null}
          onToggleRoadmap={() => setRoadmapOpen((open) => !open)}
          onShare={() => {
            void handleShare();
          }}
        />

        <div className="studio-body">
          <Toolbar
            diagramCopied={diagramFeedback.value}
            diagramDisabled={outcome.picture === null}
            copyDisabled={copyDisabled}
            onCopyDiagram={handleCopyDiagram}
            zoomPercent={zoomPercent}
            onCycleZoom={handleCycleZoom}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((visible) => !visible)}
            selectedShapeId={selectedShapeId}
            selectedShape={selectedShape}
            strokeDisabled={
              activeSession === null || selectedShape === null || generation.isGenerating
            }
            onStrokeChange={handleStrokeChange}
            attachableTargetIds={attachableTargetIds}
            endpointPick={activeEndpointPick}
            onToggleEndpointPick={handleToggleEndpointPick}
            onConnectorAnchorChange={handleConnectorAnchorChange}
            onConnectorMakeFreePoint={handleConnectorMakeFreePoint}
            onConnectorExitChange={handleConnectorExitChange}
            onConnectorMoveEndpoint={handleConnectorMoveEndpoint}
            onConnectorResetEndpoint={handleConnectorResetEndpoint}
            onConnectorTerminalChange={handleConnectorTerminalChange}
            onConnectorSwapEnds={handleConnectorSwapEnds}
            deleteDisabled={deleteDisabled}
            editTextDisabled={editTextDisabled}
            rotateLineDisabled={rotateLineDisabled}
            addBoxDisabled={addBoxDisabled}
            addLineDisabled={addLineDisabled}
            addConnectorDisabled={addConnectorDisabled}
            addConnectorActive={addConnectorMode}
            duplicateDisabled={duplicateDisabled}
            canUndo={canUndo}
            canRedo={canRedo}
            clearDisabled={clearDisabled}
            onMove={handleMoveShape}
            onResize={handleResizeShape}
            onDelete={handleDeleteShape}
            onEditText={handleEditText}
            onAddBox={handleAddBox}
            onAddLine={handleAddLine}
            onRotateLine={handleRotateLine}
            onAddConnector={handleToggleAddConnector}
            onDuplicate={handleDuplicate}
            onZOrder={handleZOrder}
            onUndo={() => handleHistoryStep("undo")}
            onRedo={() => handleHistoryStep("redo")}
            onClear={handleClear}
            mutationsLocked={mutationsLocked}
            onNewDiagram={handleNewDiagramClick}
            onOpenFile={(file) => {
              void handleOpenFile(file);
            }}
            onSaveJson={handleSaveJson}
            onSaveText={handleSaveText}
            onGhostToolClick={handleGhostToolClick}
          />

          <div className="canvas-column">
            <PromptBar
              prompt={generation.prompt}
              isGenerating={generation.isGenerating}
              generationError={generation.generationError}
              telemetry={generation.telemetry}
              mode={effectiveGenerationMode}
              profile={generationProfile}
              hasShapes={hasShapes}
              onPromptChange={generation.setPrompt}
              onModeChange={handleGenerationModeChange}
              onStarterReplace={handleStarterReplace}
              onProfileChange={setGenerationProfile}
              onSubmit={(event) => {
                cancelConnectorPickMode();
                cancelEndpointPickMode();
                const mode = effectiveGenerationMode;
                const profile = generationProfile;
                let occupied: OccupiedRect | null = null;
                let currentDiagram: string | null = null;
                const session = getSession();
                if (mode === "add" && session !== null) {
                  try {
                    occupied = session.footprint();
                  } catch {
                    occupied = null;
                  }
                }
                if (mode === "modify" && session !== null) {
                  try {
                    currentDiagram = session.serialize();
                  } catch (error) {
                    event.preventDefault();
                    showSessionActionError(error);
                    return;
                  }
                }
                void generation.submit(event, { mode, profile, occupied, currentDiagram });
              }}
            />

            {addConnectorMode ? (
              <p className="connector-status" role="status">
                {connectorSourceId === null
                  ? "Click source box (Esc to cancel)"
                  : "Click target box (Esc to cancel)"}
              </p>
            ) : activeEndpointPick !== null ? (
              <p className="connector-status" role="status">
                {activeEndpointPick.mode === "attach"
                  ? `Click a box or line to attach ${activeEndpointPick.end === "from" ? "From" : "To"} (Esc to cancel)`
                  : `Click a different box or line for ${activeEndpointPick.end === "from" ? "From" : "To"} target (Esc to cancel)`}
              </p>
            ) : null}

            <CanvasViewport
              viewportRef={viewportRef}
              probeRef={probeRef}
              rulerXRef={rulerXRef}
              rulerYRef={rulerYRef}
              showGrid={showGrid}
              canvasStyle={canvasStyle}
              error={outcome.error}
              pictureText={outcome.picture?.text ?? null}
              owners={outcome.owners}
              selectedShapeId={selectedShapeId}
              renderedWindow={renderedWindow}
              originX={originX}
              originY={originY}
              contentMinX={contentMinX}
              contentMinY={contentMinY}
              scrollableSizePx={outcome.scrollableSizePx}
              rulerWidth={outcome.rulerWidth}
              charWidth={charWidth}
              lineHeight={lineHeight}
              columnRuler={columnRuler}
              rowRuler={rowRuler}
              onCellPress={handleCellPress}
              onCellDoubleClick={handleCellDoubleClick}
            />
          </div>

          <RoadmapDrawer
            open={roadmapOpen}
            highlightedHorizon={highlightFeedback.value}
            onClose={() => setRoadmapOpen(false)}
          />
        </div>

        {editingShapeId !== null ? (
          <div className="text-editor-backdrop">
            <div
              className="text-editor-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="text-editor-title"
              onKeyDown={handleTextEditorKeyDown}
            >
              <h2 id="text-editor-title">Edit box text</h2>
              <textarea
                ref={textEditorRef}
                className="text-editor-input"
                aria-label="Box text"
                rows={5}
                value={editingText}
                onChange={(event) => setEditingText(event.target.value)}
              />
              {editingError !== null ? (
                <p className="text-editor-error" role="alert">
                  {editingError}
                </p>
              ) : null}
              <div className="text-editor-actions">
                <button type="button" disabled={mutationsLocked} onClick={handleSaveTextEdit}>
                  Save
                </button>
                <button type="button" onClick={handleCancelTextEdit}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <StatusBar
          ownersSummary={ownersSummary}
          rowCount={rowCount}
          colCount={colCount}
          originX={originX}
          originY={originY}
          hasError={outcome.error !== null}
        />
      </div>

      {newDiagramModalOpen ? (
        <div className="text-editor-backdrop">
          <div
            ref={newDiagramDialogRef}
            className="text-editor-dialog new-diagram-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-diagram-title"
          >
            <h2 id="new-diagram-title">New empty diagram</h2>
            <p>
              Replace the current diagram with an empty canvas? This discards the current drawing
              and its undo history.
            </p>
            <div className="text-editor-actions">
              <button ref={newDiagramCancelRef} type="button" onClick={handleCancelNewDiagram}>
                Cancel
              </button>
              <button type="button" disabled={mutationsLocked} onClick={handleConfirmNewDiagram}>
                Start empty diagram
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
