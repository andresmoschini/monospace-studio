import type { ReactElement } from "react";
import { GridIcon } from "../ui/icons.tsx";
import { CanvasZoomControls } from "./CanvasZoomControls.tsx";

export interface CameraControlsProps {
  zoomPercent: number;
  canZoomOut: boolean;
  canZoomIn: boolean;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomIn: () => void;
  onCenterView: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
}

export function CameraControls({
  zoomPercent,
  canZoomOut,
  canZoomIn,
  onZoomOut,
  onResetZoom,
  onZoomIn,
  onCenterView,
  showGrid,
  onToggleGrid,
}: CameraControlsProps): ReactElement {
  return (
    <div className="camera-controls" role="group" aria-label="Camera controls">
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
        className={`camera-grid-toggle ${showGrid ? "is-active" : ""}`}
        aria-pressed={showGrid}
        onClick={onToggleGrid}
        title="Toggle drafting dot grid and cell rulers (G)"
        aria-keyshortcuts="G"
      >
        <span className="tool-icon" aria-hidden="true">
          <GridIcon />
        </span>
        <span className="tool-label">Grid &amp; Rulers</span>
      </button>
    </div>
  );
}
