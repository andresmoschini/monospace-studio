import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import type { GenerationMode } from "../../shared/generate-contract.ts";
import type { Bounds, Footprint, Pos, WindowRect } from "../session/diagram-session.ts";
import { isEditableTarget, isInteractiveControlTarget } from "../shortcuts.ts";
import {
  DEFAULT_CAMERA_ZOOM_INDEX,
  DEFAULT_CAMERA_ZOOM_LEVELS,
  cameraForAiCandidate,
  centerCameraOnFootprint,
  clampCameraPan,
  clampZoomIndex,
  classifyPointerPanStart,
  ensureBoundsVisible as ensureCameraBoundsVisible,
  exceedsPanThreshold,
  screenToCell,
  stepZoomIndex,
  wheelPanDelta,
  wheelZoomDelta,
  windowRectForCamera,
  zoomCameraAtPoint,
  zoomPercentForIndex,
  zoomScaleForIndex,
} from "./camera.ts";
import type { Camera, ScreenPoint, StageSize } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";
import { measureCellMetrics, subscribeFontMetricsChange } from "./measure.ts";

export interface CameraSnapshot {
  camera: Camera;
  stageSize: StageSize;
  metrics: CellMetrics;
}

export interface CanvasCameraOptions {
  viewportRef: RefObject<HTMLElement | null>;
  stageRef?: RefObject<HTMLElement | null>;
  probeRef: RefObject<HTMLElement | null>;
  zoomLevels?: readonly number[];
  defaultZoomIndex?: number;
  isModalOpen?: boolean;
  getIsModalOpen?: () => boolean;
  isPointOverShape?: (cell: Pos) => boolean;
  onCellPress?: (cell: { row: number; column: number }) => void;
  measureMetrics?: (probeEl: HTMLElement | null, zoomScale: number) => CellMetrics;
}

export interface CanvasCamera {
  camera: Camera;
  zoomIndex: number;
  zoomPercent: number;
  zoomScale: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  stageSize: StageSize;
  metrics: CellMetrics;
  window: WindowRect;
  offsetPx: ScreenPoint;
  isPanning: boolean;
  isSpacePressed: boolean;
  getCameraSnapshot: () => CameraSnapshot;
  commitCamera: (next: Camera) => void;
  consumeSuppressedClick: (clientX: number, clientY: number) => boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  centerOnFootprint: (footprint: Footprint | null) => void;
  ensureBoundsVisible: (bounds: Bounds | null, marginCells?: number) => void;
  applyAiCamera: (
    mode: GenerationMode,
    candidateFootprint: Footprint | null,
    resultFootprint: Footprint | null,
  ) => void;
  projectClientPoint: (clientX: number, clientY: number) => Pos | null;
  handlePointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

interface PendingZoomAnchor {
  anchor: ScreenPoint;
  prevMetrics: CellMetrics;
  nextZoomIndex: number;
}

interface ActivePointerGesture {
  mode: "pending" | "panning";
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  pressCell: Pos | null;
}

interface CameraRuntime {
  camera: Camera;
  stageSize: StageSize;
  metrics: CellMetrics;
  zoomLevels: readonly number[];
  defaultZoomIndex: number;
  getIsModalOpen: () => boolean;
  isPointOverShape: (cell: Pos) => boolean;
  onCellPress: ((cell: { row: number; column: number }) => void) | undefined;
  measureMetrics: (probeEl: HTMLElement | null, zoomScale: number) => CellMetrics;
  pendingZoomAnchor: PendingZoomAnchor | null;
  gesture: ActivePointerGesture | null;
  suppressedClick: ScreenPoint | null;
  spacePressed: boolean;
}

function defaultMeasureMetrics(probeEl: HTMLElement | null, zoomScale: number): CellMetrics {
  if (probeEl !== null) {
    return measureCellMetrics(probeEl, zoomScale);
  }
  const fontSize = 13 * zoomScale;
  return { charWidth: fontSize * 0.6, lineHeight: fontSize * 1.15 };
}

function sameMetrics(a: CellMetrics, b: CellMetrics): boolean {
  return a.charWidth === b.charWidth && a.lineHeight === b.lineHeight;
}

function sameStageSize(a: StageSize, b: StageSize): boolean {
  return a.width === b.width && a.height === b.height;
}

function sameCamera(a: Camera, b: Camera): boolean {
  return a.panX === b.panX && a.panY === b.panY && a.zoomIndex === b.zoomIndex;
}

function readStageSize(element: HTMLElement | null): StageSize {
  if (element === null) {
    return { width: 0, height: 0 };
  }
  const rect = element.getBoundingClientRect();
  return {
    width: element.clientWidth > 0 ? element.clientWidth : rect.width,
    height: element.clientHeight > 0 ? element.clientHeight : rect.height,
  };
}

function stagePointFromClient(
  stageElement: HTMLElement | null,
  clientX: number,
  clientY: number,
): ScreenPoint | null {
  if (stageElement === null) {
    return null;
  }
  const rect = stageElement.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function trySetPointerCapture(element: Element, pointerId: number): void {
  if (typeof element.setPointerCapture !== "function") {
    return;
  }
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Ignore synthetic or non-active pointers in jsdom and browsers.
  }
}

function tryReleasePointerCapture(element: Element, pointerId: number): void {
  if (typeof element.releasePointerCapture !== "function") {
    return;
  }
  try {
    if (typeof element.hasPointerCapture !== "function" || element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore already-released pointers.
  }
}

function isSpaceKey(event: KeyboardEvent): boolean {
  return event.code === "Space" || event.key === " ";
}

function defaultIsOverShape(): boolean {
  return false;
}

function queueAnchoredZoom(
  runtime: CameraRuntime,
  nextZoomIndex: number,
  anchor: ScreenPoint,
  setCamera: (updater: (prev: Camera) => Camera) => void,
): void {
  const clamped = clampZoomIndex(nextZoomIndex, runtime.zoomLevels);
  if (clamped === runtime.camera.zoomIndex) {
    return;
  }
  const prevMetrics = runtime.pendingZoomAnchor?.prevMetrics ?? runtime.metrics;
  runtime.pendingZoomAnchor = {
    anchor,
    prevMetrics,
    nextZoomIndex: clamped,
  };
  runtime.camera = { ...runtime.camera, zoomIndex: clamped };
  setCamera((prev) => ({ ...prev, zoomIndex: clamped }));
}

function panCameraBy(
  runtime: CameraRuntime,
  dx: number,
  dy: number,
  setCamera: (updater: (prev: Camera) => Camera) => void,
): void {
  if (dx === 0 && dy === 0) {
    return;
  }
  setCamera((prev) =>
    clampCameraPan({ ...prev, panX: prev.panX + dx, panY: prev.panY + dy }, runtime.metrics),
  );
}

function handleNativeWheelEvent(
  event: WheelEvent,
  stageElement: HTMLElement | null,
  runtime: CameraRuntime,
  setCamera: (updater: (prev: Camera) => Camera) => void,
): void {
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    const step = wheelZoomDelta(event.deltaY);
    if (step === 0) {
      return;
    }
    const anchor = stagePointFromClient(stageElement, event.clientX, event.clientY) ?? {
      x: runtime.stageSize.width / 2,
      y: runtime.stageSize.height / 2,
    };
    const nextIndex = stepZoomIndex(runtime.camera.zoomIndex, step, runtime.zoomLevels);
    queueAnchoredZoom(runtime, nextIndex, anchor, setCamera);
    return;
  }

  const delta = wheelPanDelta(
    event.deltaX,
    event.deltaY,
    event.deltaMode,
    runtime.metrics,
    runtime.stageSize,
  );
  panCameraBy(runtime, delta.x, delta.y, setCamera);
}

export function useCanvasCamera(options: CanvasCameraOptions): CanvasCamera {
  const {
    viewportRef,
    stageRef,
    probeRef,
    zoomLevels = DEFAULT_CAMERA_ZOOM_LEVELS,
    defaultZoomIndex = DEFAULT_CAMERA_ZOOM_INDEX,
    isModalOpen = false,
    getIsModalOpen,
    isPointOverShape = defaultIsOverShape,
    onCellPress,
    measureMetrics = defaultMeasureMetrics,
  } = options;

  const initialZoomIndex = clampZoomIndex(defaultZoomIndex, zoomLevels);
  const [camera, setCamera] = useState<Camera>(() => ({
    panX: 0,
    panY: 0,
    zoomIndex: initialZoomIndex,
  }));
  const [stageSize, setStageSize] = useState<StageSize>({ width: 0, height: 0 });
  const [metrics, setMetrics] = useState<CellMetrics>(() =>
    measureMetrics(null, zoomScaleForIndex(initialZoomIndex, zoomLevels)),
  );
  const [interaction, setInteraction] = useState<{ isPanning: boolean; isSpacePressed: boolean }>({
    isPanning: false,
    isSpacePressed: false,
  });

  const runtimeRef = useRef<CameraRuntime>({
    camera,
    stageSize,
    metrics,
    zoomLevels,
    defaultZoomIndex: initialZoomIndex,
    getIsModalOpen: getIsModalOpen ?? (() => isModalOpen),
    isPointOverShape,
    onCellPress,
    measureMetrics,
    pendingZoomAnchor: null,
    gesture: null,
    suppressedClick: null,
    spacePressed: false,
  });

  const zoomPercent = zoomPercentForIndex(camera.zoomIndex, zoomLevels);
  const zoomScale = zoomScaleForIndex(camera.zoomIndex, zoomLevels);

  // Sync latest state/props, stage size, and probe metrics synchronously after `--zoom` commits,
  // applying any queued cursor-anchored zoom before the browser paints.
  useLayoutEffect(() => {
    const runtime = runtimeRef.current;
    runtime.camera = camera;
    runtime.zoomLevels = zoomLevels;
    runtime.defaultZoomIndex = initialZoomIndex;
    runtime.getIsModalOpen = getIsModalOpen ?? (() => isModalOpen);
    runtime.isPointOverShape = isPointOverShape;
    runtime.onCellPress = onCellPress;
    runtime.measureMetrics = measureMetrics;

    const measuredStage = readStageSize(stageRef?.current ?? viewportRef.current);
    if (
      (measuredStage.width > 0 || measuredStage.height > 0) &&
      !sameStageSize(stageSize, measuredStage)
    ) {
      runtime.stageSize = measuredStage;
      setStageSize(measuredStage);
    } else {
      runtime.stageSize = stageSize;
    }

    const measured = measureMetrics(probeRef.current, zoomScale);
    const pending = runtime.pendingZoomAnchor;

    if (pending !== null && pending.nextZoomIndex === camera.zoomIndex) {
      runtime.pendingZoomAnchor = null;
      runtime.metrics = measured;
      if (!sameMetrics(metrics, measured)) {
        setMetrics(measured);
      }
      const anchored = zoomCameraAtPoint(
        camera,
        camera.zoomIndex,
        pending.anchor,
        pending.prevMetrics,
        measured,
      );
      if (!sameCamera(anchored, camera)) {
        runtime.camera = anchored;
        setCamera(anchored);
      }
      return;
    }

    if (!sameMetrics(metrics, measured)) {
      runtime.metrics = measured;
      setMetrics(measured);
      const clamped = clampCameraPan(camera, measured);
      if (!sameCamera(clamped, camera)) {
        runtime.camera = clamped;
        setCamera(clamped);
      }
    } else {
      runtime.metrics = metrics;
    }
  }, [
    camera,
    getIsModalOpen,
    initialZoomIndex,
    isModalOpen,
    isPointOverShape,
    measureMetrics,
    metrics,
    onCellPress,
    probeRef,
    stageRef,
    stageSize,
    viewportRef,
    zoomLevels,
    zoomScale,
  ]);

  // Re-measure the probe once a webfont finishes loading, updating cell metrics and clamping the
  // camera only when the measured cell geometry actually changed.
  useEffect(() => {
    return subscribeFontMetricsChange(document, () => {
      const runtime = runtimeRef.current;
      const liveScale = zoomScaleForIndex(runtime.camera.zoomIndex, runtime.zoomLevels);
      const measured = runtime.measureMetrics(probeRef.current, liveScale);
      if (sameMetrics(runtime.metrics, measured)) {
        return;
      }
      runtime.metrics = measured;
      setMetrics(measured);
      const clamped = clampCameraPan(runtime.camera, measured);
      if (!sameCamera(clamped, runtime.camera)) {
        runtime.camera = clamped;
        setCamera(clamped);
      }
    });
  }, [probeRef]);

  // Observe stage/viewport size (guarded for environments without ResizeObserver) and bind a
  // native non-passive wheel listener so Ctrl/Cmd + wheel can prevent browser page zoom.
  useEffect(() => {
    const viewport = viewportRef.current;
    const stage = stageRef?.current ?? viewport;

    const syncStage = (): void => {
      const next = readStageSize(stage);
      setStageSize((prev) => (sameStageSize(prev, next) ? prev : next));
    };
    syncStage();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && stage !== null) {
      observer = new ResizeObserver(syncStage);
      observer.observe(stage);
    }

    if (viewport === null) {
      return () => {
        observer?.disconnect();
      };
    }

    const onWheel = (event: WheelEvent): void => {
      handleNativeWheelEvent(event, stage, runtimeRef.current, setCamera);
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      viewport.removeEventListener("wheel", onWheel);
      observer?.disconnect();
    };
  }, [stageRef, viewportRef]);

  // Track Space-drag mode while ignoring editable fields, interactive controls, and open modals.
  useEffect(() => {
    const setSpace = (pressed: boolean): void => {
      const runtime = runtimeRef.current;
      if (runtime.spacePressed === pressed) {
        return;
      }
      runtime.spacePressed = pressed;
      setInteraction((prev) =>
        prev.isSpacePressed === pressed ? prev : { ...prev, isSpacePressed: pressed },
      );
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isSpaceKey(event)) {
        return;
      }
      if (
        runtimeRef.current.getIsModalOpen() ||
        isEditableTarget(event.target) ||
        isInteractiveControlTarget(event.target)
      ) {
        return;
      }
      event.preventDefault();
      setSpace(true);
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      if (isSpaceKey(event)) {
        setSpace(false);
      }
    };

    const onBlur = (): void => {
      setSpace(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const actions = useMemo(() => {
    const getStage = (): HTMLElement | null => stageRef?.current ?? viewportRef.current;
    const stageCenter = (): ScreenPoint => {
      const { width, height } = runtimeRef.current.stageSize;
      return { x: width / 2, y: height / 2 };
    };
    const setPanning = (active: boolean): void => {
      setInteraction((prev) => (prev.isPanning === active ? prev : { ...prev, isPanning: active }));
    };

    const getCameraSnapshot = (): CameraSnapshot => {
      const runtime = runtimeRef.current;
      const measuredStage = readStageSize(getStage());
      const liveStage =
        measuredStage.width > 0 || measuredStage.height > 0 ? measuredStage : runtime.stageSize;
      runtime.stageSize = liveStage;
      const liveScale = zoomScaleForIndex(runtime.camera.zoomIndex, runtime.zoomLevels);
      const liveMetrics = runtime.measureMetrics(probeRef.current, liveScale);
      runtime.metrics = liveMetrics;
      return { camera: runtime.camera, stageSize: liveStage, metrics: liveMetrics };
    };

    const commitCamera = (next: Camera): void => {
      const runtime = runtimeRef.current;
      const clamped = clampCameraPan(next, runtime.metrics);
      runtime.camera = clamped;
      setCamera((prev) => (sameCamera(prev, clamped) ? prev : clamped));
    };

    const consumeSuppressedClick = (clientX: number, clientY: number): boolean => {
      const suppressed = runtimeRef.current.suppressedClick;
      if (suppressed === null) {
        return false;
      }
      runtimeRef.current.suppressedClick = null;
      return suppressed.x === clientX && suppressed.y === clientY;
    };

    const projectClientPoint = (clientX: number, clientY: number): Pos | null => {
      const point = stagePointFromClient(getStage(), clientX, clientY);
      if (point === null) {
        return null;
      }
      return screenToCell(point, runtimeRef.current.camera, runtimeRef.current.metrics);
    };

    const zoomIn = (): void => {
      const runtime = runtimeRef.current;
      const next = stepZoomIndex(runtime.camera.zoomIndex, 1, runtime.zoomLevels);
      queueAnchoredZoom(runtime, next, stageCenter(), setCamera);
    };

    const zoomOut = (): void => {
      const runtime = runtimeRef.current;
      const next = stepZoomIndex(runtime.camera.zoomIndex, -1, runtime.zoomLevels);
      queueAnchoredZoom(runtime, next, stageCenter(), setCamera);
    };

    const resetZoom = (): void => {
      const runtime = runtimeRef.current;
      queueAnchoredZoom(runtime, runtime.defaultZoomIndex, stageCenter(), setCamera);
    };

    const centerOnFootprint = (footprint: Footprint | null): void => {
      const { camera: current, stageSize: liveStage, metrics: liveMetrics } = getCameraSnapshot();
      commitCamera(centerCameraOnFootprint(footprint, liveStage, liveMetrics, current.zoomIndex));
    };

    const ensureBoundsVisible = (bounds: Bounds | null, marginCells?: number): void => {
      const { camera: current, stageSize: liveStage, metrics: liveMetrics } = getCameraSnapshot();
      commitCamera(ensureCameraBoundsVisible(current, bounds, liveStage, liveMetrics, marginCells));
    };

    const applyAiCamera = (
      mode: GenerationMode,
      candidateFootprint: Footprint | null,
      resultFootprint: Footprint | null,
    ): void => {
      const { camera: current, stageSize: liveStage, metrics: liveMetrics } = getCameraSnapshot();
      commitCamera(
        cameraForAiCandidate(
          mode,
          current,
          candidateFootprint,
          resultFootprint,
          liveStage,
          liveMetrics,
        ),
      );
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLElement>): void => {
      const runtime = runtimeRef.current;
      runtime.suppressedClick = null;
      const pressCell = projectClientPoint(event.clientX, event.clientY);
      const overShape = pressCell !== null && runtime.isPointOverShape(pressCell);
      const mode = classifyPointerPanStart({
        button: event.button,
        spacePressed: runtime.spacePressed,
        overShape,
      });
      if (mode === "none") {
        return;
      }
      event.preventDefault();
      trySetPointerCapture(event.currentTarget, event.pointerId);
      runtime.gesture = {
        mode: mode === "immediate" ? "panning" : "pending",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        pressCell,
      };
      if (mode === "immediate") {
        setPanning(true);
      }
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
      const runtime = runtimeRef.current;
      const gesture = runtime.gesture;
      if (gesture === null || gesture.pointerId !== event.pointerId) {
        return;
      }
      if (gesture.mode === "pending") {
        if (
          !exceedsPanThreshold(
            { x: gesture.startX, y: gesture.startY },
            { x: event.clientX, y: event.clientY },
          )
        ) {
          return;
        }
        gesture.mode = "panning";
        setPanning(true);
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        gesture.lastX = event.clientX;
        gesture.lastY = event.clientY;
        panCameraBy(runtime, dx, dy, setCamera);
        return;
      }
      const dx = event.clientX - gesture.lastX;
      const dy = event.clientY - gesture.lastY;
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      panCameraBy(runtime, dx, dy, setCamera);
    };

    const finishGesture = (event: ReactPointerEvent<HTMLElement>, allowClick: boolean): void => {
      const runtime = runtimeRef.current;
      const gesture = runtime.gesture;
      if (gesture === null || gesture.pointerId !== event.pointerId) {
        return;
      }
      runtime.gesture = null;
      tryReleasePointerCapture(event.currentTarget, event.pointerId);
      setPanning(false);
      if (allowClick) {
        runtime.suppressedClick = { x: event.clientX, y: event.clientY };
        if (gesture.mode === "pending" && gesture.pressCell !== null) {
          runtime.onCellPress?.({ row: gesture.pressCell.y, column: gesture.pressCell.x });
        }
      }
    };

    return {
      getCameraSnapshot,
      commitCamera,
      consumeSuppressedClick,
      zoomIn,
      zoomOut,
      resetZoom,
      centerOnFootprint,
      ensureBoundsVisible,
      applyAiCamera,
      projectClientPoint,
      handlePointerDown,
      handlePointerMove,
      handlePointerUp: (event: ReactPointerEvent<HTMLElement>) => finishGesture(event, true),
      handlePointerCancel: (event: ReactPointerEvent<HTMLElement>) => finishGesture(event, false),
    };
  }, [probeRef, stageRef, viewportRef]);

  const { window: windowRect, offsetPx } = useMemo(
    () => windowRectForCamera(camera, stageSize, metrics),
    [camera, metrics, stageSize],
  );

  return {
    camera,
    zoomIndex: camera.zoomIndex,
    zoomPercent,
    zoomScale,
    canZoomIn: camera.zoomIndex < zoomLevels.length - 1,
    canZoomOut: camera.zoomIndex > 0,
    stageSize,
    metrics,
    window: windowRect,
    offsetPx,
    isPanning: interaction.isPanning,
    isSpacePressed: interaction.isSpacePressed,
    ...actions,
  };
}
