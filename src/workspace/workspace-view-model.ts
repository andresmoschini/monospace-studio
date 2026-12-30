import type { DescriptionShape, DiagramSession } from "../session/diagram-session.ts";
import type { RenderOutcome } from "../canvas/viewport-outcome.ts";
import type { GenerationMode } from "../../shared/generate-contract.ts";
import { canDuplicateShape } from "../editing/create-shape.ts";
import { isAttachableTargetShape } from "../editing/connector-endpoint.ts";
import type { ActiveEndpointPick } from "../editing/connector-endpoint.ts";
import { rowRulerDigitsForWindow } from "../canvas/camera.ts";
import type { ColumnRuler } from "../canvas/rulers.ts";
import { buildColumnRuler, buildRowRulerForDigits } from "../canvas/rulers.ts";

export interface ViewportDisplay {
  renderedWindow: RenderOutcome["window"];
  originX: number;
  originY: number;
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
  const rowCount = outcome.owners.length || renderedWindow?.height || 0;
  const colCount = outcome.owners[0]?.length ?? renderedWindow?.width ?? 0;
  const charWidth = outcome.metrics.charWidth;
  const lineHeight = outcome.metrics.lineHeight;
  const columnRuler =
    renderedWindow === null ? null : buildColumnRuler(originX, renderedWindow.width);
  const rowRuler =
    renderedWindow === null
      ? ""
      : buildRowRulerForDigits(
          originY,
          renderedWindow.height,
          rowRulerDigitsForWindow(renderedWindow),
        );
  return {
    renderedWindow,
    originX,
    originY,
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
  attachableTargetIds: number[];
  editTextDisabled: boolean;
  rotateLineDisabled: boolean;
  creationToolsDisabled: boolean;
  duplicateDisabled: boolean;
  strokeDisabled: boolean;
  effectiveGenerationMode: GenerationMode;
}

function attachableTargets(
  activeSession: DiagramSession | null,
  shapesById: ReadonlyMap<number, DescriptionShape>,
): number[] {
  if (activeSession === null) {
    return [];
  }
  const attachableTargetIds: number[] = [];
  for (const shape of shapesById.values()) {
    if (isAttachableTargetShape(shape)) {
      attachableTargetIds.push(shape.id);
    }
  }
  return attachableTargetIds;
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
  const attachableTargetIds = attachableTargets(activeSession, shapesById);
  const editTextDisabled = selectedShape?.kind !== "box";
  const rotateLineDisabled = selectedShape?.kind !== "line";
  const creationToolsDisabled = activeSession === null;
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
    attachableTargetIds,
    editTextDisabled,
    rotateLineDisabled,
    creationToolsDisabled,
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
  activeEndpointPick: ActiveEndpointPick | null;
}

export function derivePickModeBanner(input: PickModeBannerInput): string | null {
  const { activeEndpointPick } = input;
  if (activeEndpointPick !== null) {
    const endLabel = activeEndpointPick.end === "from" ? "From" : "To";
    return activeEndpointPick.mode === "attach"
      ? `Click a box or line to attach ${endLabel} (Esc to cancel)`
      : `Click a different box or line for ${endLabel} target (Esc to cancel)`;
  }
  return null;
}
