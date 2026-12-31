import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import type {
  Bounds,
  Command,
  DescriptionShape,
  DiagramSession,
  PictureGeometry,
  Pos,
  SessionPreviewResult,
} from "../session/diagram-session.ts";
import type { RenderOutcome } from "./viewport-outcome.ts";
import { shapeIdAtCell } from "./selection.ts";
import { clampPointerToStage } from "./pointer-overlay.ts";
import type { CanvasCursor } from "./pointer-overlay.ts";
import { screenToCell } from "./camera.ts";
import type { ScreenPoint } from "./camera.ts";
import type { CanvasCamera } from "./use-canvas-camera.ts";
import type { CreationTool } from "./pointer-creation.ts";
import {
  IDLE_POINTER_STATE,
  activePreviewForState,
  applyPreviewToPointer,
  cancelPointerInteraction as cancelPointerState,
  cursorForPointer,
  finishPointerInteraction,
  hasActivePointerDrag,
  isDraggingPointer,
  movePointerInteraction,
  samePointerCommand,
  selectCursorTargets,
  startPointerInteraction,
} from "./pointer-machine.ts";
import type { ActivePreview, PointerState } from "./pointer-machine.ts";
import { connectorHoverForCell, sameConnectorHover } from "./connector-snap.ts";
import type { ConnectorHoverPreview } from "./connector-snap.ts";

export interface CanvasPointerOptions {
  camera: CanvasCamera;
  stageRef: RefObject<HTMLDivElement | null>;
  getSession: () => DiagramSession | null;
  getOutcome: () => RenderOutcome;
  selectedShapeId: number | null;
  shapesById: ReadonlyMap<number, DescriptionShape>;
  setSelectedShapeId: (id: number | null) => void;
  runUserMutation: (action?: () => void) => boolean;
  settleRecordedStep: (
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ) => boolean;
  showSessionActionError: (error: unknown) => void;
  mutationsLocked: boolean;
  activeTool?: CreationTool;
  onToolChange?: (tool: CreationTool) => void;
  ensureBoundsVisible?: (bounds: Bounds | null) => void;
}

export interface CanvasPointerHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
}

export interface CanvasPointer {
  pointerState: PointerState;
  activePreview: ActivePreview | null;
  effectiveGeometry: PictureGeometry | null;
  connectorHover: ConnectorHoverPreview | null;
  hoveredShapeId: number | null;
  cursor: CanvasCursor;
  cancelPointerDrag: () => boolean;
  cancelPointerInteraction: () => boolean;
  consumeSuppressedClick: (clientX: number, clientY: number) => boolean;
  handlers: CanvasPointerHandlers;
}

interface PointerRuntime {
  camera: CanvasCamera;
  stageRef: RefObject<HTMLDivElement | null>;
  getSession: () => DiagramSession | null;
  getOutcome: () => RenderOutcome;
  selectedShapeId: number | null;
  shapesById: ReadonlyMap<number, DescriptionShape>;
  setSelectedShapeId: (id: number | null) => void;
  runUserMutation: (action?: () => void) => boolean;
  settleRecordedStep: CanvasPointerOptions["settleRecordedStep"];
  showSessionActionError: (error: unknown) => void;
  mutationsLocked: boolean;
  activeTool: CreationTool;
  onToolChange: (tool: CreationTool) => void;
  ensureBoundsVisible: (bounds: Bounds | null) => void;
}

interface PointerEventLike {
  pointerId: number;
  clientX: number;
  clientY: number;
}

interface PointerCallbacks {
  cancel: () => boolean;
  cancelInteraction: () => boolean;
  move: (event: PointerEventLike, runtime: PointerRuntime) => void;
  finish: (event: PointerEventLike, runtime: PointerRuntime) => void;
  clearHover: () => void;
  clearConnectorHover: () => void;
  clearSelectHover: () => void;
}

interface SelectHover {
  outcome: RenderOutcome;
  point: ScreenPoint;
  cell: Pos;
  ownerShapeId: number | null;
}

const EMPTY_CURSOR_TARGETS = { hoverHandle: null, hoverMovable: false, hoverTerminal: false };

interface ConnectorHoverMeta {
  cell: Pos | null;
  geometry: PictureGeometry | null;
  hover: ConnectorHoverPreview | null;
}

const EMPTY_CONNECTOR_HOVER_META: ConnectorHoverMeta = {
  cell: null,
  geometry: null,
  hover: null,
};

function readGeometry(session: DiagramSession | null): PictureGeometry | null {
  if (session === null) {
    return null;
  }
  try {
    return session.geometry();
  } catch {
    return null;
  }
}

function stageLocalPoint(
  stage: HTMLElement | null,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (stage === null) {
    return null;
  }
  const rect = stage.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function selectHoverAt(event: PointerEventLike, runtime: PointerRuntime): SelectHover | null {
  const point = stageLocalPoint(runtime.stageRef.current, event.clientX, event.clientY);
  const snapshot = runtime.camera.getCameraSnapshot();
  if (
    point === null ||
    point.x < 0 ||
    point.y < 0 ||
    point.x >= snapshot.stageSize.width ||
    point.y >= snapshot.stageSize.height
  ) {
    return null;
  }
  const cell = screenToCell(point, snapshot.camera, snapshot.metrics);
  const outcome = runtime.getOutcome();
  const ownerShapeId = shapeIdAtCell(outcome.owners, outcome.window, {
    row: cell.y,
    column: cell.x,
  });
  return { outcome, point, cell, ownerShapeId };
}

function tryCapture(element: HTMLElement | null, pointerId: number): void {
  if (element === null || typeof element.setPointerCapture !== "function") {
    return;
  }
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Ignore synthetic or inactive pointers.
  }
}

function tryRelease(element: HTMLElement | null, pointerId: number): void {
  if (element === null || typeof element.releasePointerCapture !== "function") {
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

function previewOutcome(
  session: DiagramSession | null,
  command: Command,
  window: RenderOutcome["window"],
): SessionPreviewResult {
  if (session === null || window === null) {
    return { kind: "invalid", reason: "No active diagram window" };
  }
  try {
    return session.preview(command, window);
  } catch (error) {
    return { kind: "invalid", reason: String(error) };
  }
}

function pointerVisuals(
  options: CanvasPointerOptions,
  pointerState: PointerState,
  selectHover: SelectHover | null,
) {
  const { camera, selectedShapeId, mutationsLocked } = options;
  const activeTool = options.activeTool ?? "select";
  const activePreview = activePreviewForState(pointerState);
  const creationPointer =
    pointerState.kind === "pendingCreate" || pointerState.kind === "draggingCreate";
  const connectorGeometryActive = activeTool === "connector" && !mutationsLocked;
  const confirmedGeometry =
    activePreview === null &&
    (selectedShapeId !== null || creationPointer || connectorGeometryActive || selectHover !== null)
      ? readGeometry(options.getSession())
      : null;
  const effectiveGeometry = activePreview?.geometry ?? confirmedGeometry;
  const hoverTargets =
    selectHover === null || mutationsLocked
      ? EMPTY_CURSOR_TARGETS
      : selectCursorTargets(
          { ...selectHover, projection: camera, geometry: effectiveGeometry, selectedShapeId },
          selectHover.cell,
        );
  const cursor = cursorForPointer(pointerState, {
    activeTool,
    isPanning: camera.isPanning,
    spacePressed: camera.isSpacePressed,
    ...hoverTargets,
  });
  const owner = selectHover?.ownerShapeId ?? null;
  return {
    activePreview,
    effectiveGeometry,
    cursor,
    hoveredShapeId: owner === selectedShapeId ? null : owner,
  };
}

// Spec 0043: the single pointer coordinator on `.diagram-stage`. Pan (`Space + drag`,
// middle button) delegates to `useCanvasCamera`; shape drags and resize handles run through
// the pure pointer machine with live `session.preview` and one recorded commit on release.
export function useCanvasPointer(options: CanvasPointerOptions): CanvasPointer {
  const { camera, stageRef, selectedShapeId, shapesById, getSession, mutationsLocked } = options;
  const [pointerState, setPointerState] = useState<PointerState>(IDLE_POINTER_STATE);
  const [connectorHoverPreview, setConnectorHoverPreview] = useState<ConnectorHoverPreview | null>(
    null,
  );
  const [selectHover, setSelectHover] = useState<SelectHover | null>(null);
  const stateRef = useRef<PointerState>(IDLE_POINTER_STATE);
  const previewedCommandRef = useRef<Command | null>(null);
  const suppressedClickRef = useRef<{ x: number; y: number } | null>(null);
  const hoverMetaRef = useRef<ConnectorHoverMeta>(EMPTY_CONNECTOR_HOVER_META);
  const callbacksRef = useRef<PointerCallbacks>({
    cancel: () => false,
    cancelInteraction: () => false,
    move: () => {},
    finish: () => {},
    clearHover: () => {},
    clearConnectorHover: () => {},
    clearSelectHover: () => {},
  });
  const runtimeRef = useRef<PointerRuntime>({
    camera,
    stageRef,
    getSession,
    getOutcome: options.getOutcome,
    selectedShapeId,
    shapesById,
    setSelectedShapeId: options.setSelectedShapeId,
    runUserMutation: options.runUserMutation,
    settleRecordedStep: options.settleRecordedStep,
    showSessionActionError: options.showSessionActionError,
    mutationsLocked,
    activeTool: options.activeTool ?? "select",
    onToolChange: options.onToolChange ?? (() => {}),
    ensureBoundsVisible: options.ensureBoundsVisible ?? (() => {}),
  });

  useLayoutEffect(() => {
    runtimeRef.current = {
      camera,
      stageRef,
      getSession,
      getOutcome: options.getOutcome,
      selectedShapeId,
      shapesById,
      setSelectedShapeId: options.setSelectedShapeId,
      runUserMutation: options.runUserMutation,
      settleRecordedStep: options.settleRecordedStep,
      showSessionActionError: options.showSessionActionError,
      mutationsLocked,
      activeTool: options.activeTool ?? "select",
      onToolChange: options.onToolChange ?? (() => {}),
      ensureBoundsVisible: options.ensureBoundsVisible ?? (() => {}),
    };
    callbacksRef.current = {
      cancel: cancelDrag,
      cancelInteraction: () => cancelInteraction(runtimeRef.current),
      move: handleMove,
      finish: finishDrag,
      clearHover,
      clearConnectorHover,
      clearSelectHover: () => setSelectHover(null),
    };
  });

  function updateState(next: PointerState): void {
    stateRef.current = next;
    setPointerState(next);
  }

  function releaseCaptureFor(state: PointerState, release: boolean): void {
    if (release && isDraggingPointer(state)) {
      tryRelease(runtimeRef.current.stageRef.current, state.pointerId);
    }
  }

  function cancelDrag(): boolean {
    const current = stateRef.current;
    if (!hasActivePointerDrag(current)) {
      return false;
    }
    const result = cancelPointerState(current);
    releaseCaptureFor(current, result.release);
    previewedCommandRef.current = null;
    updateState(IDLE_POINTER_STATE);
    if (current.kind === "pendingCreate" || current.kind === "draggingCreate") {
      runtimeRef.current.onToolChange("select");
    }
    return true;
  }

  function cancelPointerDrag(): boolean {
    return cancelDrag();
  }

  function cancelInteraction(runtime: PointerRuntime): boolean {
    const cancelledDrag = cancelDrag();
    if (runtime.activeTool === "select") {
      return cancelledDrag;
    }
    runtime.onToolChange("select");
    return true;
  }

  function cancelPointerInteraction(): boolean {
    return cancelInteraction(runtimeRef.current);
  }

  function evaluatePreview(
    state: PointerState,
    command: Command,
    runtime: PointerRuntime,
  ): PointerState {
    const next = applyPreviewToPointer(
      state,
      command,
      previewOutcome(runtime.getSession(), command, runtime.getOutcome().window),
    );
    previewedCommandRef.current = command;
    return next;
  }

  // Spec 0047: clears the connector hover preview and forgets the last hovered cell/geometry.
  function clearConnectorHover(): void {
    hoverMetaRef.current = EMPTY_CONNECTOR_HOVER_META;
    setConnectorHoverPreview(null);
  }

  function clearHover(): void {
    clearConnectorHover();
    setSelectHover(null);
  }

  function updateIdleHover(event: PointerEventLike, runtime: PointerRuntime): void {
    if (runtime.activeTool === "select") {
      if (!runtime.camera.isPanning && !runtime.camera.isSpacePressed) {
        setSelectHover(selectHoverAt(event, runtime));
      }
      return;
    }
    updateConnectorHover(event, runtime);
  }

  // Spec 0047: skips same-cell/same-geometry moves and unchanged hover results.
  function updateConnectorHover(event: PointerEventLike, runtime: PointerRuntime): void {
    if (
      runtime.activeTool !== "connector" ||
      runtime.mutationsLocked ||
      runtime.camera.isPanning ||
      runtime.camera.isSpacePressed
    ) {
      clearConnectorHover();
      return;
    }
    const local = stageLocalPoint(runtime.stageRef.current, event.clientX, event.clientY);
    if (local === null) {
      return;
    }
    const snapshot = runtime.camera.getCameraSnapshot();
    const point = clampPointerToStage(local, snapshot.stageSize);
    const cell = screenToCell(point, snapshot.camera, snapshot.metrics);
    const geometry = readGeometry(runtime.getSession());
    const meta = hoverMetaRef.current;
    if (
      meta.cell !== null &&
      meta.cell.x === cell.x &&
      meta.cell.y === cell.y &&
      meta.geometry === geometry
    ) {
      return;
    }
    const next = connectorHoverForCell(geometry, cell);
    const changed = !sameConnectorHover(meta.hover, next);
    hoverMetaRef.current = {
      cell: { x: cell.x, y: cell.y },
      geometry,
      hover: changed ? next : meta.hover,
    };
    if (changed) {
      setConnectorHoverPreview(next);
    }
  }

  function handleMove(event: PointerEventLike, runtime: PointerRuntime): void {
    const state = stateRef.current;
    if (!hasActivePointerDrag(state)) {
      return;
    }
    const snapshot = runtime.camera.getCameraSnapshot();
    const local = stageLocalPoint(runtime.stageRef.current, event.clientX, event.clientY) ?? {
      x: 0,
      y: 0,
    };
    const point = clampPointerToStage(local, snapshot.stageSize);
    const cell: Pos = screenToCell(point, snapshot.camera, snapshot.metrics);
    const geometry =
      state.kind === "draggingTerminal" ||
      state.kind === "pendingCreate" ||
      state.kind === "draggingCreate"
        ? readGeometry(runtime.getSession())
        : null;
    const result = movePointerInteraction(state, {
      pointerId: event.pointerId,
      client: { x: event.clientX, y: event.clientY },
      point,
      cell,
      geometry,
    });
    if (result.capture) {
      tryCapture(runtime.stageRef.current, event.pointerId);
    }
    if (result.state === state) {
      return;
    }
    if (state.kind === "pendingMove" && result.state.kind === "draggingMove") {
      runtime.setSelectedShapeId(result.state.shapeId);
    }
    if (result.previewCommand !== null) {
      if (samePointerCommand(previewedCommandRef.current, result.previewCommand)) {
        updateState(result.state);
        return;
      }
      updateState(evaluatePreview(result.state, result.previewCommand, runtime));
      return;
    }
    previewedCommandRef.current = null;
    updateState(result.state);
  }

  function commitDrag(
    commit: { command: Command; shapeId: number },
    selectShapeId: number | null,
    runtime: PointerRuntime,
  ): void {
    const session = runtime.getSession();
    if (session === null) {
      return;
    }
    if (selectShapeId !== null) {
      runtime.setSelectedShapeId(selectShapeId);
    }
    if (!runtime.runUserMutation()) {
      return;
    }
    let result;
    try {
      result = session.perform(commit.command);
    } catch (error) {
      runtime.showSessionActionError(error);
      return;
    }
    if (result.kind === "invalid") {
      runtime.showSessionActionError(result.reason);
      return;
    }
    if (result.kind === "noop") {
      return;
    }
    runtime.settleRecordedStep(session, result.affected, "keep");
  }

  function commitCreation(command: Command, ensureVisible: boolean, runtime: PointerRuntime): void {
    const session = runtime.getSession();
    if (session === null || !runtime.runUserMutation()) {
      return;
    }
    let result;
    try {
      result = session.perform(command);
    } catch (error) {
      runtime.showSessionActionError(error);
      return;
    }
    if (result.kind === "invalid") {
      runtime.showSessionActionError(result.reason);
      return;
    }
    if (result.kind === "noop") {
      return;
    }
    runtime.settleRecordedStep(session, result.affected, "follow");
    if (ensureVisible && typeof result.affected === "number") {
      try {
        runtime.ensureBoundsVisible(session.geometry().boundsOf(result.affected));
      } catch {
        // Ignore geometry inspection failures on a synthetic session.
      }
    }
  }

  function finishDrag(event: PointerEventLike, runtime: PointerRuntime): void {
    const state = stateRef.current;
    if (state.kind === "idle" || state.pointerId !== event.pointerId) {
      return;
    }
    const result = finishPointerInteraction(state);
    releaseCaptureFor(state, result.release);
    previewedCommandRef.current = null;
    if (result.suppressClick) {
      suppressedClickRef.current = { x: event.clientX, y: event.clientY };
    }
    updateState(IDLE_POINTER_STATE);
    if (result.creation !== null) {
      runtime.onToolChange("select");
      if (result.creation.kind === "add") {
        commitCreation(result.creation.command, result.creation.ensureVisible, runtime);
      }
      return;
    }
    if (result.commit !== null) {
      commitDrag(result.commit, result.selectShapeId, runtime);
    } else {
      if (result.selectShapeId !== null && state.kind !== "pendingMove") {
        runtime.setSelectedShapeId(result.selectShapeId);
      }
      updateIdleHover(event, runtime);
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>): void {
    const runtime = runtimeRef.current;
    clearHover();
    if (hasActivePointerDrag(stateRef.current)) {
      if (event.button === 2) {
        event.preventDefault();
        cancelInteraction(runtime);
      }
      return;
    }
    if (event.button === 2) {
      if (runtime.activeTool !== "select") {
        event.preventDefault();
        cancelInteraction(runtime);
      }
      return;
    }
    suppressedClickRef.current = null;
    const snapshot = runtime.camera.getCameraSnapshot();
    const local = stageLocalPoint(event.currentTarget, event.clientX, event.clientY);
    const point = clampPointerToStage(local ?? { x: 0, y: 0 }, snapshot.stageSize);
    const cell: Pos | null =
      local === null ? null : screenToCell(point, snapshot.camera, snapshot.metrics);
    const outcome = runtime.getOutcome();
    const ownerShapeId =
      cell === null
        ? null
        : shapeIdAtCell(outcome.owners, outcome.window, { row: cell.y, column: cell.x });
    const geometry = readGeometry(runtime.getSession());
    const start = startPointerInteraction({
      pointerId: event.pointerId,
      client: { x: event.clientX, y: event.clientY },
      point,
      cell,
      button: event.button,
      spacePressed: runtime.camera.isSpacePressed,
      mutationsLocked: runtime.mutationsLocked,
      activeTool: runtime.activeTool,
      selectedShapeId: runtime.selectedShapeId,
      selectedDescription:
        runtime.selectedShapeId === null
          ? null
          : (runtime.shapesById.get(runtime.selectedShapeId) ?? null),
      ownerShapeId,
      geometry,
      projection: snapshot,
    });
    if (start.kind === "pan" || (start.kind === "started" && start.state.kind === "idle")) {
      runtime.camera.handlePointerDown(event);
      return;
    }
    if (start.kind === "ignored") {
      return;
    }
    updateState(start.state);
    if (isDraggingPointer(start.state)) {
      tryCapture(event.currentTarget, event.pointerId);
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>): void {
    const runtime = runtimeRef.current;
    if (hasActivePointerDrag(stateRef.current)) {
      handleMove(event, runtime);
      return;
    }
    runtime.camera.handlePointerMove(event);
    updateIdleHover(event, runtime);
  }

  function onPointerLeave(): void {
    clearHover();
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>): void {
    const runtime = runtimeRef.current;
    if (hasActivePointerDrag(stateRef.current)) {
      finishDrag(event, runtime);
      return;
    }
    runtime.camera.handlePointerUp(event);
  }

  function onPointerCancel(event: ReactPointerEvent<HTMLElement>): void {
    const runtime = runtimeRef.current;
    if (hasActivePointerDrag(stateRef.current)) {
      cancelDrag();
      return;
    }
    runtime.camera.handlePointerCancel(event);
  }

  useEffect(() => {
    const onNativeMove = (event: PointerEvent): void => {
      if (hasActivePointerDrag(stateRef.current)) {
        callbacksRef.current.move(event, runtimeRef.current);
      }
    };
    const onNativeUp = (event: PointerEvent): void => {
      if (hasActivePointerDrag(stateRef.current)) {
        callbacksRef.current.finish(event, runtimeRef.current);
      }
    };
    const onNativeCancel = (): void => {
      callbacksRef.current.cancel();
    };
    const onBlur = (): void => {
      callbacksRef.current.cancelInteraction();
      callbacksRef.current.clearHover();
    };
    const onContextMenu = (event: Event): void => {
      if (hasActivePointerDrag(stateRef.current) || runtimeRef.current.activeTool !== "select") {
        event.preventDefault();
        callbacksRef.current.cancelInteraction();
      }
    };
    window.addEventListener("pointermove", onNativeMove);
    window.addEventListener("pointerup", onNativeUp);
    window.addEventListener("pointercancel", onNativeCancel);
    window.addEventListener("blur", onBlur);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("pointermove", onNativeMove);
      window.removeEventListener("pointerup", onNativeUp);
      window.removeEventListener("pointercancel", onNativeCancel);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  // Risk #6: a camera or metric change mid-drag invalidates the preview window; cancel cleanly.
  useEffect(() => {
    if (hasActivePointerDrag(stateRef.current)) {
      callbacksRef.current.cancel();
    }
    callbacksRef.current.clearHover();
  }, [
    camera.camera.panX,
    camera.camera.panY,
    camera.camera.zoomIndex,
    camera.metrics.charWidth,
    camera.metrics.lineHeight,
  ]);

  const activeTool = options.activeTool ?? "select";
  const canShowIdleHover =
    pointerState.kind === "idle" && !camera.isPanning && !camera.isSpacePressed;
  const canShowSelectHover = activeTool === "select" && canShowIdleHover;
  const canShowConnectorHover = activeTool === "connector" && canShowIdleHover && !mutationsLocked;

  useEffect(() => {
    if (!canShowConnectorHover) {
      callbacksRef.current.clearConnectorHover();
    }
    if (!canShowSelectHover) {
      callbacksRef.current.clearSelectHover();
    }
  }, [canShowConnectorHover, canShowSelectHover]);

  const hover =
    canShowSelectHover && selectHover?.outcome === options.getOutcome() ? selectHover : null;
  const connectorHover = canShowConnectorHover ? connectorHoverPreview : null;

  function consumeSuppressedClick(clientX: number, clientY: number): boolean {
    const suppressed = suppressedClickRef.current;
    if (suppressed === null) {
      return false;
    }
    suppressedClickRef.current = null;
    return suppressed.x === clientX && suppressed.y === clientY;
  }

  return {
    pointerState,
    ...pointerVisuals(options, pointerState, hover),
    connectorHover,
    cancelPointerDrag,
    cancelPointerInteraction,
    consumeSuppressedClick,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave },
  };
}
