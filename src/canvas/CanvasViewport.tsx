import type { CSSProperties, ReactElement, RefObject } from "react";

// Provisional edge types for this step: the window, ruler and scrollable
// sizes. Later steps replace these with the geometry/rulers types once
// those modules exist, so each shape keeps a single definition.
export interface CanvasWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasScrollableSizePx {
  width: number;
  height: number;
}

export interface CanvasColumnRuler {
  labels: string;
  ticks: string;
}

export interface CanvasViewportProps {
  viewportRef: RefObject<HTMLElement | null>;
  probeRef: RefObject<HTMLDivElement | null>;
  rulerXRef: RefObject<HTMLDivElement | null>;
  rulerYRef: RefObject<HTMLDivElement | null>;
  showGrid: boolean;
  canvasStyle: CSSProperties;
  error: string | null;
  pictureText: string | null;
  renderedWindow: CanvasWindow | null;
  originX: number;
  originY: number;
  scrollableSizePx: CanvasScrollableSizePx;
  rulerWidth: number;
  charWidth: number;
  lineHeight: number;
  columnRuler: CanvasColumnRuler | null;
  rowRuler: string;
}

export function CanvasViewport({
  viewportRef,
  probeRef,
  rulerXRef,
  rulerYRef,
  showGrid,
  canvasStyle,
  error,
  pictureText,
  renderedWindow,
  originX,
  originY,
  scrollableSizePx,
  rulerWidth,
  charWidth,
  lineHeight,
  columnRuler,
  rowRuler,
}: CanvasViewportProps): ReactElement {
  return (
    <>
      <div className="canvas-metrics-probe" aria-hidden="true" ref={probeRef} style={canvasStyle}>
        {"MMMMMMMMMM\nMMMMMMMMMM"}
      </div>

      {error !== null ? (
        <div className="canvas-error-wrap">
          <p className="render-error" role="alert">
            {error}
          </p>
        </div>
      ) : null}

      <main
        aria-label="Diagram canvas"
        className={`canvas-viewport ${showGrid ? "has-grid" : ""}`}
        ref={viewportRef}
        tabIndex={0}
      >
        {pictureText !== null && renderedWindow !== null ? (
          <div
            className={`canvas-grid ${showGrid ? "show-rulers" : "hide-rulers"}`}
            style={canvasStyle}
          >
            {showGrid ? (
              <>
                <div className="ruler-corner" aria-hidden="true">
                  0,0
                </div>
                <div
                  className="ruler-x"
                  aria-hidden="true"
                  ref={rulerXRef}
                  style={{ width: scrollableSizePx.width }}
                >
                  <div className="ruler-x-slice" style={{ left: originX * charWidth }}>
                    <div>{columnRuler?.labels ?? ""}</div>
                    <div className="ruler-x-ticks">{columnRuler?.ticks ?? ""}</div>
                  </div>
                </div>
                <div
                  className="ruler-y"
                  aria-hidden="true"
                  ref={rulerYRef}
                  style={{
                    width: rulerWidth,
                    height: scrollableSizePx.height,
                  }}
                >
                  <div className="ruler-y-slice" style={{ top: originY * lineHeight }}>
                    {rowRuler}
                  </div>
                </div>
              </>
            ) : null}

            <div
              className="diagram-surface"
              style={{
                width: scrollableSizePx.width,
                height: scrollableSizePx.height,
              }}
            >
              <pre
                className="diagram-canvas"
                data-testid="diagram-output"
                style={{
                  left: originX * charWidth,
                  top: originY * lineHeight,
                }}
              >
                {pictureText}
              </pre>
            </div>
          </div>
        ) : null}
      </main>
    </>
  );
}
