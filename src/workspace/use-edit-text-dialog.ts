import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import type {
  DescriptionShape,
  DiagramSession,
  PerformResult,
} from "../session/diagram-session.ts";

export interface UseEditTextDialogOptions {
  runUserMutation: (action?: () => void) => boolean;
  getSession: () => DiagramSession | null;
  selectedShapeId: number | null;
  findShape: (session: DiagramSession, id: number) => DescriptionShape | null;
  settleRecordedStep: (
    session: DiagramSession,
    touched: number | "whole",
    selection: "keep" | "follow",
  ) => boolean;
}

export interface EditTextDialogState {
  editingShapeId: number | null;
  editingText: string;
  editingError: string | null;
  textEditorRef: RefObject<HTMLTextAreaElement | null>;
  setEditingText: (text: string) => void;
  resetTextEditor: () => void;
  openTextEditorForBox: (shape: DescriptionShape) => void;
  closeTextEditor: () => void;
  handleEditText: () => void;
  handleSaveTextEdit: () => void;
  handleCancelTextEdit: () => void;
  handleTextEditorKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

// Edit box text modal: its open shape, draft text and inline error, with focus entering the
// textarea on open and returning to the previous element only after a cancel-driven close.
export function useEditTextDialog({
  runUserMutation,
  getSession,
  selectedShapeId,
  findShape,
  settleRecordedStep,
}: UseEditTextDialogOptions): EditTextDialogState {
  const [editingShapeId, setEditingShapeId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState<string>("");
  const [editingError, setEditingError] = useState<string | null>(null);
  const textEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef<boolean>(false);

  const resetTextEditor = useCallback((): void => {
    shouldRestoreFocusRef.current = false;
    previousFocusRef.current = null;
    setEditingShapeId(null);
    setEditingText("");
    setEditingError(null);
  }, []);

  function openTextEditorForBox(shape: DescriptionShape): void {
    if (shape.kind !== "box") {
      return;
    }
    if (editingShapeId === null) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    shouldRestoreFocusRef.current = false;
    setEditingShapeId(shape.id);
    setEditingText(shape.text ?? "");
    setEditingError(null);
  }

  function closeTextEditor(): void {
    shouldRestoreFocusRef.current = true;
    setEditingShapeId(null);
    setEditingText("");
    setEditingError(null);
  }

  function handleEditText(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || selectedShapeId === null) {
      return;
    }
    const shape = findShape(session, selectedShapeId);
    if (shape !== null) {
      openTextEditorForBox(shape);
    }
  }

  function handleCancelTextEdit(): void {
    closeTextEditor();
  }

  function handleSaveTextEdit(): void {
    if (!runUserMutation()) {
      return;
    }
    const session = getSession();
    if (session === null || editingShapeId === null) {
      return;
    }
    const text = editingText === "" ? null : editingText;
    let result: PerformResult;
    try {
      result = session.perform({ kind: "setText", id: editingShapeId, text });
    } catch (error) {
      setEditingError(String(error));
      return;
    }
    if (result.kind === "invalid") {
      setEditingError(result.reason);
      return;
    }
    closeTextEditor();
    if (result.kind === "noop") {
      return;
    }
    settleRecordedStep(session, result.affected, "keep");
  }

  function handleTextEditorKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (
      event.key === "Enter" &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault();
      event.stopPropagation();
      handleSaveTextEdit();
    }
  }

  useEffect(() => {
    if (editingShapeId !== null) {
      textEditorRef.current?.focus();
      return;
    }
    if (shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false;
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previousFocus !== null && previousFocus.isConnected) {
        previousFocus.focus();
      }
    }
  }, [editingShapeId]);

  return {
    editingShapeId,
    editingText,
    editingError,
    textEditorRef,
    setEditingText,
    resetTextEditor,
    openTextEditorForBox,
    closeTextEditor,
    handleEditText,
    handleSaveTextEdit,
    handleCancelTextEdit,
    handleTextEditorKeyDown,
  };
}
