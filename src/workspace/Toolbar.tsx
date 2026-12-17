import type { ChangeEvent, ReactElement } from "react";
import { COMING_NEXT_TOOLS, LATER_TOOLS } from "./tools.ts";
import type { GhostTool } from "./tools.ts";

export interface MoveBy {
  dx: number;
  dy: number;
}

export interface ToolbarProps {
  diagramCopied: boolean;
  diagramDisabled: boolean;
  onCopyDiagram: () => void;
  zoomPercent: number;
  onCycleZoom: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  selectedShapeId: number | null;
  deleteDisabled: boolean;
  editTextDisabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  clearDisabled: boolean;
  onMove: (by: MoveBy) => void;
  onDelete: () => void;
  onEditText: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onOpenFile: (file: File) => void;
  onSaveJson: () => void;
  onSaveText: () => void;
  onGhostToolClick: (horizon: GhostTool["horizon"]) => void;
}

export function Toolbar({
  diagramCopied,
  diagramDisabled,
  onCopyDiagram,
  zoomPercent,
  onCycleZoom,
  showGrid,
  onToggleGrid,
  selectedShapeId,
  deleteDisabled,
  editTextDisabled,
  canUndo,
  canRedo,
  clearDisabled,
  onMove,
  onDelete,
  onEditText,
  onUndo,
  onRedo,
  onClear,
  onOpenFile,
  onSaveJson,
  onSaveText,
  onGhostToolClick,
}: ToolbarProps): ReactElement {
  const moveDisabled = selectedShapeId === null;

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
          disabled={diagramDisabled}
          onClick={onCopyDiagram}
          title="Copy diagram as text"
        >
          <span className="tool-icon" aria-hidden="true">
            ⧉
          </span>
          <span className="tool-label">
            {diagramCopied ? "Copied as text" : "Copy diagram as text"}
          </span>
        </button>

        <button
          type="button"
          className="tool-btn"
          onClick={onCycleZoom}
          title="Cycle canvas zoom level (75%, 100%, 125%, 150%)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⊕
          </span>
          <span className="tool-label">Zoom ({zoomPercent}%)</span>
        </button>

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
        <label
          className="tool-btn tool-btn-file"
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
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: 0, dy: -1 })}
          title="Move the selected shape up one cell"
        >
          <span className="tool-icon" aria-hidden="true">
            ↑
          </span>
          <span className="tool-label">Move up</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: 0, dy: 1 })}
          title="Move the selected shape down one cell"
        >
          <span className="tool-icon" aria-hidden="true">
            ↓
          </span>
          <span className="tool-label">Move down</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: -1, dy: 0 })}
          title="Move the selected shape left one cell"
        >
          <span className="tool-icon" aria-hidden="true">
            ←
          </span>
          <span className="tool-label">Move left</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={moveDisabled}
          onClick={() => onMove({ dx: 1, dy: 0 })}
          title="Move the selected shape right one cell"
        >
          <span className="tool-icon" aria-hidden="true">
            →
          </span>
          <span className="tool-label">Move right</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={deleteDisabled}
          onClick={onDelete}
          title="Delete the selected shape (undo restores it)"
        >
          <span className="tool-icon" aria-hidden="true">
            ⌫
          </span>
          <span className="tool-label">Delete</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={editTextDisabled}
          onClick={onEditText}
          title="Edit the selected box's text"
        >
          <span className="tool-icon" aria-hidden="true">
            ✎
          </span>
          <span className="tool-label">Edit text</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo the last edit"
        >
          <span className="tool-icon" aria-hidden="true">
            ⤺
          </span>
          <span className="tool-label">Undo</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo the last undone edit"
        >
          <span className="tool-icon" aria-hidden="true">
            ⤻
          </span>
          <span className="tool-label">Redo</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          disabled={clearDisabled}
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
