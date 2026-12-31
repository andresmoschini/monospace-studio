import { Fragment, useMemo } from "react";
import type {
  CSSProperties,
  MouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  RefObject,
} from "react";
import type {
  DescriptionShape,
  PictureGeometry,
  Pos,
  WindowRect,
} from "../session/diagram-session.ts";
import type { GridBackgroundStyle, ScreenPoint, StageSize } from "./camera.ts";
import type { Camera } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";
import type { ColumnRuler } from "./rulers.ts";
import { selectionLines } from "./selection.ts";
import { CanvasOverlay } from "./CanvasOverlay.tsx";
import type { PointerState } from "./pointer-machine.ts";
import type { CanvasCursor } from "./pointer-overlay.ts";
import type { CreationTool } from "./pointer-creation.ts";
import type { ConnectorHoverPreview } from "./connector-snap.ts";

export interface CanvasViewportProps {
  viewportRef: RefObject<HTMLElement | null>;
  stageRef: RefObject<HTMLDivElement | null>;
  probeRef: RefObject<HTMLDivElement | null>;
  showGrid: boolean;
  canvasStyle: CSSProperties;
  gridBackgroundStyle: GridBackgroundStyle;
  error: string | null;
  pictureText: string | null;
  owners: (number | null)[][];
  selectedShapeId: number | null;
  selectedDescription?: DescriptionShape | null;
  renderedWindow: WindowRect | null;
  originX: number;
  originY: number;
  offsetPx: ScreenPoint;
  rulerWidth: number;
  columnRuler: ColumnRuler | null;
  rowRuler: string;
  isPanning: boolean;
  isSpacePressed: boolean;
  projectClientPoint: (clientX: number, clientY: number) => Pos | null;
  consumeSuppressedClick: (clientX: number, clientY: number) => boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
  connectorHover?: ConnectorHoverPreview | null;
  hoveredShapeId?: number | null;
  cursor?: CanvasCursor;
  onCellPress?: (cell: { row: number; column: number }) => void;
  onCellDoubleClick?: (cell: { row: number; column: number }) => void;
  pointerState?: PointerState;
  activeTool?: CreationTool;
  overlayGeometry?: PictureGeometry | null;
  overlayCamera?: Camera;
  overlayMetrics?: CellMetrics;
  overlayStageSize?: StageSize;
}

function viewportClassName(isPanning: boolean, isSpacePressed: boolean): string {
  if (isPanning) {
    return "canvas-viewport is-panning";
  }
  if (isSpacePressed) {
    return "canvas-viewport is-space-pan";
  }
  return "canvas-viewport";
}

function cellWithinWindow(
  pos: Pos | null,
  window: WindowRect | null,
): { row: number; column: number } | null {
  if (pos === null || window === null) {
    return null;
  }
  const localColumn = pos.x - window.x;
  const localRow = pos.y - window.y;
  if (localColumn < 0 || localRow < 0 || localColumn >= window.width || localRow >= window.height) {
    return null;
  }
  return { row: pos.y, column: pos.x };
}

export function CanvasViewport({
  viewportRef,
  stageRef,
  probeRef,
  showGrid,
  canvasStyle,
  gridBackgroundStyle,
  error,
  pictureText,
  owners,
  selectedShapeId,
  selectedDescription = null,
  renderedWindow,
  originX,
  originY,
  offsetPx,
  rulerWidth,
  columnRuler,
  rowRuler,
  isPanning,
  isSpacePressed,
  projectClientPoint,
  consumeSuppressedClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  connectorHover = null,
  hoveredShapeId = null,
  cursor = "default",
  onCellPress,
  onCellDoubleClick,
  pointerState = { kind: "idle" },
  activeTool = "select",
  overlayGeometry = null,
  overlayCamera = { panX: 0, panY: 0, zoomIndex: 0 },
  overlayMetrics = { charWidth: 10, lineHeight: 20 },
  overlayStageSize = { width: 0, height: 0 },
}: CanvasViewportProps): ReactElement {
  const selection = useMemo(
    () => (pictureText === null ? null : selectionLines(pictureText, owners, selectedShapeId)),
    [pictureText, owners, selectedShapeId],
  );
  function cellFromMouseEvent(
    event: MouseEvent<HTMLElement>,
  ): { row: number; column: number } | null {
    return cellWithinWindow(projectClientPoint(event.clientX, event.clientY), renderedWindow);
  }

  function handleStagePointerDown(event: ReactPointerEvent<HTMLElement>): void {
    if (event.button === 0) {
      viewportRef.current?.focus({ preventScroll: true });
    }
    onPointerDown(event);
  }

  function handleClick(event: MouseEvent<HTMLElement>): void {
    if (consumeSuppressedClick(event.clientX, event.clientY)) {
      return;
    }
    if (onCellPress === undefined) {
      return;
    }
    const cell = cellFromMouseEvent(event);
    if (cell !== null) {
      onCellPress(cell);
    }
  }

  function handleDoubleClick(event: MouseEvent<HTMLElement>): void {
    if (activeTool !== "select" || onCellDoubleClick === undefined) {
      return;
    }
    const cell = cellFromMouseEvent(event);
    if (cell !== null) {
      onCellDoubleClick(cell);
    }
  }

  const hasPicture = pictureText !== null && renderedWindow !== null;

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
        className={viewportClassName(isPanning, isSpacePressed)}
        ref={viewportRef}
        tabIndex={0}
      >
        <div
          className={`canvas-grid ${showGrid && hasPicture ? "show-rulers" : "hide-rulers"}`}
          style={canvasStyle}
        >
          {showGrid && hasPicture ? (
            <>
              <div className="ruler-corner" aria-hidden="true">
                {originX},{originY}
              </div>
              <div className="ruler-x" aria-hidden="true">
                <div
                  className="ruler-x-slice"
                  style={{ transform: `translate3d(${offsetPx.x}px, 0, 0)` }}
                >
                  <div>{columnRuler?.labels ?? ""}</div>
                  <div className="ruler-x-ticks">{columnRuler?.ticks ?? ""}</div>
                </div>
              </div>
              <div className="ruler-y" aria-hidden="true" style={{ width: rulerWidth }}>
                <div
                  className="ruler-y-slice"
                  style={{ transform: `translate3d(0, ${offsetPx.y}px, 0)` }}
                >
                  {rowRuler}
                </div>
              </div>
            </>
          ) : null}

          <div
            className={`diagram-stage ${showGrid ? "has-grid" : ""}`}
            data-pointer-state={pointerState.kind}
            data-active-tool={activeTool}
            data-origin-x={originX}
            data-origin-y={originY}
            data-testid="diagram-stage"
            ref={stageRef}
            style={{ ...(showGrid ? gridBackgroundStyle : undefined), cursor }}
            onPointerDown={handleStagePointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onPointerLeave={onPointerLeave}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          >
            {hasPicture ? (
              <pre
                className="diagram-canvas"
                data-testid="diagram-output"
                style={{
                  transform: `translate3d(${offsetPx.x}px, ${offsetPx.y}px, 0)`,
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
            ) : null}
            {hasPicture ? (
              <CanvasOverlay
                camera={overlayCamera}
                metrics={overlayMetrics}
                stageSize={overlayStageSize}
                geometry={overlayGeometry}
                selectedShapeId={selectedShapeId}
                selectedDescription={selectedDescription}
                activeTool={activeTool}
                pointerState={pointerState}
                hoveredShapeId={hoveredShapeId}
                connectorHover={connectorHover}
              />
            ) : null}
          </div>
        </div>
      </main>
    </>
  );
}
