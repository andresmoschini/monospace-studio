import type { ReactElement } from "react";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import type { DescriptionShape } from "../session/diagram-session.ts";
import { CameraControls } from "./CameraControls.tsx";
import {
  formatActiveTool,
  formatCanvasDimensions,
  formatSelectionSummary,
  formatShapeCount,
} from "./workspace-view-model.ts";

export interface StatusBarProps {
  activeTool: CreationTool;
  selectedShape: DescriptionShape | null;
  shapeCount: number;
  rowCount: number;
  colCount: number;
  zoomPercent: number;
  canZoomOut: boolean;
  canZoomIn: boolean;
  showGrid: boolean;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomIn: () => void;
  onCenterView: () => void;
  onToggleGrid: () => void;
}

export function StatusBar({
  activeTool,
  selectedShape,
  shapeCount,
  rowCount,
  colCount,
  zoomPercent,
  canZoomOut,
  canZoomIn,
  showGrid,
  onZoomOut,
  onResetZoom,
  onZoomIn,
  onCenterView,
  onToggleGrid,
}: StatusBarProps): ReactElement {
  const selectionLabel =
    selectedShape === null ? formatShapeCount(shapeCount) : formatSelectionSummary(selectedShape);
  return (
    <footer className="status-bar">
      <div className="status-bar-left">
        <span className="status-live-dot" aria-hidden="true" />
        <span className="status-item status-tool" data-testid="status-tool">
          {formatActiveTool(activeTool)}
        </span>
        <span className="status-sep" aria-hidden="true">
          |
        </span>
        <span className="status-item status-selection" data-testid="status-selection">
          {selectionLabel}
        </span>
      </div>

      <div className="status-bar-right">
        <span className="status-item status-mono" data-testid="canvas-dimensions">
          {formatCanvasDimensions(rowCount, colCount)}
        </span>
        <span className="status-sep" aria-hidden="true">
          |
        </span>
        <CameraControls
          zoomPercent={zoomPercent}
          canZoomOut={canZoomOut}
          canZoomIn={canZoomIn}
          onZoomOut={onZoomOut}
          onResetZoom={onResetZoom}
          onZoomIn={onZoomIn}
          onCenterView={onCenterView}
          showGrid={showGrid}
          onToggleGrid={onToggleGrid}
        />
      </div>
    </footer>
  );
}
