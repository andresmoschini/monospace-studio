import type { ReactElement } from "react";

export interface CanvasZoomControlsProps {
  zoomPercent: number;
  canZoomOut: boolean;
  canZoomIn: boolean;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomIn: () => void;
  onCenterView: () => void;
}

export function CanvasZoomControls({
  zoomPercent,
  canZoomOut,
  canZoomIn,
  onZoomOut,
  onResetZoom,
  onZoomIn,
  onCenterView,
}: CanvasZoomControlsProps): ReactElement {
  return (
    <>
      <div className="canvas-zoom-controls" role="group" aria-label="Canvas zoom">
        <button
          type="button"
          className="zoom-step-btn"
          disabled={!canZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
          onClick={onZoomOut}
        >
          −
        </button>
        <button
          type="button"
          className="zoom-reset-btn"
          aria-label={`Reset zoom (${zoomPercent}%)`}
          title="Reset zoom to 100%"
          onClick={onResetZoom}
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className="zoom-step-btn"
          disabled={!canZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
          onClick={onZoomIn}
        >
          +
        </button>
      </div>

      <button
        type="button"
        className="tool-btn"
        onClick={onCenterView}
        title="Center diagram in view"
      >
        <span className="tool-icon" aria-hidden="true">
          ⌖
        </span>
        <span className="tool-label">Center view</span>
      </button>
    </>
  );
}
