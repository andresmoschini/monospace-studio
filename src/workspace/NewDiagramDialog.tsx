import type { ReactElement, RefObject } from "react";

export interface NewDiagramDialogProps {
  open: boolean;
  cancelRef: RefObject<HTMLButtonElement | null>;
  dialogRef: RefObject<HTMLDivElement | null>;
  mutationsLocked: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function NewDiagramDialog({
  open,
  cancelRef,
  dialogRef,
  mutationsLocked,
  onCancel,
  onConfirm,
}: NewDiagramDialogProps): ReactElement | null {
  if (!open) {
    return null;
  }
  return (
    <div className="text-editor-backdrop">
      <div
        ref={dialogRef}
        className="text-editor-dialog new-diagram-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-diagram-title"
      >
        <h2 id="new-diagram-title">New empty diagram</h2>
        <p>
          Replace the current diagram with an empty canvas? This discards the current drawing and
          its undo history.
        </p>
        <div className="text-editor-actions">
          <button ref={cancelRef} type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" disabled={mutationsLocked} onClick={onConfirm}>
            Start empty diagram
          </button>
        </div>
      </div>
    </div>
  );
}
