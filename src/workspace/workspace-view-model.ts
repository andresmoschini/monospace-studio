import type {
  DescriptionConnectorShape,
  DescriptionEndpoint,
  DescriptionShape,
  DiagramSession,
} from "../session/diagram-session.ts";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import type { RenderOutcome } from "../canvas/viewport-outcome.ts";
import type { GenerationMode } from "../../shared/generate-contract.ts";
import { canDuplicateShape } from "../editing/create-shape.ts";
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
  editTextDisabled: boolean;
  rotateLineDisabled: boolean;
  creationToolsDisabled: boolean;
  duplicateDisabled: boolean;
  strokeDisabled: boolean;
  effectiveGenerationMode: GenerationMode;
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

const ACTIVE_TOOL_LABELS: Record<CreationTool, { label: string; shortcut: string }> = {
  select: { label: "Select", shortcut: "V" },
  box: { label: "Box", shortcut: "B" },
  line: { label: "Line", shortcut: "L" },
  connector: { label: "Connector", shortcut: "C" },
};

export function formatActiveTool(tool: CreationTool): string {
  const { label, shortcut } = ACTIVE_TOOL_LABELS[tool];
  return `${label} [${shortcut}]`;
}

function formatConnectorEnd(endpoint: DescriptionEndpoint): string {
  return endpoint.at.kind === "reference" ? `#${endpoint.at.shape}` : "free";
}

function formatConnectorSummary(shape: DescriptionConnectorShape): string {
  const from = formatConnectorEnd(shape.from);
  const to = formatConnectorEnd(shape.to);
  const endpoints = from === "free" && to === "free" ? "free" : `${from} → ${to}`;
  return `#${shape.id} · Connector · ${endpoints}`;
}

export function formatSelectionSummary(shape: DescriptionShape): string {
  switch (shape.kind) {
    case "box":
      return `#${shape.id} · Box · ${shape.size.width}×${shape.size.height}`;
    case "line":
      return `#${shape.id} · Line · len ${shape.len}`;
    case "connector":
      return formatConnectorSummary(shape);
  }
}

export function formatShapeCount(count: number): string {
  if (count <= 0) {
    return "Empty canvas";
  }
  return count === 1 ? "1 shape" : `${count} shapes`;
}

export function formatCanvasDimensions(rowCount: number, colCount: number): string {
  return `${rowCount} × ${colCount}`;
}
