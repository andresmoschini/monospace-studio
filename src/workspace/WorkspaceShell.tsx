import type { ComponentProps, CSSProperties, FormEvent, ReactElement } from "react";
import { gridBackgroundStyleForCamera } from "../canvas/camera.ts";
import type { CanvasCamera } from "../canvas/use-canvas-camera.ts";
import { TopBar } from "./TopBar.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { PromptBar } from "./PromptBar.tsx";
import { CanvasViewport } from "../canvas/CanvasViewport.tsx";
import { RoadmapDrawer } from "./RoadmapDrawer.tsx";
import { EditTextDialog } from "./EditTextDialog.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { NewDiagramDialog } from "./NewDiagramDialog.tsx";
import {
  deriveOwnersSummary,
  derivePickModeBanner,
  deriveSelectionFlags,
  deriveViewportDisplay,
  readHistoryAvailability,
} from "./workspace-view-model.ts";
import type { SelectionFlagsInput } from "./workspace-view-model.ts";

type ToolbarProps = ComponentProps<typeof Toolbar>;
type CanvasViewportProps = ComponentProps<typeof CanvasViewport>;
type EditTextDialogProps = ComponentProps<typeof EditTextDialog>;
type NewDiagramDialogProps = ComponentProps<typeof NewDiagramDialog>;
type PromptBarProps = ComponentProps<typeof PromptBar>;

export interface WorkspaceShellChrome {
  roadmapOpen: boolean;
  showGrid: boolean;
  highlightFeedback: { value: "next" | "later" | null };
  setRoadmapOpen: (value: boolean | ((current: boolean) => boolean)) => void;
  setShowGrid: (value: boolean | ((current: boolean) => boolean)) => void;
  handleGhostToolClick: (horizon: "next" | "later") => void;
}

export interface WorkspaceShapeEditing {
  handleCellPress: CanvasViewportProps["onCellPress"];
  handleCellDoubleClick: CanvasViewportProps["onCellDoubleClick"];
  handleMoveShape: ToolbarProps["onMove"];
  handleResizeShape: ToolbarProps["onResize"];
  handleZOrder: ToolbarProps["onZOrder"];
  handleStrokeChange: ToolbarProps["onStrokeChange"];
  handleDeleteShape: ToolbarProps["onDelete"];
  handleAddBox: ToolbarProps["onAddBox"];
  handleAddLine: ToolbarProps["onAddLine"];
  handleRotateLine: ToolbarProps["onRotateLine"];
  handleDuplicate: ToolbarProps["onDuplicate"];
  handleHistoryStep: (kind: "undo" | "redo") => void;
  handleClear: ToolbarProps["onClear"];
}

export interface WorkspaceConnectorEditing {
  addConnectorMode: boolean;
  connectorSourceId: number | null;
  activeEndpointPick: ToolbarProps["endpointPick"];
  handleToggleAddConnector: ToolbarProps["onAddConnector"];
  handleToggleEndpointPick: ToolbarProps["onToggleEndpointPick"];
  handleConnectorAnchorChange: ToolbarProps["onConnectorAnchorChange"];
  handleConnectorMakeFreePoint: ToolbarProps["onConnectorMakeFreePoint"];
  handleConnectorExitChange: ToolbarProps["onConnectorExitChange"];
  handleConnectorMoveEndpoint: ToolbarProps["onConnectorMoveEndpoint"];
  handleConnectorResetEndpoint: ToolbarProps["onConnectorResetEndpoint"];
  handleConnectorTerminalChange: ToolbarProps["onConnectorTerminalChange"];
  handleConnectorSwapEnds: ToolbarProps["onConnectorSwapEnds"];
}

export interface WorkspaceEditText {
  editingShapeId: number | null;
  editingText: string;
  editingError: string | null;
  textEditorRef: EditTextDialogProps["textEditorRef"];
  setEditingText: EditTextDialogProps["onTextChange"];
  handleEditText: () => void;
  handleTextEditorKeyDown: EditTextDialogProps["onKeyDown"];
  handleSaveTextEdit: EditTextDialogProps["onSave"];
  handleCancelTextEdit: EditTextDialogProps["onCancel"];
}

export interface WorkspaceNewDiagram {
  open: boolean;
  cancelRef: NewDiagramDialogProps["cancelRef"];
  dialogRef: NewDiagramDialogProps["dialogRef"];
  handleNewDiagramClick: () => void;
  handleCancelNewDiagram: NewDiagramDialogProps["onCancel"];
  handleConfirmNewDiagram: NewDiagramDialogProps["onConfirm"];
}

export interface WorkspaceDocumentIo {
  shareCopied: boolean;
  diagramCopied: boolean;
  handleShare: () => Promise<void>;
  handleCopyDiagram: () => void;
  handleOpenFile: (file: File) => Promise<void>;
  handleSaveJson: () => void;
  handleSaveText: () => void;
}

export interface WorkspaceGeneration {
  prompt: string;
  isGenerating: boolean;
  generationError: string | null;
  telemetry: PromptBarProps["telemetry"];
  setPrompt: PromptBarProps["onPromptChange"];
}

export interface WorkspaceBridge {
  mutationsLocked: boolean;
  generationProfile: PromptBarProps["profile"];
  setGenerationProfile: PromptBarProps["onProfileChange"];
  handleGenerationModeChange: PromptBarProps["onModeChange"];
  handleStarterReplace: () => void;
  handlePromptSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}

export interface WorkspaceViewport {
  viewportRef: CanvasViewportProps["viewportRef"];
  stageRef: CanvasViewportProps["stageRef"];
  probeRef: CanvasViewportProps["probeRef"];
  showGrid: boolean;
  camera: CanvasCamera;
  onCenterView: () => void;
  preview: {
    picture: { text: string; owners: (number | null)[][] };
  } | null;
  pointerState: CanvasViewportProps["pointerState"];
  overlayGeometry: CanvasViewportProps["overlayGeometry"];
  onPointerDown: CanvasViewportProps["onPointerDown"];
  onPointerMove: CanvasViewportProps["onPointerMove"];
  onPointerUp: CanvasViewportProps["onPointerUp"];
  onPointerCancel: CanvasViewportProps["onPointerCancel"];
  consumeSuppressedClick: CanvasViewportProps["consumeSuppressedClick"];
}

export interface WorkspaceShellProps {
  view: SelectionFlagsInput;
  viewport: WorkspaceViewport;
  chrome: WorkspaceShellChrome;
  shapeEditing: WorkspaceShapeEditing;
  connectorEditing: WorkspaceConnectorEditing;
  editText: WorkspaceEditText;
  newDiagram: WorkspaceNewDiagram;
  documentIo: WorkspaceDocumentIo;
  generation: WorkspaceGeneration;
  bridge: WorkspaceBridge;
}

export function WorkspaceShell(props: WorkspaceShellProps): ReactElement {
  const { view, viewport, chrome, shapeEditing, connectorEditing, editText, newDiagram } = props;
  const { documentIo, generation, bridge } = props;
  const outcome = view.outcome;
  const camera = viewport.camera;
  const display = deriveViewportDisplay(outcome);
  const flags = deriveSelectionFlags(view);
  const { canUndo, canRedo } = readHistoryAvailability(view.activeSession);
  const ownersSummary = deriveOwnersSummary(outcome, display.renderedWindow);
  const preview = viewport.preview;
  const pictureText = preview?.picture.text ?? outcome.picture?.text ?? null;
  const owners = preview?.picture.owners ?? outcome.owners;
  const banner = derivePickModeBanner({
    addConnectorMode: connectorEditing.addConnectorMode,
    connectorSourceId: connectorEditing.connectorSourceId,
    activeEndpointPick: connectorEditing.activeEndpointPick,
  });
  const canvasStyle = { "--zoom": String(camera.zoomScale) } as CSSProperties;
  const gridBackgroundStyle = gridBackgroundStyleForCamera(camera.camera, camera.metrics);

  return (
    <>
      <div className="studio-shell" inert={newDiagram.open ? true : undefined}>
        <TopBar
          hasError={outcome.error !== null}
          roadmapOpen={chrome.roadmapOpen}
          shareCopied={documentIo.shareCopied}
          shareDisabled={view.activeSession === null}
          onToggleRoadmap={() => chrome.setRoadmapOpen((open) => !open)}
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
            zoomPercent={camera.zoomPercent}
            canZoomOut={camera.canZoomOut}
            canZoomIn={camera.canZoomIn}
            onZoomOut={camera.zoomOut}
            onResetZoom={camera.resetZoom}
            onZoomIn={camera.zoomIn}
            onCenterView={viewport.onCenterView}
            showGrid={chrome.showGrid}
            onToggleGrid={() => chrome.setShowGrid((visible) => !visible)}
            selectedShapeId={view.selectedShapeId}
            selectedShape={flags.selectedShape}
            strokeDisabled={flags.strokeDisabled}
            onStrokeChange={shapeEditing.handleStrokeChange}
            attachableTargetIds={flags.attachableTargetIds}
            endpointPick={connectorEditing.activeEndpointPick}
            onToggleEndpointPick={connectorEditing.handleToggleEndpointPick}
            onConnectorAnchorChange={connectorEditing.handleConnectorAnchorChange}
            onConnectorMakeFreePoint={connectorEditing.handleConnectorMakeFreePoint}
            onConnectorExitChange={connectorEditing.handleConnectorExitChange}
            onConnectorMoveEndpoint={connectorEditing.handleConnectorMoveEndpoint}
            onConnectorResetEndpoint={connectorEditing.handleConnectorResetEndpoint}
            onConnectorTerminalChange={connectorEditing.handleConnectorTerminalChange}
            onConnectorSwapEnds={connectorEditing.handleConnectorSwapEnds}
            deleteDisabled={flags.deleteDisabled}
            editTextDisabled={flags.editTextDisabled}
            rotateLineDisabled={flags.rotateLineDisabled}
            addBoxDisabled={flags.addBoxDisabled}
            addLineDisabled={flags.addLineDisabled}
            addConnectorDisabled={flags.addConnectorDisabled}
            addConnectorActive={connectorEditing.addConnectorMode}
            duplicateDisabled={flags.duplicateDisabled}
            canUndo={canUndo}
            canRedo={canRedo}
            clearDisabled={flags.clearDisabled}
            onMove={shapeEditing.handleMoveShape}
            onResize={shapeEditing.handleResizeShape}
            onDelete={shapeEditing.handleDeleteShape}
            onEditText={editText.handleEditText}
            onAddBox={shapeEditing.handleAddBox}
            onAddLine={shapeEditing.handleAddLine}
            onRotateLine={shapeEditing.handleRotateLine}
            onAddConnector={connectorEditing.handleToggleAddConnector}
            onDuplicate={shapeEditing.handleDuplicate}
            onZOrder={shapeEditing.handleZOrder}
            onUndo={() => shapeEditing.handleHistoryStep("undo")}
            onRedo={() => shapeEditing.handleHistoryStep("redo")}
            onClear={shapeEditing.handleClear}
            mutationsLocked={bridge.mutationsLocked}
            onNewDiagram={newDiagram.handleNewDiagramClick}
            onOpenFile={(file) => {
              void documentIo.handleOpenFile(file);
            }}
            onSaveJson={documentIo.handleSaveJson}
            onSaveText={documentIo.handleSaveText}
            onGhostToolClick={chrome.handleGhostToolClick}
          />
          <div className="canvas-column">
            <PromptBar
              prompt={generation.prompt}
              isGenerating={generation.isGenerating}
              generationError={generation.generationError}
              telemetry={generation.telemetry}
              mode={flags.effectiveGenerationMode}
              profile={bridge.generationProfile}
              hasShapes={flags.hasShapes}
              onPromptChange={generation.setPrompt}
              onModeChange={bridge.handleGenerationModeChange}
              onStarterReplace={bridge.handleStarterReplace}
              onProfileChange={bridge.setGenerationProfile}
              onSubmit={(event) => {
                void bridge.handlePromptSubmit(event);
              }}
            />
            {banner !== null ? (
              <p className="connector-status" role="status">
                {banner}
              </p>
            ) : null}
            <CanvasViewport
              viewportRef={viewport.viewportRef}
              stageRef={viewport.stageRef}
              probeRef={viewport.probeRef}
              showGrid={viewport.showGrid}
              canvasStyle={canvasStyle}
              gridBackgroundStyle={gridBackgroundStyle}
              error={outcome.error}
              pictureText={pictureText}
              owners={owners}
              selectedShapeId={view.selectedShapeId}
              pointerState={viewport.pointerState}
              overlayGeometry={viewport.overlayGeometry}
              overlayCamera={camera.camera}
              overlayMetrics={camera.metrics}
              overlayStageSize={camera.stageSize}
              renderedWindow={display.renderedWindow}
              originX={display.originX}
              originY={display.originY}
              offsetPx={camera.offsetPx}
              rulerWidth={outcome.rulerWidth}
              columnRuler={display.columnRuler}
              rowRuler={display.rowRuler}
              isPanning={camera.isPanning}
              isSpacePressed={camera.isSpacePressed}
              projectClientPoint={camera.projectClientPoint}
              consumeSuppressedClick={viewport.consumeSuppressedClick}
              onPointerDown={viewport.onPointerDown}
              onPointerMove={viewport.onPointerMove}
              onPointerUp={viewport.onPointerUp}
              onPointerCancel={viewport.onPointerCancel}
              onCellPress={shapeEditing.handleCellPress}
              onCellDoubleClick={shapeEditing.handleCellDoubleClick}
            />
          </div>
          <RoadmapDrawer
            open={chrome.roadmapOpen}
            highlightedHorizon={chrome.highlightFeedback.value}
            onClose={() => chrome.setRoadmapOpen(false)}
          />
        </div>
        <EditTextDialog
          open={editText.editingShapeId !== null}
          text={editText.editingText}
          error={editText.editingError}
          textEditorRef={editText.textEditorRef}
          mutationsLocked={bridge.mutationsLocked}
          onTextChange={editText.setEditingText}
          onKeyDown={editText.handleTextEditorKeyDown}
          onSave={editText.handleSaveTextEdit}
          onCancel={editText.handleCancelTextEdit}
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
        open={newDiagram.open}
        cancelRef={newDiagram.cancelRef}
        dialogRef={newDiagram.dialogRef}
        mutationsLocked={bridge.mutationsLocked}
        onCancel={newDiagram.handleCancelNewDiagram}
        onConfirm={newDiagram.handleConfirmNewDiagram}
      />
    </>
  );
}
