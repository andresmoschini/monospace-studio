import type { ReactElement } from "react";

export interface ToolPaletteProps {
  addBoxDisabled: boolean;
  addLineDisabled: boolean;
  rotateLineDisabled: boolean;
  addConnectorDisabled: boolean;
  addConnectorActive: boolean;
  rotateShortcut: string;
  mutationsLocked: boolean;
  onAddBox: () => void;
  onAddLine: () => void;
  onRotateLine: () => void;
  onAddConnector: () => void;
}

export function ToolPalette({
  addBoxDisabled,
  addLineDisabled,
  rotateLineDisabled,
  addConnectorDisabled,
  addConnectorActive,
  rotateShortcut,
  mutationsLocked,
  onAddBox,
  onAddLine,
  onRotateLine,
  onAddConnector,
}: ToolPaletteProps): ReactElement {
  return (
    <>
      <button
        type="button"
        className="tool-btn"
        disabled={addBoxDisabled || mutationsLocked}
        onClick={onAddBox}
        title="Add a box centered in the visible canvas"
      >
        <span className="tool-icon" aria-hidden="true">
          ＋
        </span>
        <span className="tool-label">Add box</span>
      </button>
      <button
        type="button"
        className="tool-btn"
        disabled={addLineDisabled || mutationsLocked}
        onClick={onAddLine}
        title="Add a vertical line centered in the visible canvas"
      >
        <span className="tool-icon" aria-hidden="true">
          │
        </span>
        <span className="tool-label">Add line</span>
      </button>
      <button
        type="button"
        className="tool-btn"
        disabled={rotateLineDisabled || mutationsLocked}
        onClick={onRotateLine}
        aria-keyshortcuts="r"
        title="Rotate the selected line between vertical and horizontal (R)"
      >
        <span className="tool-icon" aria-hidden="true">
          ↻
        </span>
        <span className="tool-label">Rotate line</span>
        <kbd className="tool-shortcut" aria-hidden="true">
          {rotateShortcut}
        </kbd>
      </button>
      <button
        type="button"
        className={`tool-btn ${addConnectorActive ? "is-active" : ""}`}
        aria-pressed={addConnectorActive}
        disabled={addConnectorDisabled || mutationsLocked}
        onClick={onAddConnector}
        title="Connect two boxes: click the source box, then the target box"
      >
        <span className="tool-icon" aria-hidden="true">
          ⇢
        </span>
        <span className="tool-label">Add connector</span>
      </button>
    </>
  );
}
