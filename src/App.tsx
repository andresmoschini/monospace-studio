import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import type { OpenSession } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { removeDiagramDraft } from "./session/diagram-storage.ts";
import { useConnectorEditing } from "./editing/use-connector-editing.ts";
import { useShapeEditing } from "./editing/use-shape-editing.ts";
import { useGlobalShortcuts } from "./workspace/use-global-shortcuts.ts";
import type { ShapeEditingBridge } from "./editing/use-shape-editing.ts";
import { useViewportRenderer } from "./canvas/use-viewport-renderer.ts";
import { ZOOM_LEVELS } from "./config.ts";
import { isMobileViewport } from "./ui/media.ts";
import { StatusBar } from "./workspace/StatusBar.tsx";
import { TopBar } from "./workspace/TopBar.tsx";
import { useTimedFeedback } from "./ui/use-timed-feedback.ts";
import { PromptBar } from "./workspace/PromptBar.tsx";
import { useGenerationBridge } from "./generation/use-generation-bridge.ts";
import type { GenerationEditingActions } from "./generation/use-generation-bridge.ts";
import { resolveStartupDraft, useDocumentIo } from "./workspace/use-document-io.ts";
import { CanvasViewport } from "./canvas/CanvasViewport.tsx";
import { RoadmapDrawer } from "./workspace/RoadmapDrawer.tsx";
import { Toolbar } from "./workspace/Toolbar.tsx";
import { NewDiagramDialog } from "./workspace/NewDiagramDialog.tsx";
import { useNewDiagramDialog } from "./workspace/use-new-diagram-dialog.ts";
import { EditTextDialog } from "./workspace/EditTextDialog.tsx";
import { useEditTextDialog } from "./workspace/use-edit-text-dialog.ts";
import {
  deriveOwnersSummary,
  derivePickModeBanner,
  deriveSelectionFlags,
  deriveViewportDisplay,
  readHistoryAvailability,
} from "./workspace/workspace-view-model.ts";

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
  const editingActionsRef = useRef<GenerationEditingActions | null>(null);

  const zoomPercent = ZOOM_LEVELS[zoomIndex] ?? 100;
  const zoomScale = zoomPercent / 100;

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

  const activeSession = getSession();
  const hasShapes = activeSession !== null && shapesById.size > 0;

  const {
    mutationsLocked,
    effectiveGenerationMode,
    generationProfile,
    setGenerationProfile,
    runUserMutation,
    handleGenerationModeChange,
    clearStarterReplacePending,
    handleStarterReplace,
    replaceSessionAndClearSelection,
    handlePromptSubmit,
    generation,
  } = useGenerationBridge({
    getSession,
    replaceSession: replaceDiagramSession,
    isMounted,
    openSession,
    getOutcome,
    applyOutcome,
    renderCurrentWindow,
    windowSizeForFootprint,
    currentOriginForAutoScroll,
    setPendingAdoptionOrigin,
    hasShapes,
    editingActionsRef,
  });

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
    clearStarterReplacePending,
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

  useLayoutEffect(() => {
    editingActionsRef.current = {
      setSelectedShapeId,
      resetTextEditor,
      cancelConnectorPickMode,
      cancelEndpointPickMode,
    };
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
  const display = deriveViewportDisplay(outcome);
  const flags = deriveSelectionFlags({
    shapesById,
    selectedShapeId,
    activeSession,
    outcome,
    generationMode: effectiveGenerationMode,
    isGenerating: generation.isGenerating,
  });
  const { canUndo, canRedo } = readHistoryAvailability(activeSession);
  const ownersSummary = deriveOwnersSummary(outcome, display.renderedWindow);
  const pickModeBanner = derivePickModeBanner({
    addConnectorMode,
    connectorSourceId,
    activeEndpointPick,
  });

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
    editTextDisabled: flags.editTextDisabled,
    rotateLineDisabled: flags.rotateLineDisabled,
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
            copyDisabled={flags.copyDisabled}
            onCopyDiagram={documentIo.handleCopyDiagram}
            zoomPercent={zoomPercent}
            onCycleZoom={handleCycleZoom}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((visible) => !visible)}
            selectedShapeId={selectedShapeId}
            selectedShape={flags.selectedShape}
            strokeDisabled={flags.strokeDisabled}
            onStrokeChange={handleStrokeChange}
            attachableTargetIds={flags.attachableTargetIds}
            endpointPick={activeEndpointPick}
            onToggleEndpointPick={handleToggleEndpointPick}
            onConnectorAnchorChange={handleConnectorAnchorChange}
            onConnectorMakeFreePoint={handleConnectorMakeFreePoint}
            onConnectorExitChange={handleConnectorExitChange}
            onConnectorMoveEndpoint={handleConnectorMoveEndpoint}
            onConnectorResetEndpoint={handleConnectorResetEndpoint}
            onConnectorTerminalChange={handleConnectorTerminalChange}
            onConnectorSwapEnds={handleConnectorSwapEnds}
            deleteDisabled={flags.deleteDisabled}
            editTextDisabled={flags.editTextDisabled}
            rotateLineDisabled={flags.rotateLineDisabled}
            addBoxDisabled={flags.addBoxDisabled}
            addLineDisabled={flags.addLineDisabled}
            addConnectorDisabled={flags.addConnectorDisabled}
            addConnectorActive={addConnectorMode}
            duplicateDisabled={flags.duplicateDisabled}
            canUndo={canUndo}
            canRedo={canRedo}
            clearDisabled={flags.clearDisabled}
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
              mode={flags.effectiveGenerationMode}
              profile={generationProfile}
              hasShapes={flags.hasShapes}
              onPromptChange={generation.setPrompt}
              onModeChange={handleGenerationModeChange}
              onStarterReplace={handleStarterReplace}
              onProfileChange={setGenerationProfile}
              onSubmit={(event) => {
                void handlePromptSubmit(event);
              }}
            />

            {pickModeBanner !== null ? (
              <p className="connector-status" role="status">
                {pickModeBanner}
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
              renderedWindow={display.renderedWindow}
              originX={display.originX}
              originY={display.originY}
              contentMinX={display.contentMinX}
              contentMinY={display.contentMinY}
              scrollableSizePx={outcome.scrollableSizePx}
              rulerWidth={outcome.rulerWidth}
              charWidth={display.charWidth}
              lineHeight={display.lineHeight}
              columnRuler={display.columnRuler}
              rowRuler={display.rowRuler}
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
          rowCount={display.rowCount}
          colCount={display.colCount}
          originX={display.originX}
          originY={display.originY}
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
