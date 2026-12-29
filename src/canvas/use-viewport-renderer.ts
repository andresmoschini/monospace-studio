import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { RefObject } from "react";
import type { GenerationMode } from "../../shared/generate-contract.ts";
import type {
  Bounds,
  DescriptionShape,
  DiagramSession,
  Footprint,
  OpenSession,
  Pos,
} from "../session/diagram-session.ts";
import { EMPTY_DESCRIPTION } from "../session/diagram-session.ts";
import { useDiagramSession } from "../session/use-diagram-session.ts";
import {
  cameraForAiCandidate,
  centerCameraOnFootprint,
  rowRulerDigitsForWindow,
  windowRectForCamera,
} from "./camera.ts";
import type { Camera } from "./camera.ts";
import { measureRootFontSize } from "./measure.ts";
import { rulerYWidthForDigits } from "./rulers.ts";
import { shapeIdAtCell } from "./selection.ts";
import { useCanvasCamera } from "./use-canvas-camera.ts";
import type { CanvasCamera } from "./use-canvas-camera.ts";
import {
  canReuseLastPicture,
  emptyOutcome,
  outcomeDiffers,
  outcomeReducer,
  sameWindow,
} from "./viewport-outcome.ts";
import type { LastRender, RenderOptions, RenderOutcome } from "./viewport-outcome.ts";

export interface ViewportBridge {
  isModalOpen: boolean;
  onCellPress: (cell: { row: number; column: number }) => void;
}

export interface ViewportRendererRefs {
  viewportRef: RefObject<HTMLElement | null>;
  stageRef: RefObject<HTMLDivElement | null>;
  probeRef: RefObject<HTMLDivElement | null>;
}

export interface ViewportRendererOptions {
  openSession: OpenSession;
  startupDraft: string | null;
  showGrid: boolean;
  viewportBridgeRef?: RefObject<ViewportBridge | null>;
  onInitialRejected?: () => void;
}

export interface ViewportRenderer extends ViewportRendererRefs {
  outcome: RenderOutcome;
  shapesById: ReadonlyMap<number, DescriptionShape>;
  camera: CanvasCamera;
  getSession: () => DiagramSession | null;
  replaceSession: (next: DiagramSession) => boolean;
  isMounted: () => boolean;
  getOutcome: () => RenderOutcome;
  applyOutcome: (next: RenderOutcome) => void;
  setError: (error: string | null) => void;
  renderCurrentWindow: (
    session: DiagramSession,
    options: RenderOptions & { nextCamera?: Camera },
  ) => boolean;
  renderAfterAiCandidate: (
    session: DiagramSession,
    mode: GenerationMode,
    candidateFootprint: Footprint | null,
    resultFootprint: Footprint | null,
  ) => boolean;
  centerView: () => void;
  centerOnFootprint: (footprint: Footprint | null) => void;
  ensureBoundsVisible: (bounds: Bounds | null, marginCells?: number) => void;
}

interface ViewportPipeline {
  outcome: RenderOutcome;
  showGrid: boolean;
  lastRender: LastRender | null;
}

const EMPTY_SHAPES_BY_ID: ReadonlyMap<number, DescriptionShape> = new Map();

export function computeRulerWidth(
  showGrid: boolean,
  digits: number,
  charWidth: number,
  viewportEl: HTMLElement | null,
): number {
  if (!showGrid) {
    return 0;
  }
  const rootFontSize = viewportEl === null ? 16 : measureRootFontSize(viewportEl.ownerDocument);
  return rulerYWidthForDigits(digits, charWidth, rootFontSize);
}

export function useViewportRenderer(options: ViewportRendererOptions): ViewportRenderer {
  const { openSession, startupDraft, showGrid, viewportBridgeRef, onInitialRejected } = options;

  const [outcome, dispatchOutcome] = useReducer(outcomeReducer, undefined, emptyOutcome);
  const [shapesById, setShapesById] =
    useState<ReadonlyMap<number, DescriptionShape>>(EMPTY_SHAPES_BY_ID);
  const viewportRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const pipelineRef = useRef<ViewportPipeline>({
    outcome: emptyOutcome(),
    showGrid,
    lastRender: null,
  });

  const isPointOverShape = useCallback((cell: Pos): boolean => {
    const current = pipelineRef.current.outcome;
    return shapeIdAtCell(current.owners, current.window, { row: cell.y, column: cell.x }) !== null;
  }, []);

  const canvasCamera = useCanvasCamera({
    viewportRef,
    stageRef,
    probeRef,
    getIsModalOpen: () => viewportBridgeRef?.current?.isModalOpen ?? false,
    isPointOverShape,
    onCellPress: (cell) => {
      viewportBridgeRef?.current?.onCellPress(cell);
    },
  });
  const { getCameraSnapshot, commitCamera, centerOnFootprint, ensureBoundsVisible } = canvasCamera;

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

  // Single internal entry point for every render flow: startup, session replacement, AI
  // generation, manual mutations, camera pan/zoom, stage resize, and grid/rulers toggle.
  const renderCurrentWindow = useCallback(
    (session: DiagramSession, renderOptions: RenderOptions & { nextCamera?: Camera }): boolean => {
      const { source, nextCamera } = renderOptions;
      const pipeline = pipelineRef.current;
      const previous = pipeline.outcome;
      const snapshot = getCameraSnapshot();
      const activeCamera = nextCamera ?? snapshot.camera;

      let footprint: Footprint | null;
      try {
        footprint = session.footprint();
      } catch (error) {
        applyOutcome({ ...previous, error: String(error) });
        return false;
      }

      const { window: windowRect } = windowRectForCamera(
        activeCamera,
        snapshot.stageSize,
        snapshot.metrics,
      );
      const rulerWidth = computeRulerWidth(
        pipeline.showGrid,
        rowRulerDigitsForWindow(windowRect),
        snapshot.metrics.charWidth,
        viewportRef.current,
      );
      const canDeduplicate = canReuseLastPicture({
        source,
        previousError: previous.error,
        lastRender: pipeline.lastRender,
        session,
        window: windowRect,
        footprint,
      });

      let nextOutcome: RenderOutcome;
      const nextError = source === "camera" ? previous.error : null;
      if (canDeduplicate) {
        nextOutcome = {
          picture: previous.picture,
          owners: previous.owners,
          error: nextError,
          window: windowRect,
          metrics: snapshot.metrics,
          rulerWidth,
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
          error: nextError,
          window: windowRect,
          metrics: snapshot.metrics,
          rulerWidth,
        };
        pipeline.lastRender = { session, window: windowRect, footprint };
      }

      if (nextCamera !== undefined) {
        commitCamera(activeCamera);
      }
      if (source === "session") {
        updateShapesFromSession(session);
      }
      if (outcomeDiffers(previous, nextOutcome)) {
        applyOutcome(nextOutcome);
      }
      return true;
    },
    [applyOutcome, commitCamera, getCameraSnapshot],
  );

  const { getSession, replaceSession, isMounted } = useDiagramSession({
    initial: startupDraft ?? EMPTY_DESCRIPTION,
    initialFallback: startupDraft !== null ? EMPTY_DESCRIPTION : undefined,
    openSession,
    renderSession: (session) => {
      let footprint: Footprint | null;
      try {
        footprint = session.footprint();
      } catch (error) {
        applyOutcome({ ...pipelineRef.current.outcome, error: String(error) });
        return false;
      }
      const { camera: currentCam, stageSize, metrics } = getCameraSnapshot();
      const nextCamera = centerCameraOnFootprint(
        footprint,
        stageSize,
        metrics,
        currentCam.zoomIndex,
      );
      return renderCurrentWindow(session, { source: "session", nextCamera });
    },
    onOpenError: (message) => {
      setShapesById(EMPTY_SHAPES_BY_ID);
      applyOutcome({ ...emptyOutcome(), error: message });
    },
    onInitialRejected,
    onCleanup: () => {
      pipelineRef.current.lastRender = null;
    },
  });

  const renderAfterAiCandidate = useCallback(
    (
      session: DiagramSession,
      mode: GenerationMode,
      candidateFootprint: Footprint | null,
      resultFootprint: Footprint | null,
    ): boolean => {
      const { camera: currentCam, stageSize, metrics } = getCameraSnapshot();
      const nextCamera = cameraForAiCandidate(
        mode,
        currentCam,
        candidateFootprint,
        resultFootprint,
        stageSize,
        metrics,
      );
      return renderCurrentWindow(session, { source: "session", nextCamera });
    },
    [getCameraSnapshot, renderCurrentWindow],
  );

  function centerView(): void {
    const session = getSession();
    if (session === null) {
      return;
    }
    let footprint: Footprint | null;
    try {
      footprint = session.footprint();
    } catch (error) {
      setError(String(error));
      return;
    }
    centerOnFootprint(footprint);
  }

  // Re-render synchronously before paint whenever the camera window, measured cell metrics, or
  // ruler visibility changes. Sub-cell panning keeps the same window and never calls WASM.
  useLayoutEffect(() => {
    pipelineRef.current.showGrid = showGrid;
    const session = getSession();
    if (session === null) {
      return;
    }
    const previous = pipelineRef.current.outcome;
    const nextRulerWidth = computeRulerWidth(
      showGrid,
      rowRulerDigitsForWindow(canvasCamera.window),
      canvasCamera.metrics.charWidth,
      viewportRef.current,
    );
    if (
      sameWindow(previous.window, canvasCamera.window) &&
      previous.metrics.charWidth === canvasCamera.metrics.charWidth &&
      previous.metrics.lineHeight === canvasCamera.metrics.lineHeight &&
      previous.rulerWidth === nextRulerWidth
    ) {
      return;
    }
    renderCurrentWindow(session, { source: "camera" });
  }, [
    canvasCamera.metrics.charWidth,
    canvasCamera.metrics.lineHeight,
    canvasCamera.window,
    getSession,
    renderCurrentWindow,
    showGrid,
  ]);

  return {
    viewportRef,
    stageRef,
    probeRef,
    outcome,
    shapesById,
    camera: canvasCamera,
    getSession,
    replaceSession,
    isMounted,
    getOutcome,
    applyOutcome,
    setError,
    renderCurrentWindow,
    renderAfterAiCandidate,
    centerView,
    centerOnFootprint,
    ensureBoundsVisible,
  };
}
