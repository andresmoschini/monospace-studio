import type { DescriptionShape, DiagramSession } from "../session/diagram-session.ts";
import type { RenderOutcome } from "../canvas/viewport-outcome.ts";
import type { GenerationMode } from "../../shared/generate-contract.ts";
import { canDuplicateShape } from "../editing/create-shape.ts";
import { isAttachableTargetShape } from "../editing/connector-endpoint.ts";
import type { ActiveEndpointPick } from "../editing/connector-endpoint.ts";
import type { ColumnRuler } from "../canvas/rulers.ts";
import { buildColumnRuler, buildRowRulerForRange } from "../canvas/rulers.ts";

export interface ViewportDisplay {
  renderedWindow: RenderOutcome["window"];
  originX: number;
  originY: number;
  contentMinX: number;
  contentMinY: number;
  rowCount: number;
  colCount: number;
  charWidth: number;
  lineHeight: number;
  columnRuler: ColumnRuler | null;
  rowRuler: string;
}

export function deriveViewportDisplay(outcome: RenderOutcome): ViewportDisplay {
  const renderedWindow = outcome.window;
  const originX = renderedWindow?.x ?? 0;
  const originY = renderedWindow?.y ?? 0;
  const contentMinX = outcome.contentMin.x;
  const contentMinY = outcome.contentMin.y;
  const rowCount = outcome.owners.length || renderedWindow?.height || 0;
  const colCount = outcome.owners[0]?.length ?? renderedWindow?.width ?? 0;
  const charWidth = outcome.metrics.charWidth;
  const lineHeight = outcome.metrics.lineHeight;
  const columnRuler =
    renderedWindow === null ? null : buildColumnRuler(originX, renderedWindow.width);
  const rowRuler =
    renderedWindow === null
      ? ""
      : buildRowRulerForRange(
          originY,
          renderedWindow.height,
          contentMinY,
          contentMinY + outcome.extentCells.height,
        );
  return {
    renderedWindow,
    originX,
    originY,
    contentMinX,
    contentMinY,
    rowCount,
    colCount,
    charWidth,
    lineHeight,
    columnRuler,
    rowRuler,
  };
}

export interface SelectionFlagsInput {
  shapesById: ReadonlyMap<number, DescriptionShape>;
  selectedShapeId: number | null;
  activeSession: DiagramSession | null;
  outcome: RenderOutcome;
  generationMode: GenerationMode;
  isGenerating: boolean;
}

export interface SelectionFlags {
  hasShapes: boolean;
  clearDisabled: boolean;
  copyDisabled: boolean;
  deleteDisabled: boolean;
  selectedShape: DescriptionShape | null;
  boxCount: number;
  attachableTargetIds: number[];
  editTextDisabled: boolean;
  rotateLineDisabled: boolean;
  addBoxDisabled: boolean;
  addLineDisabled: boolean;
  addConnectorDisabled: boolean;
  duplicateDisabled: boolean;
  strokeDisabled: boolean;
  effectiveGenerationMode: GenerationMode;
}

interface ShapeSummary {
  boxCount: number;
  attachableTargetIds: number[];
}

function summarizeShapes(
  activeSession: DiagramSession | null,
  shapesById: ReadonlyMap<number, DescriptionShape>,
): ShapeSummary {
  if (activeSession === null) {
    return { boxCount: 0, attachableTargetIds: [] };
  }
  let boxCount = 0;
  const attachableTargetIds: number[] = [];
  for (const shape of shapesById.values()) {
    if (shape.kind === "box") {
      boxCount += 1;
    }
    if (isAttachableTargetShape(shape)) {
      attachableTargetIds.push(shape.id);
    }
  }
  return { boxCount, attachableTargetIds };
}

export function deriveSelectionFlags(args: SelectionFlagsInput): SelectionFlags {
  const { shapesById, selectedShapeId, activeSession, outcome, generationMode, isGenerating } =
    args;
  const hasShapes = activeSession !== null && shapesById.size > 0;
  const clearDisabled = !hasShapes;
  const copyDisabled = !hasShapes || outcome.picture === null;
  const deleteDisabled = activeSession === null || selectedShapeId === null;
  const selectedShape: DescriptionShape | null =
    activeSession !== null && selectedShapeId !== null
      ? (shapesById.get(selectedShapeId) ?? null)
      : null;
  const { boxCount, attachableTargetIds } = summarizeShapes(activeSession, shapesById);
  const editTextDisabled = selectedShape?.kind !== "box";
  const rotateLineDisabled = selectedShape?.kind !== "line";
  const addBoxDisabled = activeSession === null;
  const addLineDisabled = activeSession === null;
  const addConnectorDisabled = activeSession === null || boxCount < 2;
  const duplicateDisabled =
    activeSession === null || selectedShape === null || !canDuplicateShape(selectedShape);
  const strokeDisabled = activeSession === null || selectedShape === null || isGenerating;
  const effectiveGenerationMode: GenerationMode = hasShapes ? generationMode : "replace";
  return {
    hasShapes,
    clearDisabled,
    copyDisabled,
    deleteDisabled,
    selectedShape,
    boxCount,
    attachableTargetIds,
    editTextDisabled,
    rotateLineDisabled,
    addBoxDisabled,
    addLineDisabled,
    addConnectorDisabled,
    duplicateDisabled,
    strokeDisabled,
    effectiveGenerationMode,
  };
}

export interface HistoryAvailability {
  canUndo: boolean;
  canRedo: boolean;
}

export function readHistoryAvailability(activeSession: DiagramSession | null): HistoryAvailability {
  let canUndo = false;
  let canRedo = false;
  if (activeSession !== null) {
    try {
      canUndo = activeSession.canUndo();
    } catch {
      canUndo = false;
    }
    try {
      canRedo = activeSession.canRedo();
    } catch {
      canRedo = false;
    }
  }
  return { canUndo, canRedo };
}

export interface OwnersSummary {
  rows: number;
  columns: number;
  originX: number;
  originY: number;
}

export function deriveOwnersSummary(
  outcome: RenderOutcome,
  renderedWindow: RenderOutcome["window"],
): OwnersSummary | null {
  return outcome.picture !== null && renderedWindow !== null
    ? {
        rows: outcome.owners.length,
        columns: outcome.owners[0]?.length ?? 0,
        originX: renderedWindow.x,
        originY: renderedWindow.y,
      }
    : null;
}

export interface PickModeBannerInput {
  addConnectorMode: boolean;
  connectorSourceId: number | null;
  activeEndpointPick: ActiveEndpointPick | null;
}

export function derivePickModeBanner(input: PickModeBannerInput): string | null {
  const { addConnectorMode, connectorSourceId, activeEndpointPick } = input;
  if (addConnectorMode) {
    return connectorSourceId === null
      ? "Click source box (Esc to cancel)"
      : "Click target box (Esc to cancel)";
  }
  if (activeEndpointPick !== null) {
    const endLabel = activeEndpointPick.end === "from" ? "From" : "To";
    return activeEndpointPick.mode === "attach"
      ? `Click a box or line to attach ${endLabel} (Esc to cancel)`
      : `Click a different box or line for ${endLabel} target (Esc to cancel)`;
  }
  return null;
}
