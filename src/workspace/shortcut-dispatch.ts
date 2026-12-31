import type { DescriptionShape, DiagramSession } from "../session/diagram-session.ts";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import { resizeDeltaForKey } from "../editing/resize-shape.ts";
import type { ResizeDelta } from "../editing/resize-shape.ts";
import { zOrderActionForKey } from "../editing/z-order.ts";
import type { ZOrderAction } from "../editing/z-order.ts";
import { isEditableTarget, isInteractiveControlTarget, isTargetInside } from "../shortcuts.ts";
import { isMobileViewport } from "../ui/media.ts";
import type { MoveBy } from "./Toolbar.tsx";

export interface ShortcutHost {
  editingShapeId: number | null;
  handleCancelTextEdit: () => void;
  aiModalOpen?: boolean;
  handleCancelAiModal?: () => void;
  activeTool: CreationTool;
  onToolChange: (tool: CreationTool) => void;
  hasActiveSession: boolean;
  handleCreateCenteredShape: (tool: "box" | "line") => void;
  cancelPointerDrag?: () => boolean;
  roadmapOpen: boolean;
  closeRoadmap: () => void;
  selectedShapeId: number | null;
  setSelectedShapeId: (id: number | null) => void;
  runUserMutation: () => boolean;
  getSession: () => DiagramSession | null;
  findShape: (session: DiagramSession, id: number) => DescriptionShape | null;
  canUndo: boolean;
  canRedo: boolean;
  editTextDisabled: boolean;
  rotateLineDisabled: boolean;
  handleResizeShape: (by: ResizeDelta) => void;
  handleMoveShape: (by: MoveBy) => void;
  handleDeleteShape: () => void;
  handleEditText: () => void;
  handleRotateLine: () => void;
  handleZOrder: (action: ZOrderAction) => void;
  handleHistoryStep: (kind: "undo" | "redo") => void;
}

interface ShortcutContext {
  canMutate: boolean;
  key: string;
  plainModifier: boolean;
  creationToolActive: boolean;
  roadmapBlocksCanvas: boolean;
}

const ARROW_MOVES: Record<string, MoveBy> = {
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
};

function handleEscape(event: KeyboardEvent, host: ShortcutHost): void {
  if (host.editingShapeId !== null) {
    event.preventDefault();
    host.handleCancelTextEdit();
    return;
  }
  if (host.activeTool !== "select") {
    event.preventDefault();
    host.onToolChange("select");
    return;
  }
  if (host.roadmapOpen) {
    event.preventDefault();
    host.closeRoadmap();
    return;
  }
  if (host.selectedShapeId !== null) {
    event.preventDefault();
    host.setSelectedShapeId(null);
  }
}

function resizeDeltaFor(host: ShortcutHost, key: string): ResizeDelta | null {
  if (host.selectedShapeId === null) {
    return null;
  }
  const session = host.getSession();
  const shape = session === null ? null : host.findShape(session, host.selectedShapeId);
  return shape === null ? null : resizeDeltaForKey(shape, key);
}

function handleArrowKey(event: KeyboardEvent, host: ShortcutHost, ctx: ShortcutContext): void {
  if (
    !ctx.canMutate ||
    ctx.plainModifier ||
    host.selectedShapeId === null ||
    ctx.roadmapBlocksCanvas ||
    ctx.creationToolActive
  ) {
    return;
  }
  if (event.shiftKey) {
    const delta = resizeDeltaFor(host, ctx.key);
    if (delta === null) {
      return;
    }
    event.preventDefault();
    host.handleResizeShape(delta);
    return;
  }
  event.preventDefault();
  const move = ARROW_MOVES[ctx.key];
  if (move !== undefined) {
    host.handleMoveShape(move);
  }
}

function handleDeleteKey(event: KeyboardEvent, host: ShortcutHost, ctx: ShortcutContext): void {
  if (
    !ctx.canMutate ||
    ctx.plainModifier ||
    host.selectedShapeId === null ||
    ctx.roadmapBlocksCanvas ||
    ctx.creationToolActive
  ) {
    return;
  }
  event.preventDefault();
  host.handleDeleteShape();
}

function handleEnterKey(event: KeyboardEvent, host: ShortcutHost, ctx: ShortcutContext): void {
  if (host.activeTool === "box" || host.activeTool === "line") {
    if (
      !ctx.canMutate ||
      ctx.plainModifier ||
      event.shiftKey ||
      !host.hasActiveSession ||
      ctx.roadmapBlocksCanvas ||
      isInteractiveControlTarget(event.target)
    ) {
      return;
    }
    event.preventDefault();
    host.handleCreateCenteredShape(host.activeTool);
    return;
  }
  if (host.activeTool !== "select") {
    return;
  }
  if (
    !ctx.canMutate ||
    ctx.plainModifier ||
    event.shiftKey ||
    host.editTextDisabled ||
    ctx.roadmapBlocksCanvas ||
    isInteractiveControlTarget(event.target)
  ) {
    return;
  }
  event.preventDefault();
  host.handleEditText();
}

function handleToolKey(event: KeyboardEvent, host: ShortcutHost, ctx: ShortcutContext): void {
  if (event.repeat || ctx.plainModifier || event.shiftKey || ctx.roadmapBlocksCanvas) {
    return;
  }
  const key = ctx.key.toLowerCase();
  if (key === "v") {
    event.preventDefault();
    host.onToolChange("select");
    return;
  }
  if (key !== "b" && key !== "l" && key !== "c") {
    return;
  }
  if (!ctx.canMutate || !host.hasActiveSession) {
    return;
  }
  event.preventDefault();
  host.onToolChange(key === "b" ? "box" : key === "l" ? "line" : "connector");
}

function handleRotateKey(event: KeyboardEvent, host: ShortcutHost, ctx: ShortcutContext): void {
  if (
    event.repeat ||
    !ctx.canMutate ||
    ctx.plainModifier ||
    event.shiftKey ||
    host.rotateLineDisabled ||
    ctx.roadmapBlocksCanvas ||
    ctx.creationToolActive
  ) {
    return;
  }
  event.preventDefault();
  host.handleRotateLine();
}

function handleZOrderKey(
  event: KeyboardEvent,
  host: ShortcutHost,
  ctx: ShortcutContext,
  action: ZOrderAction,
): void {
  if (
    !ctx.canMutate ||
    ctx.plainModifier ||
    event.shiftKey ||
    host.selectedShapeId === null ||
    ctx.roadmapBlocksCanvas ||
    ctx.creationToolActive
  ) {
    return;
  }
  event.preventDefault();
  host.handleZOrder(action);
}

function handleHistoryKey(event: KeyboardEvent, host: ShortcutHost, canMutate: boolean): void {
  if (!((event.ctrlKey || event.metaKey) && !event.altKey)) {
    return;
  }
  const lower = event.key.toLowerCase();
  if (lower === "z" && !event.shiftKey) {
    if (canMutate && host.canUndo) {
      event.preventDefault();
      host.handleHistoryStep("undo");
    }
    return;
  }
  const redoCombo =
    (lower === "z" && event.shiftKey) ||
    (event.ctrlKey && !event.metaKey && lower === "y" && !event.shiftKey);
  if (redoCombo && canMutate && host.canRedo) {
    event.preventDefault();
    host.handleHistoryStep("redo");
  }
}

function handleCanvasKeyDown(event: KeyboardEvent, host: ShortcutHost): void {
  const canMutate = host.runUserMutation();
  const key = event.key;
  const ctx: ShortcutContext = {
    canMutate,
    key,
    plainModifier: event.ctrlKey || event.metaKey || event.altKey,
    creationToolActive: host.activeTool !== "select",
    roadmapBlocksCanvas:
      (host.roadmapOpen && isMobileViewport()) || isTargetInside(event.target, "#roadmap-drawer"),
  };
  if (key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight") {
    handleArrowKey(event, host, ctx);
    return;
  }
  if (key === "Delete" || key === "Backspace") {
    handleDeleteKey(event, host, ctx);
    return;
  }
  if (key === "Enter") {
    handleEnterKey(event, host, ctx);
    return;
  }
  if (key.toLowerCase() === "r") {
    handleRotateKey(event, host, ctx);
    return;
  }
  handleToolKey(event, host, ctx);
  const zOrderAction = zOrderActionForKey(key);
  if (zOrderAction !== null) {
    handleZOrderKey(event, host, ctx, zOrderAction);
    return;
  }
  handleHistoryKey(event, host, canMutate);
}

export function dispatchGlobalKeyDown(event: KeyboardEvent, host: ShortcutHost): void {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
    return;
  }
  if (host.aiModalOpen === true) {
    if (event.key === "Escape") {
      event.preventDefault();
      host.handleCancelAiModal?.();
    }
    return;
  }
  if (event.key === "Escape" && host.cancelPointerDrag?.() === true) {
    event.preventDefault();
    return;
  }
  if (event.key === "Escape") {
    handleEscape(event, host);
    return;
  }
  if (isEditableTarget(event.target) || host.editingShapeId !== null) {
    return;
  }
  handleCanvasKeyDown(event, host);
}
