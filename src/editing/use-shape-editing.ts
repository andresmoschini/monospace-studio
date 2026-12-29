import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type {
  Affected,
  Bounds,
  Command,
  DescriptionShape,
  DiagramSession,
  Footprint,
  PerformResult,
  RenderedPicture,
  ShapeInput,
  WindowRect,
} from "../session/diagram-session.ts";
import { persistSessionDraft } from "../session/diagram-storage.ts";
import { clearDiagramHash } from "../share/diagram-hash.ts";
import { shapeIdAtCell } from "../canvas/selection.ts";
import {
  buildAnchoredBox,
  buildCenteredBox,
  buildCenteredLine,
  buildDuplicateShape,
  canDuplicateShape,
} from "./create-shape.ts";
import { buildResizeCommand } from "./resize-shape.ts";
import type { ResizeDelta } from "./resize-shape.ts";
import { buildZOrderCommand } from "./z-order.ts";
import type { ZOrderAction } from "./z-order.ts";
import type { ActiveEndpointPick } from "./connector-endpoint.ts";
import { reconcileAddConnectorMode, reconcileEndpointPick } from "./pick-mode.ts";
import type { EndpointPickTarget } from "./pick-mode.ts";
import type { MoveBy } from "../workspace/Toolbar.tsx";

interface ShapeOutcome {
  owners: RenderedPicture["owners"];
  window: WindowRect | null;
}

export interface ShapeEditingBridge {
  resetTextEditor: () => void;
  openTextEditorForBox: (shape: DescriptionShape) => void;
  clearTelemetryBadge: () => void;
  clearGenerationState: () => void;
  addConnectorMode: boolean;
  endpointPick: EndpointPickTarget | null;
  connectorSourceId: number | null;
  setConnectorSourceId: Dispatch<SetStateAction<number | null>>;
  activeEndpointPick: ActiveEndpointPick | null;
  cancelConnectorPickMode: () => void;
  cancelEndpointPickMode: () => void;
  handleConnectorPick: (cell: { row: number; column: number }) => void;
  handleEndpointPick: (cell: { row: number; column: number }) => void;
}

export interface ShapeEditingOptions {
  runUserMutation: (action?: () => void) => boolean;
  getSession: () => DiagramSession | null;
  getOutcome: () => ShapeOutcome;
  renderCurrentWindow: (session: DiagramSession, options: { source: "session" }) => boolean;
  ensureBoundsVisible: (bounds: Bounds | null) => void;
  centerOnFootprint: (footprint: Footprint | null) => void;
  snapBack: () => void;
  showSessionActionError: (error: unknown) => void;
  clearStarterReplacePending: () => void;
  getBridge: () => ShapeEditingBridge | null;
}

export interface ShapeEditingState {
  selectedShapeId: number | null;
  setSelectedShapeId: Dispatch<SetStateAction<number | null>>;
  handleCellPress: (cell: { row: number; column: number }) => void;
  settleRecordedStep: (
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ) => boolean;
  findShape: (session: DiagramSession, id: number) => DescriptionShape | null;
  performAddShape: (session: DiagramSession, shape: ShapeInput) => boolean;
  handleMoveShape: (by: MoveBy) => void;
  handleResizeShape: (by: ResizeDelta) => void;
  handleZOrder: (action: ZOrderAction) => void;
  handleStrokeChange: (stroke: string) => void;
  handleDeleteShape: () => void;
  handleCellDoubleClick: (cell: { row: number; column: number }) => void;
  handleAddBox: () => void;
  handleAddLine: () => void;
  handleRotateLine: () => void;
  handleDuplicate: () => void;
  handleHistoryStep: (kind: "undo" | "redo") => void;
  handleClear: () => void;
}

// Selection and recorded shape mutations: move, resize, Z-order, stroke, delete, add/rotate/
// duplicate and undo/redo/clear. Callbacks owned by later hooks (edit text, connectors, the
// generation funnel) arrive through a latest-ref bridge populated after commit.
export function useShapeEditing(options: ShapeEditingOptions): ShapeEditingState {
  const {
    runUserMutation,
    getSession,
    getOutcome,
    renderCurrentWindow,
    ensureBoundsVisible,
    centerOnFootprint,
    snapBack,
    showSessionActionError,
    clearStarterReplacePending,
    getBridge,
  } = options;
  const [selectedShapeId, setSelectedShapeId] = useState<number | null>(null);

  // Spec 0008 selection: the press arrives in absolute window coordinates and
  // the lookup reads the owners of the current rendered window.
  function handleCellPress(cell: { row: number; column: number }): void {
    const bridge = getBridge();
    if (bridge === null) {
      return;
    }
    if (bridge.addConnectorMode) {
      bridge.handleConnectorPick(cell);
      return;
    }
    if (bridge.activeEndpointPick !== null) {
      bridge.handleEndpointPick(cell);
      return;
    }
    const current = getOutcome();
    setSelectedShapeId(shapeIdAtCell(current.owners, current.window, cell));
  }

  // Shared tail of every recorded session mutation: re-render the session into
  // the current window (origin and scroll preserved), clear the generation
  // badge, and settle the selection. `"whole"` names no single shape, so the
  // selection clears; `"follow"` looks up a returned shape id, while `"keep"`
  // leaves the current selection alone.
  function describeShapesSafe(session: DiagramSession): readonly DescriptionShape[] | null {
    try {
      return session.describe().shapes;
    } catch {
      return null;
    }
  }

  function settleRecordedStep(
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ): boolean {
    const bridge = getBridge();
    if (bridge === null) {
      return false;
    }
    if (!renderCurrentWindow(session, { source: "session" })) {
      return false;
    }
    persistSessionDraft(session);
    clearDiagramHash();
    bridge.clearTelemetryBadge();
    if (bridge.addConnectorMode) {
      const action = reconcileAddConnectorMode(
        describeShapesSafe(session),
        bridge.connectorSourceId,
      );
      if (action === "cancel") {
        bridge.cancelConnectorPickMode();
      } else if (action === "clearSource") {
        bridge.setConnectorSourceId(null);
      }
    }
    if (
      bridge.endpointPick !== null &&
      reconcileEndpointPick(bridge.endpointPick, touched, selection, () =>
        describeShapesSafe(session),
      )
    ) {
      bridge.cancelEndpointPickMode();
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

  function runStandardMutation(session: DiagramSession, command: Command): Affected | null {
    let result: PerformResult;
    try {
      result = session.perform(command);
    } catch (error) {
      showSessionActionError(error);
      return null;
    }
    if (result.kind === "invalid") {
      showSessionActionError(result.reason);
      return null;
    }
    if (result.kind === "noop") {
      return null;
    }
    return result.affected;
  }

  function ensureShapeVisible(session: DiagramSession, id: number | "whole"): void {
    if (typeof id !== "number") {
      return;
    }
    try {
      ensureBoundsVisible(session.geometry().boundsOf(id));
    } catch {
      // Ignore if geometry inspection fails on a synthetic session.
    }
  }

  // A recorded move re-renders the same session and pans minimally if the moved shape leaves
  // the visible stage (`0042-A7`). A `noop` return changed nothing.
  function handleMoveShape(by: MoveBy): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const touched = runStandardMutation(session, { kind: "move", id: selectedShapeId, by });
    if (touched === null) {
      return;
    }
    if (settleRecordedStep(session, touched, "keep")) {
      ensureShapeVisible(session, selectedShapeId);
    }
  }

  // A recorded resize re-renders the same session and pans minimally if the resized shape
  // extends past the visible stage (`0042-A7`). A `noop` return changed nothing.
  function handleResizeShape(by: ResizeDelta): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const touched = runStandardMutation(session, buildResizeCommand(selectedShapeId, by));
    if (touched === null) {
      return;
    }
    if (settleRecordedStep(session, touched, "keep")) {
      ensureShapeVisible(session, selectedShapeId);
    }
  }

  // A recorded Z-order step re-renders the current window (origin and scroll
  // preserved), clears the telemetry badge, and keeps the shape selected.
  // Boundary `noop` responses (already at front or back) are silent no-ops.
  function handleZOrder(action: ZOrderAction): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const touched = runStandardMutation(session, buildZOrderCommand(selectedShapeId, action));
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
    let result: PerformResult;
    try {
      result = session.perform({ kind: "setStroke", id: selectedShapeId, stroke });
    } catch (error) {
      showSessionActionError(error);
      snapBack();
      return;
    }
    if (result.kind === "invalid") {
      showSessionActionError(result.reason);
      snapBack();
      return;
    }
    if (result.kind === "noop") {
      // Silent no-op: force a render so the controlled select snaps back to the session value.
      snapBack();
      return;
    }
    settleRecordedStep(session, result.affected, "keep");
  }

  function handleDeleteShape(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const touched = runStandardMutation(session, { kind: "remove", id: selectedShapeId });
    if (touched === null) {
      return;
    }
    getBridge()?.resetTextEditor();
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

  function handleCellDoubleClick(cell: { row: number; column: number }): void {
    if (!runUserMutation()) {
      return;
    }
    const bridge = getBridge();
    if (bridge === null) {
      return;
    }
    if (bridge.addConnectorMode || bridge.activeEndpointPick !== null) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const current = getOutcome();
    const shapeId = shapeIdAtCell(current.owners, current.window, cell);
    if (shapeId === null) {
      return;
    }
    const shape = findShape(session, shapeId);
    if (shape === null || shape.kind !== "box") {
      return;
    }
    setSelectedShapeId(shapeId);
    bridge.openTextEditorForBox(shape);
  }

  function performAddShape(session: DiagramSession, shape: ShapeInput): boolean {
    const touched = runStandardMutation(session, { kind: "add", shape });
    if (touched === null) {
      return false;
    }
    if (settleRecordedStep(session, touched, "follow")) {
      ensureShapeVisible(session, touched);
    }
    return true;
  }

  function handleAddBox(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const window = getOutcome().window ?? { x: 0, y: 0, width: 0, height: 0 };
    const selected = selectedShapeId === null ? null : findShape(session, selectedShapeId);
    const shape = selected?.kind === "box" ? buildAnchoredBox(selected) : buildCenteredBox(window);
    performAddShape(session, shape);
  }

  function handleAddLine(): void {
    if (!runUserMutation()) {
      return;
    }
    const bridge = getBridge();
    if (bridge === null) {
      return;
    }
    bridge.cancelConnectorPickMode();
    bridge.cancelEndpointPickMode();
    const session = getSession();
    if (session === null) {
      return;
    }
    const window = getOutcome().window ?? { x: 0, y: 0, width: 0, height: 0 };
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
    const touched = runStandardMutation(session, { kind: "rotateLine", id: selectedShapeId });
    if (touched === null) {
      return;
    }
    if (settleRecordedStep(session, touched, "keep")) {
      ensureShapeVisible(session, selectedShapeId);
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
    const bridge = getBridge();
    if (touched === null) {
      setSelectedShapeId(null);
      bridge?.resetTextEditor();
      bridge?.cancelEndpointPickMode();
      return;
    }
    bridge?.resetTextEditor();
    settleRecordedStep(session, touched, "follow");
  }

  // Clear is one recorded whole-diagram step: an `applied` answer re-renders
  // the emptied session in the current window, clears the selection, badge and
  // alert; `noop` (empty diagram), `invalid`, and throws change nothing.
  function handleClear(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null) {
      return;
    }
    const touched = runStandardMutation(session, { kind: "clear" });
    if (touched === null) {
      return;
    }
    const bridge = getBridge();
    if (bridge === null) {
      return;
    }
    bridge.resetTextEditor();
    if (settleRecordedStep(session, touched, "follow")) {
      centerOnFootprint(null);
    }
    bridge.cancelConnectorPickMode();
    bridge.cancelEndpointPickMode();
    clearStarterReplacePending();
    // A successful clear clears the generation badge and alert even when the
    // post-clear re-render fails and surfaces its own error.
    bridge.clearGenerationState();
  }

  return {
    selectedShapeId,
    setSelectedShapeId,
    handleCellPress,
    settleRecordedStep,
    findShape,
    performAddShape,
    handleMoveShape,
    handleResizeShape,
    handleZOrder,
    handleStrokeChange,
    handleDeleteShape,
    handleCellDoubleClick,
    handleAddBox,
    handleAddLine,
    handleRotateLine,
    handleDuplicate,
    handleHistoryStep,
    handleClear,
  };
}
