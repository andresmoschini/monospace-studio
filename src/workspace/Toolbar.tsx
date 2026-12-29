import type { ChangeEvent, ReactElement } from "react";
import type { DescriptionShape } from "../session/diagram-session.ts";
import { canResizeShape, lineResizeDelta } from "../editing/resize-shape.ts";
import type { ResizeDelta } from "../editing/resize-shape.ts";
import type { ZOrderAction } from "../editing/z-order.ts";
import { getToolbarShortcutLabels, isApplePlatform } from "../shortcuts.ts";
import { CanvasZoomControls } from "./CanvasZoomControls.tsx";
import { COMING_NEXT_TOOLS, LATER_TOOLS } from "./tools.ts";
import type { GhostTool } from "./tools.ts";
import { STROKE_OPTIONS, strokeSelectOptions } from "./stroke-options.ts";
import {
  ConnectorEndpointEditor,
  type ActiveEndpointPick,
  type EndpointPickMode,
} from "./ConnectorEndpointEditor.tsx";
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
  diagramCopied: boolean;
  diagramDisabled: boolean;
  copyDisabled: boolean;
  onCopyDiagram: () => void;
  zoomPercent: number;
  canZoomOut: boolean;
  canZoomIn: boolean;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomIn: () => void;
  onCenterView: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  selectedShapeId: number | null;
  selectedShape: DescriptionShape | null;
  strokeDisabled: boolean;
  onStrokeChange: (stroke: string) => void;
  attachableTargetIds: readonly number[];
  endpointPick: ActiveEndpointPick | null;
  onToggleEndpointPick: (end: ConnectorEnd, mode: EndpointPickMode) => void;
  onConnectorAnchorChange: (end: ConnectorEnd, anchor: ConnectorAnchor, target: number) => void;
  onConnectorMakeFreePoint: (end: ConnectorEnd) => void;
  onConnectorExitChange: (end: ConnectorEnd, leaving: ConnectorDirection) => void;
  onConnectorMoveEndpoint: (end: ConnectorEnd, by: ConnectorDelta, out: number) => void;
  onConnectorResetEndpoint: (end: ConnectorEnd) => void;
  onConnectorTerminalChange: (end: ConnectorEnd, terminal: ConnectorTerminal) => boolean;
  onConnectorSwapEnds: () => void;
  deleteDisabled: boolean;
  editTextDisabled: boolean;
  rotateLineDisabled: boolean;
  addBoxDisabled: boolean;
  addLineDisabled: boolean;
  addConnectorDisabled: boolean;
  addConnectorActive: boolean;
  duplicateDisabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  clearDisabled: boolean;
  onMove: (by: MoveBy) => void;
  onResize: (by: ResizeDelta) => void;
  onDelete: () => void;
  onEditText: () => void;
  onAddBox: () => void;
  onAddLine: () => void;
  onRotateLine: () => void;
  onAddConnector: () => void;
  onDuplicate: () => void;
  onZOrder: (action: ZOrderAction) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  mutationsLocked: boolean;
  onNewDiagram: () => void;
  onOpenFile: (file: File) => void;
  onSaveJson: () => void;
  onSaveText: () => void;
  onGhostToolClick: (horizon: GhostTool["horizon"]) => void;
}

export function Toolbar({
  diagramCopied,
  diagramDisabled,
  copyDisabled,
  onCopyDiagram,
  zoomPercent,
  canZoomOut,
  canZoomIn,
  onZoomOut,
  onResetZoom,
  onZoomIn,
  onCenterView,
  showGrid,
  onToggleGrid,
  selectedShapeId,
  selectedShape,
  strokeDisabled,
  onStrokeChange,
  attachableTargetIds,
  endpointPick,
  onToggleEndpointPick,
  onConnectorAnchorChange,
  onConnectorMakeFreePoint,
  onConnectorExitChange,
  onConnectorMoveEndpoint,
  onConnectorResetEndpoint,
  onConnectorTerminalChange,
  onConnectorSwapEnds,
  deleteDisabled,
  editTextDisabled,
  rotateLineDisabled,
  addBoxDisabled,
  addLineDisabled,
  addConnectorDisabled,
  addConnectorActive,
  duplicateDisabled,
  canUndo,
  canRedo,
  clearDisabled,
  onMove,
  onResize,
  onDelete,
  onEditText,
  onAddBox,
  onAddLine,
  onRotateLine,
  onAddConnector,
  onDuplicate,
  onZOrder,
  onUndo,
  onRedo,
  onClear,
  mutationsLocked,
  onNewDiagram,
  onOpenFile,
  onSaveJson,
  onSaveText,
  onGhostToolClick,
}: ToolbarProps): ReactElement {
  const moveDisabled = selectedShapeId === null || mutationsLocked;
  const resizeDisabled = selectedShapeId === null || mutationsLocked;
  const zOrderDisabled = selectedShapeId === null || mutationsLocked;
  const shortcuts = getToolbarShortcutLabels(isApplePlatform());

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Reset the input so choosing the same file again still fires a change.
    event.target.value = "";
    if (file !== undefined) {
      onOpenFile(file);
    }
  }
  return (
    <nav className="toolbar" aria-label="Editor tools">
      <div className="toolbar-section">
        <p className="toolbar-heading">Canvas</p>
        <button
          type="button"
          className={`tool-btn ${diagramCopied ? "is-active" : ""}`}
          disabled={copyDisabled}
          onClick={onCopyDiagram}
          title="Copy as Markdown fenced text"
        >
          <span className="tool-icon" aria-hidden="true">
            ⧉
          </span>
          <span className="tool-label">
            {diagramCopied ? "Copied as Markdown" : "Copy as Markdown"}
          </span>
        </button>

        <CanvasZoomControls
          zoomPercent={zoomPercent}
          canZoomOut={canZoomOut}
          canZoomIn={canZoomIn}
          onZoomOut={onZoomOut}
          onResetZoom={onResetZoom}
          onZoomIn={onZoomIn}
          onCenterView={onCenterView}
        />

        <button
          type="button"
          className={`tool-btn ${showGrid ? "is-active" : ""}`}
          aria-pressed={showGrid}
          onClick={onToggleGrid}
          title="Toggle drafting dot grid and cell rulers"
        >
          <span className="tool-icon" aria-hidden="true">
            ⊞
          </span>
          <span className="tool-label">Grid &amp; Rulers</span>
        </button>
      </div>

      <div className="toolbar-section">
        <p className="toolbar-heading">File</p>
        <button
          type="button"
          className="tool-btn"
          disabled={mutationsLocked}
          onClick={onNewDiagram}
          title="Start a new empty diagram"
        >
          <span className="tool-icon" aria-hidden="true">
            ✦
          </span>
          <span className="tool-label">New diagram</span>
        </button>
        <label
          className="tool-btn tool-btn-file"
          aria-disabled={mutationsLocked}
          title="Open a saved diagram description (.json) from your device"
        >
          <span className="tool-icon" aria-hidden="true">
            📂
          </span>
          <span className="tool-label">Open JSON file</span>
          <input
            className="tool-file-input"
            type="file"
            accept=".json"
            aria-label="Open JSON file"
            disabled={mutationsLocked}
            onChange={handleFileChange}
          />
        </label>
        <button
          type="button"
          className="tool-btn"
          disabled={diagramDisabled}
          onClick={onSaveJson}
          title="Download the current diagram as a JSON description file"
        >
          <span className="tool-icon" aria-hidden="true">
            ⬇
          </span>
          <span className="tool-label">Save diagram as JSON</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={diagramDisabled}
          onClick={onSaveText}
          title="Download the complete current diagram as plain text"
        >
          <span className="tool-icon" aria-hidden="true">
            ⬇
          </span>
          <span className="tool-label">Save diagram as text</span>
        </button>
      </div>

      <div className="toolbar-section">
        <p className="toolbar-heading">Edit</p>
        <p className="selected-shape" data-testid="selected-shape">
          {selectedShapeId === null ? "No shape selected" : `Selected shape: ${selectedShapeId}`}
        </p>
        {selectedShape?.kind === "connector" ? (
          <ConnectorEndpointEditor
            key={selectedShape.id}
            shape={selectedShape}
            disabled={mutationsLocked}
            attachableTargetIds={attachableTargetIds}
            activePick={endpointPick}
            onToggleEndpointPick={onToggleEndpointPick}
            onAnchorChange={onConnectorAnchorChange}
            onMakeFreePoint={onConnectorMakeFreePoint}
            onExitChange={onConnectorExitChange}
            onMoveEndpoint={onConnectorMoveEndpoint}
            onResetEndpoint={onConnectorResetEndpoint}
            onTerminalChange={onConnectorTerminalChange}
            onSwapEnds={onConnectorSwapEnds}
          />
        ) : null}
        {selectedShape !== null && canResizeShape(selectedShape) ? (
          <div className="resize-controls" role="group" aria-label="Resize shape">
            <span className="resize-label">Resize</span>
            <div className="resize-grid">
              {selectedShape.kind === "box" ? (
                <>
                  <button
                    type="button"
                    className="resize-btn"
                    disabled={resizeDisabled}
                    aria-label="Decrease width (W−)"
                    aria-keyshortcuts="Shift+ArrowLeft"
                    title="Decrease width"
                    onClick={() => onResize({ dx: -1, dy: 0 })}
                  >
                    W−
                  </button>
                  <button
                    type="button"
                    className="resize-btn"
                    disabled={resizeDisabled}
                    aria-label="Increase width (W+)"
                    aria-keyshortcuts="Shift+ArrowRight"
                    title="Increase width"
                    onClick={() => onResize({ dx: 1, dy: 0 })}
                  >
                    W+
                  </button>
                  <button
                    type="button"
                    className="resize-btn"
                    disabled={resizeDisabled}
                    aria-label="Decrease height (H−)"
                    aria-keyshortcuts="Shift+ArrowUp"
                    title="Decrease height"
                    onClick={() => onResize({ dx: 0, dy: -1 })}
                  >
                    H−
                  </button>
                  <button
                    type="button"
                    className="resize-btn"
                    disabled={resizeDisabled}
                    aria-label="Increase height (H+)"
                    aria-keyshortcuts="Shift+ArrowDown"
                    title="Increase height"
                    onClick={() => onResize({ dx: 0, dy: 1 })}
                  >
                    H+
                  </button>
                </>
              ) : selectedShape.kind === "line" ? (
                <>
                  <button
                    type="button"
                    className="resize-btn"
                    disabled={resizeDisabled}
                    aria-label="Decrease length (Len−)"
                    aria-keyshortcuts={
                      selectedShape.orientation === "horizontal"
                        ? "Shift+ArrowLeft"
                        : "Shift+ArrowUp"
                    }
                    title="Decrease length"
                    onClick={() => onResize(lineResizeDelta(selectedShape.orientation, -1))}
                  >
                    Len−
                  </button>
                  <button
                    type="button"
                    className="resize-btn"
                    disabled={resizeDisabled}
                    aria-label="Increase length (Len+)"
                    aria-keyshortcuts={
                      selectedShape.orientation === "horizontal"
                        ? "Shift+ArrowRight"
                        : "Shift+ArrowDown"
                    }
                    title="Increase length"
                    onClick={() => onResize(lineResizeDelta(selectedShape.orientation, 1))}
                  >
                    Len+
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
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
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: 0, dy: -1 })}
          aria-keyshortcuts="ArrowUp"
          title="Move the selected shape up one cell (↑)"
        >
          <span className="tool-icon" aria-hidden="true">
            ↑
          </span>
          <span className="tool-label">Move up</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.moveUp}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: 0, dy: 1 })}
          aria-keyshortcuts="ArrowDown"
          title="Move the selected shape down one cell (↓)"
        >
          <span className="tool-icon" aria-hidden="true">
            ↓
          </span>
          <span className="tool-label">Move down</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.moveDown}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: -1, dy: 0 })}
          aria-keyshortcuts="ArrowLeft"
          title="Move the selected shape left one cell (←)"
        >
          <span className="tool-icon" aria-hidden="true">
            ←
          </span>
          <span className="tool-label">Move left</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.moveLeft}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: 1, dy: 0 })}
          aria-keyshortcuts="ArrowRight"
          title="Move the selected shape right one cell (→)"
        >
          <span className="tool-icon" aria-hidden="true">
            →
          </span>
          <span className="tool-label">Move right</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.moveRight}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={deleteDisabled || mutationsLocked}
          onClick={onDelete}
          aria-keyshortcuts="Delete Backspace"
          title="Delete the selected shape (Del / Backspace; undo restores it)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⌫
          </span>
          <span className="tool-label">Delete</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.delete}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={editTextDisabled || mutationsLocked}
          onClick={onEditText}
          aria-keyshortcuts="Enter"
          title="Edit the selected box's text (Enter or double-click)"
        >
          <span className="tool-icon" aria-hidden="true">
            ✎
          </span>
          <span className="tool-label">Edit text</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.editText}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={addBoxDisabled || mutationsLocked}
          onClick={onAddBox}
          title="Add a box centered in the visible canvas"
        >
          <span className="tool-icon" aria-hidden="true">
            ＋
          </span>
          <span className="tool-label">Add box</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={addLineDisabled || mutationsLocked}
          onClick={onAddLine}
          title="Add a vertical line centered in the visible canvas"
        >
          <span className="tool-icon" aria-hidden="true">
            │
          </span>
          <span className="tool-label">Add line</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={rotateLineDisabled || mutationsLocked}
          onClick={onRotateLine}
          aria-keyshortcuts="r"
          title="Rotate the selected line between vertical and horizontal (R)"
        >
          <span className="tool-icon" aria-hidden="true">
            ↻
          </span>
          <span className="tool-label">Rotate line</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.rotateLine}
          </kbd>
        </button>
        <button
          type="button"
          className={`tool-btn ${addConnectorActive ? "is-active" : ""}`}
          aria-pressed={addConnectorActive}
          disabled={addConnectorDisabled || mutationsLocked}
          onClick={onAddConnector}
          title="Connect two boxes: click the source box, then the target box"
        >
          <span className="tool-icon" aria-hidden="true">
            ⇢
          </span>
          <span className="tool-label">Add connector</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={duplicateDisabled || mutationsLocked}
          onClick={onDuplicate}
          title="Duplicate the selected shape"
        >
          <span className="tool-icon" aria-hidden="true">
            ⧉
          </span>
          <span className="tool-label">Duplicate</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("forward")}
          aria-keyshortcuts="PageUp"
          title="Bring the selected shape forward one layer (PageUp)"
        >
          <span className="tool-icon" aria-hidden="true">
            ▲
          </span>
          <span className="tool-label">Bring forward</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.bringForward}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("backward")}
          aria-keyshortcuts="PageDown"
          title="Send the selected shape backward one layer (PageDown)"
        >
          <span className="tool-icon" aria-hidden="true">
            ▼
          </span>
          <span className="tool-label">Send backward</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.sendBackward}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("toFront")}
          aria-keyshortcuts="Home"
          title="Bring the selected shape to the front layer (Home)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⤒
          </span>
          <span className="tool-label">Bring to front</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.bringToFront}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={zOrderDisabled}
          onClick={() => onZOrder("toBack")}
          aria-keyshortcuts="End"
          title="Send the selected shape to the back layer (End)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⤓
          </span>
          <span className="tool-label">Send to back</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.sendToBack}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={!canUndo || mutationsLocked}
          onClick={onUndo}
          aria-keyshortcuts="Control+Z Meta+Z"
          title="Undo the last edit (Ctrl+Z / Cmd+Z)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⤺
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
          title="Redo the last undone edit (Ctrl+Shift+Z / Ctrl+Y / Cmd+Shift+Z)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⤻
          </span>
          <span className="tool-label">Redo</span>
          <kbd className="tool-shortcut" aria-hidden="true">
            {shortcuts.redo}
          </kbd>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={clearDisabled || mutationsLocked}
          onClick={onClear}
          title="Clear the canvas (undo restores it)"
        >
          <span className="tool-icon" aria-hidden="true">
            ✕
          </span>
          <span className="tool-label">Clear</span>
        </button>
      </div>

      {COMING_NEXT_TOOLS.length > 0 ? (
        <div className="toolbar-section toolbar-section-ghost">
          <p className="toolbar-heading">Coming Next</p>
          {COMING_NEXT_TOOLS.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className="tool-btn tool-btn-ghost"
              aria-disabled="true"
              title={tool.hint}
              onClick={() => onGhostToolClick(tool.horizon)}
            >
              <span className="tool-icon" aria-hidden="true">
                {tool.icon}
              </span>
              <span className="tool-label">{tool.label}</span>
              <span className="tool-badge tool-badge-next">{tool.badge}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="toolbar-section toolbar-section-ghost">
        <p className="toolbar-heading">Later</p>
        {LATER_TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="tool-btn tool-btn-ghost tool-btn-later"
            aria-disabled="true"
            title={tool.hint}
            onClick={() => onGhostToolClick(tool.horizon)}
          >
            <span className="tool-icon" aria-hidden="true">
              {tool.icon}
            </span>
            <span className="tool-label">{tool.label}</span>
            <span className="tool-badge tool-badge-later">{tool.badge}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
