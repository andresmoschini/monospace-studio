import { useRef } from "react";
import type { ChangeEvent, ReactElement } from "react";
import type { DescriptionShape } from "../session/diagram-session.ts";
import type { ZOrderAction } from "../editing/z-order.ts";
import { getToolbarShortcutLabels, isApplePlatform } from "../shortcuts.ts";
import { MONOSPACE_SITE_URL } from "../config.ts";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import { ToolPalette } from "./ToolPalette.tsx";
import { STROKE_OPTIONS, strokeSelectOptions } from "./stroke-options.ts";
import { ConnectorEndpointEditor } from "./ConnectorEndpointEditor.tsx";
import {
  BringForwardIcon,
  BringToFrontIcon,
  CopyIcon,
  DeleteIcon,
  DuplicateIcon,
  EditIcon,
  NewIcon,
  OpenIcon,
  RedoIcon,
  SaveJsonIcon,
  SaveTextIcon,
  SendBackwardIcon,
  SendToBackIcon,
  ShareIcon,
  SparklesIcon,
  UndoIcon,
} from "../ui/icons.tsx";
import type {
  ConnectorAnchor,
  ConnectorDelta,
  ConnectorDirection,
  ConnectorEnd,
  ConnectorTerminal,
} from "../editing/connector-endpoint.ts";

export interface MoveBy {
  dx: number;
  dy: number;
}

export interface ToolbarProps {
  diagramDisabled: boolean;
  copyDisabled: boolean;
  onCopyDiagram: () => void;
  selectedShape: DescriptionShape | null;
  strokeDisabled: boolean;
  onStrokeChange: (stroke: string) => void;
  onConnectorAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  onConnectorMakeFreePoint: (end: ConnectorEnd) => void;
  onConnectorExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  onConnectorMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  onConnectorResetEndpoint: (end: ConnectorEnd) => void;
  onConnectorTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
  onConnectorSwapEnds: () => void;
  deleteDisabled: boolean;
  editTextDisabled: boolean;
  activeTool: CreationTool;
  creationToolsDisabled: boolean;
  duplicateDisabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onDelete: () => void;
  onEditText: () => void;
  onSelectTool: (tool: CreationTool) => void;
  onDuplicate: () => void;
  onZOrder: (action: ZOrderAction) => void;
  onUndo: () => void;
  onRedo: () => void;
  mutationsLocked: boolean;
  onNew: () => void;
  onNewFromAi: () => void;
  onOpenFile: (file: File) => void;
  onSaveJson: () => void;
  onSaveText: () => void;
  shareDisabled: boolean;
  onShare: () => void;
}

interface ToolbarFileSectionProps {
  diagramDisabled: boolean;
  copyDisabled: boolean;
  shareDisabled: boolean;
  mutationsLocked: boolean;
  onNew: () => void;
  onNewFromAi: () => void;
  onOpenFile: (file: File) => void;
  onSaveJson: () => void;
  onSaveText: () => void;
  onCopyDiagram: () => void;
  onShare: () => void;
}

function ToolbarFileSection({
  diagramDisabled,
  copyDisabled,
  shareDisabled,
  mutationsLocked,
  onNew,
  onNewFromAi,
  onOpenFile,
  onSaveJson,
  onSaveText,
  onCopyDiagram,
  onShare,
}: ToolbarFileSectionProps): ReactElement {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Reset the input so choosing the same file again still fires a change.
    event.target.value = "";
    if (file !== undefined) {
      onOpenFile(file);
    }
  }

  return (
    <div className="toolbar-section" data-section="file">
      <p className="toolbar-heading">File</p>
      <div className="toolbar-row">
        <button
          type="button"
          className="tool-btn tool-btn-ai"
          disabled={mutationsLocked}
          onClick={onNewFromAi}
          title="Open the AI prompt to create or replace the diagram"
        >
          <span className="tool-icon" aria-hidden="true">
            <SparklesIcon className="ai-sparkles-icon" />
          </span>
          <span className="tool-label">New from AI</span>
        </button>
      </div>
      <div className="toolbar-row toolbar-row-two">
        <button
          type="button"
          className="tool-btn"
          disabled={mutationsLocked}
          onClick={onNew}
          title="Clear the canvas (undo restores it)"
        >
          <span className="tool-icon" aria-hidden="true">
            <NewIcon />
          </span>
          <span className="tool-label">New</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={mutationsLocked}
          onClick={() => fileInputRef.current?.click()}
          title="Open a saved diagram description (.json) from your device"
        >
          <span className="tool-icon" aria-hidden="true">
            <OpenIcon />
          </span>
          <span className="tool-label">Open</span>
        </button>
      </div>
      <input
        ref={fileInputRef}
        className="tool-file-input"
        type="file"
        accept=".json"
        aria-label="Open JSON file"
        disabled={mutationsLocked}
        onChange={handleFileChange}
      />
      <div className="toolbar-row toolbar-row-two">
        <button
          type="button"
          className="tool-btn"
          disabled={diagramDisabled}
          onClick={onSaveJson}
          title="Download the current diagram as a JSON description file"
        >
          <span className="tool-icon" aria-hidden="true">
            <SaveJsonIcon />
          </span>
          <span className="tool-label">Save</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={shareDisabled}
          onClick={onShare}
          title="Copy a shareable link with the current diagram"
        >
          <span className="tool-icon" aria-hidden="true">
            <ShareIcon />
          </span>
          <span className="tool-label">Share</span>
        </button>
      </div>
      <div className="toolbar-row toolbar-row-two">
        <button
          type="button"
          className="tool-btn"
          disabled={diagramDisabled}
          onClick={onSaveText}
          aria-label="Export as text"
          title="Download the complete current diagram as plain text"
        >
          <span className="tool-icon" aria-hidden="true">
            <SaveTextIcon />
          </span>
          <span className="tool-label">Export .txt</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={copyDisabled}
          onClick={onCopyDiagram}
          aria-label="Copy as Markdown"
          title="Copy as Markdown fenced text (Ctrl+Shift+M / ⌘⇧M)"
          aria-keyshortcuts="Control+Shift+M Meta+Shift+M"
        >
          <span className="tool-icon" aria-hidden="true">
            <CopyIcon />
          </span>
          <span className="tool-label">Copy MD</span>
        </button>
      </div>
    </div>
  );
}

interface ToolbarHistorySectionProps {
  canUndo: boolean;
  canRedo: boolean;
  mutationsLocked: boolean;
  onUndo: () => void;
  onRedo: () => void;
  shortcuts: ReturnType<typeof getToolbarShortcutLabels>;
}

function ToolbarHistorySection({
  canUndo,
  canRedo,
  mutationsLocked,
  onUndo,
  onRedo,
  shortcuts,
}: ToolbarHistorySectionProps): ReactElement {
  return (
    <div className="toolbar-section" data-section="history">
      <p className="toolbar-heading">History</p>
      <div className="toolbar-row toolbar-row-two">
        <button
          type="button"
          className="tool-btn"
          disabled={!canUndo || mutationsLocked}
          onClick={onUndo}
          aria-keyshortcuts="Control+Z Meta+Z"
          title={`Undo the last edit (${shortcuts.undo})`}
        >
          <span className="tool-icon" aria-hidden="true">
            <UndoIcon />
          </span>
          <span className="tool-label">Undo</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.undo}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={!canRedo || mutationsLocked}
          onClick={onRedo}
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
          title={`Redo the last undone edit (${shortcuts.redo})`}
        >
          <span className="tool-icon" aria-hidden="true">
            <RedoIcon />
          </span>
          <span className="tool-label">Redo</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.redo}
          </kbd>
        </button>
      </div>
    </div>
  );
}

interface ToolbarActionsSectionProps {
  deleteDisabled: boolean;
  duplicateDisabled: boolean;
  mutationsLocked: boolean;
  onDelete: () => void;
  onDuplicate: () => void;
  shortcuts: ReturnType<typeof getToolbarShortcutLabels>;
}

function ToolbarActionsSection({
  deleteDisabled,
  duplicateDisabled,
  mutationsLocked,
  onDelete,
  onDuplicate,
  shortcuts,
}: ToolbarActionsSectionProps): ReactElement {
  return (
    <div className="toolbar-section" data-section="actions">
      <p className="toolbar-heading">Actions</p>
      <div className="toolbar-row toolbar-row-two">
        <button
          type="button"
          className="tool-btn"
          disabled={duplicateDisabled || mutationsLocked}
          onClick={onDuplicate}
          title="Duplicate the selected shape (Ctrl+D / ⌘D)"
          aria-keyshortcuts="Control+D Meta+D"
        >
          <span className="tool-icon" aria-hidden="true">
            <DuplicateIcon />
          </span>
          <span className="tool-label">Duplicate</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={deleteDisabled || mutationsLocked}
          onClick={onDelete}
          aria-keyshortcuts="Delete Backspace"
          title={`Delete the selected shape (${shortcuts.delete})`}
        >
          <span className="tool-icon" aria-hidden="true">
            <DeleteIcon />
          </span>
          <span className="tool-label">Delete</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.delete}
          </kbd>
        </button>
      </div>
    </div>
  );
}

interface ToolbarOrderSectionProps {
  selectedShape: DescriptionShape | null;
  mutationsLocked: boolean;
  onZOrder: (action: ZOrderAction) => void;
  shortcuts: ReturnType<typeof getToolbarShortcutLabels>;
}

function ToolbarOrderSection({
  selectedShape,
  mutationsLocked,
  onZOrder,
  shortcuts,
}: ToolbarOrderSectionProps): ReactElement {
  const zOrderDisabled = selectedShape === null || mutationsLocked;
  return (
    <div className="toolbar-section" data-section="order">
      <p className="toolbar-heading">Order</p>
      <div className="toolbar-row toolbar-row-order">
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("forward")}
          aria-label="Bring forward"
          aria-keyshortcuts="PageUp ]"
          title={`Bring the selected shape forward one layer (${shortcuts.bringForward} or ])`}
        >
          <span className="tool-icon" aria-hidden="true">
            <BringForwardIcon />
          </span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("backward")}
          aria-label="Send backward"
          aria-keyshortcuts="PageDown ["
          title={`Send the selected shape backward one layer (${shortcuts.sendBackward} or [)`}
        >
          <span className="tool-icon" aria-hidden="true">
            <SendBackwardIcon />
          </span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("toFront")}
          aria-label="Bring to front"
          aria-keyshortcuts="Home Shift+]"
          title={`Bring the selected shape to the front layer (${shortcuts.bringToFront} or Shift+])`}
        >
          <span className="tool-icon" aria-hidden="true">
            <BringToFrontIcon />
          </span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("toBack")}
          aria-label="Send to back"
          aria-keyshortcuts="End Shift+["
          title={`Send the selected shape to the back layer (${shortcuts.sendToBack} or Shift+[)`}
        >
          <span className="tool-icon" aria-hidden="true">
            <SendToBackIcon />
          </span>
        </button>
      </div>
    </div>
  );
}

interface ToolbarPropertiesSectionProps {
  selectedShape: DescriptionShape | null;
  strokeDisabled: boolean;
  editTextDisabled: boolean;
  mutationsLocked: boolean;
  onStrokeChange: (stroke: string) => void;
  onEditText: () => void;
  onConnectorAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  onConnectorMakeFreePoint: (end: ConnectorEnd) => void;
  onConnectorExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  onConnectorMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  onConnectorResetEndpoint: (end: ConnectorEnd) => void;
  onConnectorTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
  onConnectorSwapEnds: () => void;
  shortcuts: ReturnType<typeof getToolbarShortcutLabels>;
}

function ToolbarPropertiesSection({
  selectedShape,
  strokeDisabled,
  editTextDisabled,
  mutationsLocked,
  onStrokeChange,
  onEditText,
  onConnectorAnchorChange,
  onConnectorMakeFreePoint,
  onConnectorExitChange,
  onConnectorMoveEndpoint,
  onConnectorResetEndpoint,
  onConnectorTerminalChange,
  onConnectorSwapEnds,
  shortcuts,
}: ToolbarPropertiesSectionProps): ReactElement {
  return (
    <div className="toolbar-section" data-section="properties">
      <p className="toolbar-heading">Properties</p>
      <div className="stroke-control">
        <label className="stroke-label" htmlFor="stroke-select">
          Stroke
        </label>
        <select
          id="stroke-select"
          className="stroke-select"
          value={selectedShape?.stroke ?? STROKE_OPTIONS[0]?.value ?? "light"}
          disabled={strokeDisabled || mutationsLocked}
          onChange={(event) => onStrokeChange(event.target.value)}
        >
          {strokeSelectOptions(selectedShape?.stroke).map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {selectedShape?.kind === "box" ? (
        <button
          type="button"
          className="tool-btn"
          disabled={editTextDisabled || mutationsLocked}
          onClick={onEditText}
          aria-keyshortcuts="Enter"
          title="Edit the selected box's text (Enter or double-click)"
        >
          <span className="tool-icon" aria-hidden="true">
            <EditIcon />
          </span>
          <span className="tool-label">Edit text</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.editText}
          </kbd>
        </button>
      ) : null}
      {selectedShape?.kind === "connector" ? (
        <ConnectorEndpointEditor
          key={selectedShape.id}
          shape={selectedShape}
          disabled={mutationsLocked}
          onAnchorChange={onConnectorAnchorChange}
          onMakeFreePoint={onConnectorMakeFreePoint}
          onExitChange={onConnectorExitChange}
          onMoveEndpoint={onConnectorMoveEndpoint}
          onResetEndpoint={onConnectorResetEndpoint}
          onTerminalChange={onConnectorTerminalChange}
          onSwapEnds={onConnectorSwapEnds}
        />
      ) : null}
    </div>
  );
}

export function Toolbar({
  diagramDisabled,
  copyDisabled,
  onCopyDiagram,
  selectedShape,
  strokeDisabled,
  onStrokeChange,
  onConnectorAnchorChange,
  onConnectorMakeFreePoint,
  onConnectorExitChange,
  onConnectorMoveEndpoint,
  onConnectorResetEndpoint,
  onConnectorTerminalChange,
  onConnectorSwapEnds,
  deleteDisabled,
  editTextDisabled,
  activeTool,
  creationToolsDisabled,
  duplicateDisabled,
  canUndo,
  canRedo,
  onDelete,
  onEditText,
  onSelectTool,
  onDuplicate,
  onZOrder,
  onUndo,
  onRedo,
  mutationsLocked,
  onNew,
  onNewFromAi,
  onOpenFile,
  onSaveJson,
  onSaveText,
  shareDisabled,
  onShare,
}: ToolbarProps): ReactElement {
  const shortcuts = getToolbarShortcutLabels(isApplePlatform());
  return (
    <nav className="toolbar" aria-label="Editor tools">
      <div className="toolbar-brand">
        <span className="brand-mark" aria-hidden="true">
          ┌┐
        </span>
        <div className="brand-text">
          <h1 className="brand-title">Monospace Studio</h1>
          <a
            className="brand-parent-link"
            href={MONOSPACE_SITE_URL}
            target="_blank"
            rel="noreferrer"
            title="Open the Monospace project site"
          >
            Part of Monospace
          </a>
        </div>
      </div>
      <ToolbarFileSection
        diagramDisabled={diagramDisabled}
        copyDisabled={copyDisabled}
        shareDisabled={shareDisabled}
        mutationsLocked={mutationsLocked}
        onNew={onNew}
        onNewFromAi={onNewFromAi}
        onOpenFile={onOpenFile}
        onSaveJson={onSaveJson}
        onSaveText={onSaveText}
        onCopyDiagram={onCopyDiagram}
        onShare={onShare}
      />
      <ToolbarHistorySection
        canUndo={canUndo}
        canRedo={canRedo}
        mutationsLocked={mutationsLocked}
        onUndo={onUndo}
        onRedo={onRedo}
        shortcuts={shortcuts}
      />
      <div className="toolbar-section" data-section="tools">
        <p className="toolbar-heading">Tools</p>
        <ToolPalette
          activeTool={activeTool}
          creationToolsDisabled={creationToolsDisabled}
          mutationsLocked={mutationsLocked}
          onSelectTool={onSelectTool}
        />
      </div>
      <ToolbarActionsSection
        deleteDisabled={deleteDisabled}
        duplicateDisabled={duplicateDisabled}
        mutationsLocked={mutationsLocked}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
        shortcuts={shortcuts}
      />
      <ToolbarOrderSection
        selectedShape={selectedShape}
        mutationsLocked={mutationsLocked}
        onZOrder={onZOrder}
        shortcuts={shortcuts}
      />
      <ToolbarPropertiesSection
        selectedShape={selectedShape}
        strokeDisabled={strokeDisabled}
        editTextDisabled={editTextDisabled}
        mutationsLocked={mutationsLocked}
        onStrokeChange={onStrokeChange}
        onEditText={onEditText}
        onConnectorAnchorChange={onConnectorAnchorChange}
        onConnectorMakeFreePoint={onConnectorMakeFreePoint}
        onConnectorExitChange={onConnectorExitChange}
        onConnectorMoveEndpoint={onConnectorMoveEndpoint}
        onConnectorResetEndpoint={onConnectorResetEndpoint}
        onConnectorTerminalChange={onConnectorTerminalChange}
        onConnectorSwapEnds={onConnectorSwapEnds}
        shortcuts={shortcuts}
      />
    </nav>
  );
}
