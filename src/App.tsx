import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import type { DescriptionShape, OpenSession } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { removeDiagramDraft } from "./session/diagram-storage.ts";
import type { GenerationMode, OccupiedRect } from "../shared/generate-contract.ts";
import { canDuplicateShape } from "./editing/create-shape.ts";
import { isAttachableTargetShape } from "./editing/connector-endpoint.ts";
import { useConnectorEditing } from "./editing/use-connector-editing.ts";
import { useShapeEditing } from "./editing/use-shape-editing.ts";
import { useGlobalShortcuts } from "./workspace/use-global-shortcuts.ts";
import type { ShapeEditingBridge } from "./editing/use-shape-editing.ts";
import { buildColumnRuler, buildRowRulerForRange } from "./canvas/rulers.ts";
import { useViewportRenderer } from "./canvas/use-viewport-renderer.ts";
import { ZOOM_LEVELS } from "./config.ts";
import { isMobileViewport } from "./ui/media.ts";
import { StatusBar } from "./workspace/StatusBar.tsx";
import { TopBar } from "./workspace/TopBar.tsx";
import { useTimedFeedback } from "./ui/use-timed-feedback.ts";
import { PromptBar } from "./workspace/PromptBar.tsx";
import { useGenerationBridge } from "./generation/use-generation-bridge.ts";
import { resolveStartupDraft, useDocumentIo } from "./workspace/use-document-io.ts";
import { CanvasViewport } from "./canvas/CanvasViewport.tsx";
import { RoadmapDrawer } from "./workspace/RoadmapDrawer.tsx";
import { Toolbar } from "./workspace/Toolbar.tsx";
import { NewDiagramDialog } from "./workspace/NewDiagramDialog.tsx";
import { useNewDiagramDialog } from "./workspace/use-new-diagram-dialog.ts";
import { EditTextDialog } from "./workspace/EditTextDialog.tsx";
import { useEditTextDialog } from "./workspace/use-edit-text-dialog.ts";

export interface AppProps {
  // Test seam, not product API: tests inject a fake session factory here
  // instead of mocking the monospace-wasm package module.
  openSession?: OpenSession;
}

export default function App({ openSession = openWasmSession }: AppProps = {}): ReactElement {
  const [roadmapOpen, setRoadmapOpen] = useState<boolean>(() => !isMobileViewport());
  const [zoomIndex, setZoomIndex] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  // Spec 0027: with no shared link, resolve the saved draft before the initial session opens so
  // the first paint already shows the recovered diagram, never an empty frame.
  const [startupDraft] = useState<string | null>(resolveStartupDraft);
  const highlightFeedback = useTimedFeedback<"next" | "later" | null>(null, null, 1800);

  const shapeBridgeRef = useRef<ShapeEditingBridge | null>(null);
  const mutationsLockedRef = useRef<boolean>(false);
  const clearStarterReplacePendingRef = useRef<() => void>(() => {});

  const zoomPercent = ZOOM_LEVELS[zoomIndex] ?? 100;
  const zoomScale = zoomPercent / 100;

  // Spec 0029: one central gate for every user-initiated mutation. The synchronous ref blocks
  // same-tick events before React re-renders; the state lives in the generation bridge.
  const runUserMutation = useCallback((action?: () => void): boolean => {
    if (mutationsLockedRef.current) {
      return false;
    }
    action?.();
    return true;
  }, []);

  const {
    viewportRef,
    probeRef,
    rulerXRef,
    rulerYRef,
    outcome,
    shapesById,
    getSession,
    replaceSession: replaceDiagramSession,
    isMounted,
    getOutcome,
    applyOutcome,
    setError,
    renderCurrentWindow,
    windowSizeForFootprint,
    currentOriginForAutoScroll,
    setPendingAdoptionOrigin,
  } = useViewportRenderer({
    openSession,
    startupDraft,
    zoomScale,
    showGrid,
    roadmapOpen,
    onInitialRejected: removeDiagramDraft,
  });

  function showSessionActionError(error: unknown): void {
    applyOutcome({ ...getOutcome(), error: String(error) });
  }

  const {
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
  } = useShapeEditing({
    runUserMutation,
    getSession,
    getOutcome,
    renderCurrentWindow: (session, options) => renderCurrentWindow(session, options),
    snapBack: () => applyOutcome({ ...getOutcome() }),
    showSessionActionError,
    clearStarterReplacePending: () => clearStarterReplacePendingRef.current(),
    getBridge: () => shapeBridgeRef.current,
  });

  const {
    editingShapeId,
    editingText,
    editingError,
    textEditorRef,
    setEditingText,
    resetTextEditor,
    openTextEditorForBox,
    handleEditText,
    handleSaveTextEdit,
    handleCancelTextEdit,
    handleTextEditorKeyDown,
  } = useEditTextDialog({
    runUserMutation,
    getSession,
    selectedShapeId,
    findShape,
    settleRecordedStep,
  });

  const {
    addConnectorMode,
    connectorSourceId,
    endpointPick,
    setConnectorSourceId,
    activeEndpointPick,
    cancelConnectorPickMode,
    cancelEndpointPickMode,
    handleConnectorAnchorChange,
    handleConnectorMakeFreePoint,
    handleConnectorExitChange,
    handleConnectorMoveEndpoint,
    handleConnectorResetEndpoint,
    handleConnectorTerminalChange,
    handleConnectorSwapEnds,
    handleToggleEndpointPick,
    handleEndpointPick,
    handleToggleAddConnector,
    handleConnectorPick,
  } = useConnectorEditing({
    runUserMutation,
    getSession,
    selectedShapeId,
    getOutcome,
    findShape,
    performAddShape,
    settleRecordedStep,
    showSessionActionError,
    snapBack: () => applyOutcome({ ...getOutcome() }),
    resyncSession: (session) => {
      renderCurrentWindow(session, { source: "session", resetOrigin: false });
    },
  });

  const {
    mutationsLocked,
    generationMode,
    generationProfile,
    setGenerationProfile,
    handleGenerationModeChange,
    clearStarterReplacePending,
    handleStarterReplace,
    replaceSessionAndClearSelection,
    generation,
  } = useGenerationBridge({
    getSession,
    replaceSession: replaceDiagramSession,
    isMounted,
    openSession,
    getOutcome,
    applyOutcome,
    setError,
    renderCurrentWindow,
    windowSizeForFootprint,
    currentOriginForAutoScroll,
    setPendingAdoptionOrigin,
    selectedShapeId,
    setSelectedShapeId,
    resetTextEditor,
    cancelConnectorPickMode,
    cancelEndpointPickMode,
    mutationsLockedRef,
  });
  useLayoutEffect(() => {
    clearStarterReplacePendingRef.current = clearStarterReplacePending;
  });

  useLayoutEffect(() => {
    shapeBridgeRef.current = {
      resetTextEditor,
      openTextEditorForBox,
      clearTelemetryBadge: generation.clearTelemetryBadge,
      clearGenerationState: generation.clearGenerationState,
      addConnectorMode,
      endpointPick,
      connectorSourceId,
      setConnectorSourceId,
      activeEndpointPick,
      cancelConnectorPickMode,
      cancelEndpointPickMode,
      handleConnectorPick,
      handleEndpointPick,
    };
  });

  const {
    open: newDiagramModalOpen,
    cancelRef: newDiagramCancelRef,
    dialogRef: newDiagramDialogRef,
    closeNewDiagramModal,
    handleNewDiagramClick,
    handleCancelNewDiagram,
    handleConfirmNewDiagram,
  } = useNewDiagramDialog({
    runUserMutation,
    hasShapes: shapesById.size > 0,
    startNewDiagram: () => documentIo.startNewDiagram(),
  });

  const documentIo = useDocumentIo({
    openSession,
    getSession,
    isMounted,
    runUserMutation,
    replaceSessionAndClearSelection,
    getLastError: () => getOutcome().error,
    setError,
    clearGenerationState: generation.clearGenerationState,
    onCloseNewDiagramModal: () => {
      if (newDiagramModalOpen) {
        closeNewDiagramModal(false);
      }
    },
  });

  function handleCycleZoom(): void {
    setZoomIndex((current) => (current + 1) % ZOOM_LEVELS.length);
  }

  function handleGhostToolClick(horizon: "next" | "later"): void {
    setRoadmapOpen(true);
    highlightFeedback.activate(horizon);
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

  useGlobalShortcuts({
    newDiagramModalOpen,
    newDiagramDialog: () => newDiagramDialogRef.current,
    handleCancelNewDiagram,
    editingShapeId,
    handleCancelTextEdit,
    addConnectorMode,
    cancelConnectorPickMode,
    activeEndpointPick,
    cancelEndpointPickMode,
    roadmapOpen,
    closeRoadmap: () => setRoadmapOpen(false),
    selectedShapeId,
    setSelectedShapeId,
    runUserMutation,
    getSession,
    findShape,
    canUndo,
    canRedo,
    editTextDisabled,
    rotateLineDisabled,
    handleResizeShape,
    handleMoveShape,
    handleDeleteShape,
    handleEditText,
    handleRotateLine,
    handleZOrder,
    handleHistoryStep,
  });

  return (
    <>
      <div className="studio-shell" inert={newDiagramModalOpen ? true : undefined}>
        <TopBar
          hasError={outcome.error !== null}
          roadmapOpen={roadmapOpen}
          shareCopied={documentIo.shareCopied}
          shareDisabled={activeSession === null}
          onToggleRoadmap={() => setRoadmapOpen((open) => !open)}
          onShare={() => {
            void documentIo.handleShare();
          }}
        />

        <div className="studio-body">
          <Toolbar
            diagramCopied={documentIo.diagramCopied}
            diagramDisabled={outcome.picture === null}
            copyDisabled={copyDisabled}
            onCopyDiagram={documentIo.handleCopyDiagram}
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
              void documentIo.handleOpenFile(file);
            }}
            onSaveJson={documentIo.handleSaveJson}
            onSaveText={documentIo.handleSaveText}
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

        <EditTextDialog
          open={editingShapeId !== null}
          text={editingText}
          error={editingError}
          textEditorRef={textEditorRef}
          mutationsLocked={mutationsLocked}
          onTextChange={setEditingText}
          onKeyDown={handleTextEditorKeyDown}
          onSave={handleSaveTextEdit}
          onCancel={handleCancelTextEdit}
        />

        <StatusBar
          ownersSummary={ownersSummary}
          rowCount={rowCount}
          colCount={colCount}
          originX={originX}
          originY={originY}
          hasError={outcome.error !== null}
        />
      </div>

      <NewDiagramDialog
        open={newDiagramModalOpen}
        cancelRef={newDiagramCancelRef}
        dialogRef={newDiagramDialogRef}
        mutationsLocked={mutationsLocked}
        onCancel={handleCancelNewDiagram}
        onConfirm={handleConfirmNewDiagram}
      />
    </>
  );
}
