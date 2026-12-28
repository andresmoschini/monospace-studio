import type { KeyboardEvent as ReactKeyboardEvent, ReactElement, RefObject } from "react";

export interface EditTextDialogProps {
  open: boolean;
  text: string;
  error: string | null;
  textEditorRef: RefObject<HTMLTextAreaElement | null>;
  mutationsLocked: boolean;
  onTextChange: (text: string) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onSave: () => void;
  onCancel: () => void;
}

export function EditTextDialog({
  open,
  text,
  error,
  textEditorRef,
  mutationsLocked,
  onTextChange,
  onKeyDown,
  onSave,
  onCancel,
}: EditTextDialogProps): ReactElement | null {
  if (!open) {
    return null;
  }
  return (
    <div className="text-editor-backdrop">
      <div
        className="text-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="text-editor-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="text-editor-title">Edit box text</h2>
        <textarea
          ref={textEditorRef}
          className="text-editor-input"
          aria-label="Box text"
          rows={5}
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
        />
        {error !== null ? (
          <p className="text-editor-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="text-editor-actions">
          <button type="button" disabled={mutationsLocked} onClick={onSave}>
            Save
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
