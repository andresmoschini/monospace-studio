import { useLayoutEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { OpenSession } from "./session/diagram-session.ts";
import type { CreationTool } from "./canvas/pointer-creation.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { useConnectorEditing } from "./editing/use-connector-editing.ts";
import { useShapeEditing } from "./editing/use-shape-editing.ts";
import type { ShapeEditingBridge } from "./editing/use-shape-editing.ts";
import { useGlobalShortcuts } from "./workspace/use-global-shortcuts.ts";
import { useViewportRenderer } from "./canvas/use-viewport-renderer.ts";
import type { ViewportBridge } from "./canvas/use-viewport-renderer.ts";
import { useCanvasPointer } from "./canvas/use-canvas-pointer.ts";
import { WorkspaceShell } from "./workspace/WorkspaceShell.tsx";
import { useWorkspaceChrome } from "./workspace/use-workspace-chrome.ts";
import { useGenerationBridge } from "./generation/use-generation-bridge.ts";
import type { GenerationEditingActions } from "./generation/use-generation-bridge.ts";
import {
  removeDiagramDraft,
  resolveStartupDraft,
  useDocumentIo,
} from "./workspace/use-document-io.ts";
import { useNewDiagramDialog } from "./workspace/use-new-diagram-dialog.ts";
import { useEditTextDialog } from "./workspace/use-edit-text-dialog.ts";

export interface AppProps {
  // Test seam, not product API: tests inject a fake session factory here
  // instead of mocking the monospace-wasm package module.
  openSession?: OpenSession;
}

export default function App({ openSession = openWasmSession }: AppProps = {}): ReactElement {
  // Spec 0027: with no shared link, resolve the saved draft before the initial session opens so
  // the first paint already shows the recovered diagram, never an empty frame.
  const [startupDraft] = useState<string | null>(resolveStartupDraft);

  const [activeTool, setActiveTool] = useState<CreationTool>("select");
  const shapeBridgeRef = useRef<ShapeEditingBridge | null>(null);
  const editingActionsRef = useRef<GenerationEditingActions | null>(null);
  const viewportBridgeRef = useRef<ViewportBridge | null>(null);
  const cancelPointerRef = useRef<() => boolean>(() => false);
  const chrome = useWorkspaceChrome();
  const renderer = useViewportRenderer({
    openSession,
    startupDraft,
    showGrid: chrome.showGrid,
    viewportBridgeRef,
    onInitialRejected: removeDiagramDraft,
  });

  function showSessionActionError(error: unknown): void {
    renderer.applyOutcome({ ...renderer.getOutcome(), error: String(error) });
  }

  const activeSession = renderer.getSession();
  const hasShapes = activeSession !== null && renderer.shapesById.size > 0;
  const bridge = useGenerationBridge({
    getSession: renderer.getSession,
    replaceSession: renderer.replaceSession,
    isMounted: renderer.isMounted,
    openSession,
    getOutcome: renderer.getOutcome,
    applyOutcome: renderer.applyOutcome,
    renderCurrentWindow: renderer.renderCurrentWindow,
    renderAfterAiCandidate: renderer.renderAfterAiCandidate,
    hasShapes,
    editingActionsRef,
  });

  function selectTool(tool: CreationTool): void {
    if (tool !== "select" && (bridge.mutationsLocked || activeSession === null)) {
      return;
    }
    setActiveTool(tool);
  }

  const shapeEditing = useShapeEditing({
    runUserMutation: bridge.runUserMutation,
    getSession: renderer.getSession,
    getOutcome: renderer.getOutcome,
    renderCurrentWindow: renderer.renderCurrentWindow,
    ensureBoundsVisible: renderer.ensureBoundsVisible,
    centerOnFootprint: renderer.centerOnFootprint,
    snapBack: () => renderer.applyOutcome({ ...renderer.getOutcome() }),
    showSessionActionError,
    clearStarterReplacePending: bridge.clearStarterReplacePending,
    cancelCreationTool: () => {
      cancelPointerRef.current();
    },
    getBridge: () => shapeBridgeRef.current,
  });

  const editText = useEditTextDialog({
    runUserMutation: bridge.runUserMutation,
    getSession: renderer.getSession,
    selectedShapeId: shapeEditing.selectedShapeId,
    findShape: shapeEditing.findShape,
    settleRecordedStep: shapeEditing.settleRecordedStep,
  });

  const connectorEditing = useConnectorEditing({
    runUserMutation: bridge.runUserMutation,
    getSession: renderer.getSession,
    selectedShapeId: shapeEditing.selectedShapeId,
    getOutcome: renderer.getOutcome,
    findShape: shapeEditing.findShape,
    settleRecordedStep: shapeEditing.settleRecordedStep,
    showSessionActionError,
    snapBack: () => renderer.applyOutcome({ ...renderer.getOutcome() }),
  });

  const pointer = useCanvasPointer({
    camera: renderer.camera,
    stageRef: renderer.stageRef,
    getSession: renderer.getSession,
    getOutcome: renderer.getOutcome,
    selectedShapeId: shapeEditing.selectedShapeId,
    shapesById: renderer.shapesById,
    setSelectedShapeId: shapeEditing.setSelectedShapeId,
    runUserMutation: bridge.runUserMutation,
    settleRecordedStep: shapeEditing.settleRecordedStep,
    showSessionActionError,
    mutationsLocked: bridge.mutationsLocked,
    pickModeActive: connectorEditing.activeEndpointPick !== null,
    activeTool,
    onToolChange: selectTool,
    ensureBoundsVisible: renderer.ensureBoundsVisible,
  });

  const newDiagram = useNewDiagramDialog({
    runUserMutation: bridge.runUserMutation,
    hasShapes: renderer.shapesById.size > 0,
    startNewDiagram: () => documentIo.startNewDiagram(),
  });

  const documentIo = useDocumentIo({
    openSession,
    getSession: renderer.getSession,
    isMounted: renderer.isMounted,
    runUserMutation: bridge.runUserMutation,
    replaceSessionAndClearSelection: bridge.replaceSessionAndClearSelection,
    getLastError: () => renderer.getOutcome().error,
    setError: renderer.setError,
    clearGenerationState: bridge.generation.clearGenerationState,
    onCloseNewDiagramModal: () => {
      if (newDiagram.open) {
        newDiagram.closeNewDiagramModal(false);
      }
    },
  });

  useLayoutEffect(() => {
    viewportBridgeRef.current = {
      isModalOpen: newDiagram.open || editText.editingShapeId !== null,
      onCellPress: shapeEditing.handleCellPress,
    };
  });

  useLayoutEffect(() => {
    cancelPointerRef.current = pointer.cancelPointerInteraction;
    editingActionsRef.current = {
      setSelectedShapeId: shapeEditing.setSelectedShapeId,
      resetTextEditor: editText.resetTextEditor,
      cancelEndpointPickMode: connectorEditing.cancelEndpointPickMode,
      cancelPointerInteraction: pointer.cancelPointerInteraction,
    };
  });

  useLayoutEffect(() => {
    shapeBridgeRef.current = {
      resetTextEditor: editText.resetTextEditor,
      openTextEditorForBox: editText.openTextEditorForBox,
      clearTelemetryBadge: bridge.generation.clearTelemetryBadge,
      clearGenerationState: bridge.generation.clearGenerationState,
      endpointPick: connectorEditing.endpointPick,
      activeEndpointPick: connectorEditing.activeEndpointPick,
      cancelEndpointPickMode: connectorEditing.cancelEndpointPickMode,
      handleEndpointPick: connectorEditing.handleEndpointPick,
    };
  });

  const selectedShape =
    shapeEditing.selectedShapeId === null
      ? null
      : (renderer.shapesById.get(shapeEditing.selectedShapeId) ?? null);
  useGlobalShortcuts({
    newDiagramModalOpen: newDiagram.open,
    newDiagramDialog: () => newDiagram.dialogRef.current,
    handleCancelNewDiagram: newDiagram.handleCancelNewDiagram,
    editingShapeId: editText.editingShapeId,
    handleCancelTextEdit: editText.handleCancelTextEdit,
    activeTool,
    onToolChange: selectTool,
    hasActiveSession: activeSession !== null,
    handleCreateCenteredShape: (tool) => {
      if (shapeEditing.handleCreateCenteredShape(tool)) {
        selectTool("select");
      }
    },
    activeEndpointPick: connectorEditing.activeEndpointPick,
    cancelEndpointPickMode: connectorEditing.cancelEndpointPickMode,
    cancelPointerDrag: pointer.cancelPointerDrag,
    roadmapOpen: chrome.roadmapOpen,
    closeRoadmap: () => chrome.setRoadmapOpen(false),
    selectedShapeId: shapeEditing.selectedShapeId,
    setSelectedShapeId: shapeEditing.setSelectedShapeId,
    runUserMutation: bridge.runUserMutation,
    getSession: renderer.getSession,
    findShape: shapeEditing.findShape,
    editTextDisabled: selectedShape?.kind !== "box",
    rotateLineDisabled: selectedShape?.kind !== "line",
    handleResizeShape: shapeEditing.handleResizeShape,
    handleMoveShape: shapeEditing.handleMoveShape,
    handleDeleteShape: shapeEditing.handleDeleteShape,
    handleEditText: editText.handleEditText,
    handleRotateLine: shapeEditing.handleRotateLine,
    handleZOrder: shapeEditing.handleZOrder,
    handleHistoryStep: shapeEditing.handleHistoryStep,
  });

  function consumeSuppressedClick(clientX: number, clientY: number): boolean {
    return (
      pointer.consumeSuppressedClick(clientX, clientY) ||
      renderer.camera.consumeSuppressedClick(clientX, clientY)
    );
  }

  return (
    <WorkspaceShell
      view={{
        shapesById: renderer.shapesById,
        selectedShapeId: shapeEditing.selectedShapeId,
        activeSession,
        outcome: renderer.outcome,
        generationMode: bridge.effectiveGenerationMode,
        isGenerating: bridge.generation.isGenerating,
      }}
      viewport={{
        viewportRef: renderer.viewportRef,
        stageRef: renderer.stageRef,
        probeRef: renderer.probeRef,
        showGrid: chrome.showGrid,
        camera: renderer.camera,
        onCenterView: renderer.centerView,
        preview: pointer.activePreview,
        pointerState: pointer.pointerState,
        overlayGeometry: pointer.effectiveGeometry,
        onPointerDown: pointer.handlers.onPointerDown,
        onPointerMove: pointer.handlers.onPointerMove,
        onPointerUp: pointer.handlers.onPointerUp,
        onPointerCancel: pointer.handlers.onPointerCancel,
        consumeSuppressedClick,
      }}
      activeTool={activeTool}
      onSelectTool={selectTool}
      chrome={chrome}
      shapeEditing={shapeEditing}
      connectorEditing={connectorEditing}
      editText={editText}
      newDiagram={{
        ...newDiagram,
        handleNewDiagramClick: () => {
          cancelPointerRef.current();
          newDiagram.handleNewDiagramClick();
        },
      }}
      documentIo={documentIo}
      generation={bridge.generation}
      bridge={bridge}
    />
  );
}
