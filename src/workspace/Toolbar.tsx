import type { ReactElement } from "react";
import { COMING_NEXT_TOOLS, LATER_TOOLS } from "./tools.ts";
import type { GhostTool } from "./tools.ts";

export interface ToolbarProps {
  diagramCopied: boolean;
  diagramDisabled: boolean;
  onCopyDiagram: () => void;
  zoomPercent: number;
  onCycleZoom: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  selectedShapeId: number | null;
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
  onGhostToolClick,
}: ToolbarProps): ReactElement {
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
        <p className="toolbar-heading">Edit</p>
        <p className="selected-shape" data-testid="selected-shape">
          {selectedShapeId === null ? "No shape selected" : `Selected shape: ${selectedShapeId}`}
        </p>
      </div>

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
