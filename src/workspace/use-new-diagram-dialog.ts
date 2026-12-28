import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

export interface UseNewDiagramDialogOptions {
  runUserMutation: (action?: () => void) => boolean;
  hasShapes: boolean;
  startNewDiagram: () => void;
}

export interface NewDiagramDialogState {
  open: boolean;
  cancelRef: RefObject<HTMLButtonElement | null>;
  dialogRef: RefObject<HTMLDivElement | null>;
  closeNewDiagramModal: (restoreFocus: boolean) => void;
  handleNewDiagramClick: () => void;
  handleCancelNewDiagram: () => void;
  handleConfirmNewDiagram: () => void;
}

// Spec 0026: New diagram opens a confirmation modal when a diagram exists, and starts an empty
// session directly otherwise. Focus moves into the modal on open and returns to the trigger only
// after a cancel-driven close.
export function useNewDiagramDialog({
  runUserMutation,
  hasShapes,
  startNewDiagram,
}: UseNewDiagramDialogOptions): NewDiagramDialogState {
  const [open, setOpen] = useState<boolean>(false);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef<boolean>(false);

  function closeNewDiagramModal(restoreFocus: boolean): void {
    shouldRestoreFocusRef.current = restoreFocus;
    if (!restoreFocus) {
      previousFocusRef.current = null;
    }
    setOpen(false);
  }

  function handleNewDiagramClick(): void {
    if (!runUserMutation()) {
      return;
    }
    if (hasShapes) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
      return;
    }
    startNewDiagram();
  }

  function handleCancelNewDiagram(): void {
    closeNewDiagramModal(true);
  }

  function handleConfirmNewDiagram(): void {
    if (!runUserMutation()) {
      return;
    }
    startNewDiagram();
  }

  useEffect(() => {
    if (open) {
      cancelRef.current?.focus();
      return;
    }
    // The shell is inert while the modal is open; restore focus only after the commit that
    // removes inert, or the browser ignores the focus call.
    if (shouldRestoreFocusRef.current) {
      shouldRestoreFocusRef.current = false;
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previousFocus !== null && previousFocus.isConnected) {
        previousFocus.focus();
      }
    }
  }, [open]);

  return {
    open,
    cancelRef,
    dialogRef,
    closeNewDiagramModal,
    handleNewDiagramClick,
    handleCancelNewDiagram,
    handleConfirmNewDiagram,
  };
}
