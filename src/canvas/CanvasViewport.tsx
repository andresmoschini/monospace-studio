import { Fragment, useMemo, useState } from "react";
import type { CSSProperties, MouseEvent, ReactElement, RefObject } from "react";
import type { WindowRect } from "../session/diagram-session.ts";
import { cellAtPoint } from "./geometry.ts";
import type { ScrollableSizePx } from "./geometry.ts";
import type { ColumnRuler } from "./rulers.ts";
import { selectionLines, shapeIdAtCell } from "./selection.ts";

export interface CanvasViewportProps {
  viewportRef: RefObject<HTMLElement | null>;
  probeRef: RefObject<HTMLDivElement | null>;
  rulerXRef: RefObject<HTMLDivElement | null>;
  rulerYRef: RefObject<HTMLDivElement | null>;
  showGrid: boolean;
  canvasStyle: CSSProperties;
  error: string | null;
  pictureText: string | null;
  owners: (number | null)[][];
  selectedShapeId: number | null;
  renderedWindow: WindowRect | null;
  originX: number;
  originY: number;
  contentMinX: number;
  contentMinY: number;
  scrollableSizePx: ScrollableSizePx;
  rulerWidth: number;
  charWidth: number;
  lineHeight: number;
  columnRuler: ColumnRuler | null;
  rowRuler: string;
  onCellPress?: (cell: { row: number; column: number }) => void;
  onCellDoubleClick?: (cell: { row: number; column: number }) => void;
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
  owners,
  selectedShapeId,
  renderedWindow,
  originX,
  originY,
  contentMinX,
  contentMinY,
  scrollableSizePx,
  rulerWidth,
  charWidth,
  lineHeight,
  columnRuler,
  rowRuler,
  onCellPress,
  onCellDoubleClick,
}: CanvasViewportProps): ReactElement {
  const selection = useMemo(
    () => (pictureText === null ? null : selectionLines(pictureText, owners, selectedShapeId)),
    [pictureText, owners, selectedShapeId],
  );
  const [hoveredTarget, setHoveredTarget] = useState<{
    owners: (number | null)[][];
    window: WindowRect;
  } | null>(null);
  const isOverShape =
    onCellPress !== undefined &&
    hoveredTarget !== null &&
    hoveredTarget.owners === owners &&
    hoveredTarget.window === renderedWindow;

  function cellFromMouseEvent(
    event: MouseEvent<HTMLPreElement>,
  ): { row: number; column: number } | null {
    if (renderedWindow === null) {
      return null;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const computed = getComputedStyle(event.currentTarget);
    const paddingLeft = Number.parseFloat(computed.paddingLeft);
    const paddingTop = Number.parseFloat(computed.paddingTop);
    const contentLeft = rect.left + (Number.isFinite(paddingLeft) ? paddingLeft : 0);
    const contentTop = rect.top + (Number.isFinite(paddingTop) ? paddingTop : 0);
    return cellAtPoint({
      pointerX: event.clientX,
      pointerY: event.clientY,
      contentLeft,
      contentTop,
      charWidth,
      lineHeight,
      window: renderedWindow,
    });
  }

  function handlePress(event: MouseEvent<HTMLPreElement>): void {
    if (onCellPress === undefined) {
      return;
    }
    const cell = cellFromMouseEvent(event);
    if (cell !== null) {
      onCellPress(cell);
    }
  }

  function handleDoubleClick(event: MouseEvent<HTMLPreElement>): void {
    if (onCellDoubleClick === undefined) {
      return;
    }
    const cell = cellFromMouseEvent(event);
    if (cell !== null) {
      onCellDoubleClick(cell);
    }
  }

  function handleMouseMove(event: MouseEvent<HTMLPreElement>): void {
    if (onCellPress === undefined || renderedWindow === null) {
      setHoveredTarget((current) => (current === null ? current : null));
      return;
    }
    const cell = cellFromMouseEvent(event);
    const shapeId = cell === null ? null : shapeIdAtCell(owners, renderedWindow, cell);
    setHoveredTarget((current) => {
      if (shapeId === null) {
        return current === null ? current : null;
      }
      if (current !== null && current.owners === owners && current.window === renderedWindow) {
        return current;
      }
      return { owners, window: renderedWindow };
    });
  }

  function handleMouseLeave(): void {
    setHoveredTarget((current) => (current === null ? current : null));
  }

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
                  {contentMinX},{contentMinY}
                </div>
                <div
                  className="ruler-x"
                  aria-hidden="true"
                  ref={rulerXRef}
                  style={{ width: scrollableSizePx.width }}
                >
                  <div
                    className="ruler-x-slice"
                    style={{ left: (originX - contentMinX) * charWidth }}
                  >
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
                  <div
                    className="ruler-y-slice"
                    style={{ top: (originY - contentMinY) * lineHeight }}
                  >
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
                className={isOverShape ? "diagram-canvas has-clickable-cell" : "diagram-canvas"}
                data-testid="diagram-output"
                onClick={handlePress}
                onDoubleClick={handleDoubleClick}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                style={{
                  left: (originX - contentMinX) * charWidth,
                  top: (originY - contentMinY) * lineHeight,
                }}
              >
                {selection === null
                  ? pictureText
                  : selection.map((runs, lineIndex) => (
                      <Fragment key={lineIndex}>
                        {runs.map((run, runIndex) =>
                          run.selected ? (
                            <mark key={runIndex} className="diagram-selection">
                              {run.text}
                            </mark>
                          ) : (
                            run.text
                          ),
                        )}
                        {lineIndex < selection.length - 1 ? "\n" : null}
                      </Fragment>
                    ))}
              </pre>
            </div>
          </div>
        ) : null}
      </main>
    </>
  );
}
