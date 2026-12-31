import { useEffect, useRef } from "react";
import type { ComponentProps, CSSProperties, FormEvent, ReactElement } from "react";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import { gridBackgroundStyleForCamera } from "../canvas/camera.ts";
import type { CanvasCamera } from "../canvas/use-canvas-camera.ts";
import { Toolbar } from "./Toolbar.tsx";
import { AiPromptModal } from "./AiPromptModal.tsx";
import { AiFloatingPill } from "./AiFloatingPill.tsx";
import { CanvasViewport } from "../canvas/CanvasViewport.tsx";
import { RoadmapDrawer } from "./RoadmapDrawer.tsx";
import { EditTextDialog } from "./EditTextDialog.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { Toast } from "../ui/Toast.tsx";
import type { ToastMessage } from "../ui/Toast.tsx";
import {
  deriveSelectionFlags,
  deriveViewportDisplay,
  readHistoryAvailability,
} from "./workspace-view-model.ts";
import type { SelectionFlagsInput } from "./workspace-view-model.ts";

type ToolbarProps = ComponentProps<typeof Toolbar>;
type CanvasViewportProps = ComponentProps<typeof CanvasViewport>;
type EditTextDialogProps = ComponentProps<typeof EditTextDialog>;
type AiPromptModalProps = ComponentProps<typeof AiPromptModal>;

export interface WorkspaceShellChrome {
  roadmapOpen: boolean;
  showGrid: boolean;
  setRoadmapOpen: (value: boolean | ((current: boolean) => boolean)) => void;
  setShowGrid: (value: boolean | ((current: boolean) => boolean)) => void;
}

export interface WorkspaceShapeEditing {
  handleCellPress: CanvasViewportProps["onCellPress"];
  handleCellDoubleClick: CanvasViewportProps["onCellDoubleClick"];
  handleZOrder: ToolbarProps["onZOrder"];
  handleStrokeChange: ToolbarProps["onStrokeChange"];
  handleDeleteShape: ToolbarProps["onDelete"];
  handleDuplicate: ToolbarProps["onDuplicate"];
  handleHistoryStep: (kind: "undo" | "redo") => void;
}

export interface WorkspaceConnectorEditing {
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

export interface WorkspaceDocumentIo {
  toast: ToastMessage | null;
  handleNew: () => void;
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
  setPrompt: AiPromptModalProps["onPromptChange"];
}

export interface WorkspaceBridge {
  mutationsLocked: boolean;
  generationProfile: AiPromptModalProps["profile"];
  setGenerationProfile: AiPromptModalProps["onProfileChange"];
  handleGenerationModeChange: AiPromptModalProps["onModeChange"];
  aiModalOpen: boolean;
  openAiModal: (entry: "toolbar" | "pill") => void;
  closeAiModal: () => void;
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
  onPointerLeave: CanvasViewportProps["onPointerLeave"];
  connectorHover: CanvasViewportProps["connectorHover"];
  hoveredShapeId: CanvasViewportProps["hoveredShapeId"];
  cursor: CanvasViewportProps["cursor"];
  consumeSuppressedClick: CanvasViewportProps["consumeSuppressedClick"];
}

export interface WorkspaceShellProps {
  view: SelectionFlagsInput;
  viewport: WorkspaceViewport;
  chrome: WorkspaceShellChrome;
  shapeEditing: WorkspaceShapeEditing;
  connectorEditing: WorkspaceConnectorEditing;
  editText: WorkspaceEditText;
  documentIo: WorkspaceDocumentIo;
  generation: WorkspaceGeneration;
  bridge: WorkspaceBridge;
  activeTool: CreationTool;
  onSelectTool: (tool: CreationTool) => void;
}

export function WorkspaceShell(props: WorkspaceShellProps): ReactElement {
  const { view, viewport, chrome, shapeEditing, connectorEditing, editText } = props;
  const { documentIo, generation, bridge, activeTool, onSelectTool } = props;
  const outcome = view.outcome;
  const camera = viewport.camera;
  const display = deriveViewportDisplay(outcome);
  const flags = deriveSelectionFlags(view);
  const { canUndo, canRedo } = readHistoryAvailability(view.activeSession);
  const preview = viewport.preview;
  const pictureText = preview?.picture.text ?? outcome.picture?.text ?? null;
  const owners = preview?.picture.owners ?? outcome.owners;
  const canvasStyle = { "--zoom": String(camera.zoomScale) } as CSSProperties;
  const gridBackgroundStyle = gridBackgroundStyleForCamera(camera.camera, camera.metrics);

  const pillButtonRef = useRef<HTMLButtonElement | null>(null);
  const aiOriginRef = useRef<"toolbar" | null>(null);
  const aiPreviousFocusRef = useRef<HTMLElement | null>(null);
  const wasAiModalOpenRef = useRef(bridge.aiModalOpen);
  const pendingAiFocusRef = useRef(false);

  useEffect(() => {
    const wasOpen = wasAiModalOpenRef.current;
    wasAiModalOpenRef.current = bridge.aiModalOpen;
    if (wasOpen && !bridge.aiModalOpen) {
      pendingAiFocusRef.current = true;
    }
    if (!pendingAiFocusRef.current || bridge.mutationsLocked) {
      return;
    }
    pendingAiFocusRef.current = false;
    const origin = aiOriginRef.current;
    const previous = aiPreviousFocusRef.current;
    aiOriginRef.current = null;
    aiPreviousFocusRef.current = null;
    if (origin === "toolbar" && previous !== null && previous.isConnected) {
      previous.focus();
      return;
    }
    pillButtonRef.current?.focus();
  }, [bridge.aiModalOpen, bridge.mutationsLocked]);

  function openAiFromToolbar(): void {
    aiOriginRef.current = "toolbar";
    aiPreviousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    bridge.openAiModal("toolbar");
  }

  function openAiFromPill(): void {
    bridge.openAiModal("pill");
  }

  return (
    <>
      <div className="studio-shell">
        <div className="studio-body">
          <Toolbar
            diagramDisabled={outcome.picture === null}
            copyDisabled={flags.copyDisabled}
            onCopyDiagram={documentIo.handleCopyDiagram}
            selectedShape={flags.selectedShape}
            strokeDisabled={flags.strokeDisabled}
            onStrokeChange={shapeEditing.handleStrokeChange}
            onConnectorAnchorChange={connectorEditing.handleConnectorAnchorChange}
            onConnectorMakeFreePoint={connectorEditing.handleConnectorMakeFreePoint}
            onConnectorExitChange={connectorEditing.handleConnectorExitChange}
            onConnectorMoveEndpoint={connectorEditing.handleConnectorMoveEndpoint}
            onConnectorResetEndpoint={connectorEditing.handleConnectorResetEndpoint}
            onConnectorTerminalChange={connectorEditing.handleConnectorTerminalChange}
            onConnectorSwapEnds={connectorEditing.handleConnectorSwapEnds}
            deleteDisabled={flags.deleteDisabled}
            editTextDisabled={flags.editTextDisabled}
            activeTool={activeTool}
            creationToolsDisabled={flags.creationToolsDisabled}
            duplicateDisabled={flags.duplicateDisabled}
            canUndo={canUndo}
            canRedo={canRedo}
            onDelete={shapeEditing.handleDeleteShape}
            onEditText={editText.handleEditText}
            onSelectTool={onSelectTool}
            onDuplicate={shapeEditing.handleDuplicate}
            onZOrder={shapeEditing.handleZOrder}
            onUndo={() => shapeEditing.handleHistoryStep("undo")}
            onRedo={() => shapeEditing.handleHistoryStep("redo")}
            mutationsLocked={bridge.mutationsLocked}
            onNew={documentIo.handleNew}
            onNewFromAi={openAiFromToolbar}
            onOpenFile={(file) => {
              void documentIo.handleOpenFile(file);
            }}
            onSaveJson={documentIo.handleSaveJson}
            onSaveText={documentIo.handleSaveText}
            shareDisabled={view.activeSession === null}
            onShare={() => {
              void documentIo.handleShare();
            }}
          />
          <div className="canvas-column">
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
              selectedDescription={flags.selectedShape}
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
              onPointerLeave={viewport.onPointerLeave}
              connectorHover={viewport.connectorHover}
              hoveredShapeId={viewport.hoveredShapeId}
              cursor={viewport.cursor}
              onCellPress={shapeEditing.handleCellPress}
              onCellDoubleClick={shapeEditing.handleCellDoubleClick}
              activeTool={activeTool}
            />
            {!bridge.aiModalOpen ? (
              <AiFloatingPill
                buttonRef={pillButtonRef}
                hasShapes={flags.hasShapes}
                disabled={bridge.mutationsLocked}
                onOpen={openAiFromPill}
              />
            ) : null}
          </div>
          <RoadmapDrawer
            open={chrome.roadmapOpen}
            onClose={() => chrome.setRoadmapOpen(false)}
            onOpen={() => chrome.setRoadmapOpen(true)}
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
          activeTool={activeTool}
          selectedShape={flags.selectedShape}
          shapeCount={view.shapesById.size}
          rowCount={display.rowCount}
          colCount={display.colCount}
          zoomPercent={camera.zoomPercent}
          canZoomOut={camera.canZoomOut}
          canZoomIn={camera.canZoomIn}
          showGrid={chrome.showGrid}
          onZoomOut={camera.zoomOut}
          onResetZoom={camera.resetZoom}
          onZoomIn={camera.zoomIn}
          onCenterView={viewport.onCenterView}
          onToggleGrid={() => chrome.setShowGrid((visible) => !visible)}
        />
      </div>
      {bridge.aiModalOpen ? (
        <AiPromptModal
          prompt={generation.prompt}
          isGenerating={generation.isGenerating}
          generationError={generation.generationError}
          mode={flags.effectiveGenerationMode}
          profile={bridge.generationProfile}
          hasShapes={flags.hasShapes}
          onPromptChange={generation.setPrompt}
          onModeChange={bridge.handleGenerationModeChange}
          onProfileChange={bridge.setGenerationProfile}
          onSubmit={(event) => {
            void bridge.handlePromptSubmit(event);
          }}
          onClose={bridge.closeAiModal}
        />
      ) : null}
      <Toast toast={documentIo.toast} />
    </>
  );
}
