import type { DescriptionShape, DiagramSession } from "../session/diagram-session.ts";
import type { CreationTool } from "../canvas/pointer-creation.ts";
import { resizeDeltaForKey } from "../editing/resize-shape.ts";
import type { ResizeDelta } from "../editing/resize-shape.ts";
import type { ZOrderAction } from "../editing/z-order.ts";
import {
  consumeShortcut,
  focusedCanvasElement,
  isEditableTarget,
  isInteractiveControlTarget,
  isTargetInside,
} from "../shortcuts.ts";
import { isMobileViewport } from "../ui/media.ts";
import type { MoveBy } from "./Toolbar.tsx";
import { cycleShapeSelection, findShortcutBinding } from "./shortcut-bindings.ts";
import type { ShortcutAction, WorkspaceShortcut } from "./shortcut-bindings.ts";

export interface ShortcutHost {
  editingShapeId: number | null;
  handleCancelTextEdit: () => void;
  aiModalOpen: boolean;
  handleCancelAiModal: () => void;
  activeTool: CreationTool;
  onToolChange: (tool: CreationTool) => void;
  hasActiveSession: boolean;
  handleCreateCenteredShape: (tool: "box" | "line") => void;
  cancelPointerDrag: () => boolean;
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
  shapesById: ReadonlyMap<number, DescriptionShape>;
  handleDuplicate: () => void;
  handleSwapEnds: () => void;
  workspaceActions: Record<WorkspaceShortcut, () => void>;
}

const ARROW_MOVES: Record<string, MoveBy | undefined> = {
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
};

function handleEscape(event: KeyboardEvent, host: ShortcutHost): void {
  if (host.cancelPointerDrag()) {
    consumeShortcut(event);
  } else if (host.aiModalOpen) {
    consumeShortcut(event, host.handleCancelAiModal);
  } else if (host.editingShapeId !== null) {
    consumeShortcut(event, host.handleCancelTextEdit);
  } else if (host.roadmapOpen && isMobileViewport()) {
    consumeShortcut(event, host.closeRoadmap);
  } else if (host.activeTool !== "select") {
    consumeShortcut(event, () => host.onToolChange("select"));
  } else if (host.selectedShapeId !== null) {
    consumeShortcut(event, () => host.setSelectedShapeId(null));
  } else if (host.roadmapOpen) {
    consumeShortcut(event, host.closeRoadmap);
  } else {
    // Release canvas focus only after the dismissal cascade has nothing left to do.
    focusedCanvasElement()?.blur();
  }
}

function handleArrowKey(event: KeyboardEvent, host: ShortcutHost, selectedId: number): void {
  if (event.shiftKey) {
    const session = host.getSession();
    const shape = session === null ? null : host.findShape(session, selectedId);
    const delta = shape === null ? null : resizeDeltaForKey(shape, event.key);
    if (delta !== null) {
      consumeShortcut(event, () => host.handleResizeShape(delta));
    }
    return;
  }
  const move = ARROW_MOVES[event.key];
  if (move !== undefined) {
    consumeShortcut(event, () => host.handleMoveShape(move));
  }
}

function handleEnterKey(event: KeyboardEvent, host: ShortcutHost): void {
  if (isInteractiveControlTarget(event.target)) {
    return;
  }
  const tool = host.activeTool;
  if ((tool === "box" || tool === "line") && host.hasActiveSession) {
    consumeShortcut(event, () => host.handleCreateCenteredShape(tool));
  } else if (tool === "select" && !host.editTextDisabled) {
    consumeShortcut(event, host.handleEditText);
  }
}

function handleCanvasTab(event: KeyboardEvent, host: ShortcutHost): void {
  const focused = focusedCanvasElement();
  if (focused === null || isEditableTarget(focused) || host.shapesById.size === 0) {
    return;
  }
  // Map order follows the session's shape order, including shapes outside the viewport.
  const ids = [...host.shapesById.keys()];
  const nextId = cycleShapeSelection(ids, host.selectedShapeId, event.shiftKey ? -1 : 1);
  consumeShortcut(event, () => host.setSelectedShapeId(nextId));
}

function handleCanvasKeyDown(
  event: KeyboardEvent,
  host: ShortcutHost,
  action: ShortcutAction,
): void {
  const canMutate = host.runUserMutation();
  if (action.kind === "history") {
    const available = action.step === "undo" ? host.canUndo : host.canRedo;
    if (canMutate && available) {
      consumeShortcut(event, () => host.handleHistoryStep(action.step));
    }
    return;
  }
  if ((host.roadmapOpen && isMobileViewport()) || isTargetInside(event.target, "#roadmap-drawer")) {
    return;
  }
  if (action.kind === "tab") {
    handleCanvasTab(event, host);
    return;
  }
  if (action.kind === "workspace") {
    consumeShortcut(event, host.workspaceActions[action.action]);
    return;
  }
  if (action.kind === "duplicate") {
    // Suppress the bookmark shortcut even if there is nothing to duplicate.
    consumeShortcut(event, canMutate ? host.handleDuplicate : undefined);
    return;
  }
  if (action.kind === "tool") {
    if (action.tool === "select" || (canMutate && host.hasActiveSession)) {
      consumeShortcut(event, () => host.onToolChange(action.tool));
    }
    return;
  }
  if (!canMutate) {
    return;
  }
  if (action.kind === "enter") {
    handleEnterKey(event, host);
    return;
  }
  if (host.activeTool === "select") {
    handleSelectionKey(event, host, action);
  }
}

function handleSelectionKey(
  event: KeyboardEvent,
  host: ShortcutHost,
  action: ShortcutAction,
): void {
  if (action.kind === "rotate" && !host.rotateLineDisabled) {
    consumeShortcut(event, host.handleRotateLine);
    return;
  }
  const selectedId = host.selectedShapeId;
  if (selectedId === null) {
    return;
  }
  switch (action.kind) {
    case "arrow":
      handleArrowKey(event, host, selectedId);
      break;
    case "delete":
      consumeShortcut(event, host.handleDeleteShape);
      break;
    case "zOrder":
      consumeShortcut(event, () => host.handleZOrder(action.order));
      break;
    case "swapEnds":
      if (host.shapesById.get(selectedId)?.kind === "connector") {
        consumeShortcut(event, host.handleSwapEnds);
      }
      break;
  }
}

export function dispatchGlobalKeyDown(event: KeyboardEvent, host: ShortcutHost): void {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
    return;
  }
  const action = findShortcutBinding(event);
  if (action?.kind === "escape") {
    handleEscape(event, host);
    return;
  }
  if (
    action === undefined ||
    host.aiModalOpen ||
    host.editingShapeId !== null ||
    isEditableTarget(event.target)
  ) {
    return;
  }
  handleCanvasKeyDown(event, host, action);
}
