---
id: 0020
title: Edit the selected shape's text
status: implemented
---

# 0020 — Edit the selected shape's text

## Scope

Allow users to edit the multiline text of a selected `box` shape via an accessible modal dialog over
the canvas, dispatching `session.perform({ kind: "setText", id, text })` (exposed by
`monospace-wasm` v0.1.11; no upstream changes).

- **Eligibility**: in `monospace-wasm`, only `box` shapes carry text (`DescriptionBoxShape.text`).
  The **Edit text** button in the Edit toolbar section (`src/workspace/Toolbar.tsx`) is enabled only
  when there is an active session and the selected shape resolves to `kind === "box"` in
  `session.describe().shapes`.
- **Two entry points**:
  1. Clicking **Edit text** in the Edit toolbar while an eligible `box` is selected.
  2. **Double-clicking** a cell owned by a `box` on `<pre data-testid="diagram-output">` in
     `CanvasViewport.tsx`: selects that box (if not already selected) and opens the text editor
     dialog for it. Double-clicking empty space or a non-box shape (`line`, `connector`) does not
     open the dialog.
- **Modal dialog**: renders an accessible dialog (`role="dialog"`, `aria-modal="true"`, accessible
  name) containing a multiline `<textarea>` pre-filled with the box's current `text ?? ""`, a
  **Save** button, and a **Cancel** button. Focus moves into the textarea when opened.
- **Keyboard inside the dialog**:
  - `Enter` inserts a newline.
  - `Ctrl+Enter` / `Cmd+Enter` saves.
  - `Escape` cancels and closes the dialog without calling `perform`.
- **Command mapping & settling**:
  - Empty string (`""`) maps to `text: null`; any non-empty string is passed verbatim (preserving
    newlines and spacing).
  - Dispatches `session.perform({ kind: "setText", id, text })` and closes the dialog on success or
    `null` no-op.
  - On a recorded change, uses `settleRecordedStep(session, touched, "keep")` — keeps the box
    selected, re-renders in the current viewport window preserving origin and scroll, and clears any
    active generation telemetry badge.
  - Undo restores the previous text; Redo reapplies it; availability follows
    `canUndo()`/`canRedo()`.
  - A `null` return is a silent no-op (no alert, picture/selection/availability unchanged). A thrown
    error shows a visible `role="alert"` and leaves picture, selection, and availability unchanged.
- **Ghost tool retirement**: remove `edit-text` from `COMING_NEXT_TOOLS` in
  `src/workspace/tools.ts`.

Issue: #35 (tracker #70).

## Acceptance criteria

- A1: **Edit text** is enabled only when a `box` is selected; activating it or double-clicking a box
  on the canvas opens a `role="dialog"` multiline editor pre-filled with that box's current text
  (double-clicking empty space or a non-box does not open the dialog).
- A2: Saving dispatches `perform({ kind: "setText", id, text })` (mapping `""` to `null`), closes
  the dialog, updates the rendered picture while preserving selection and viewport scroll, and
  clears the generation telemetry badge; `Ctrl/Cmd+Enter` saves while plain `Enter` inserts a
  newline.
- A3: Clicking **Cancel** or pressing `Escape` closes the dialog without calling `perform` and
  leaves the diagram unchanged.
- A4: Undo restores the previous text and Redo reapplies it; Undo/Redo availability follows
  `canUndo()`/`canRedo()`.
- A5: A `null` return is a silent no-op with no alert; a thrown error shows a visible `role="alert"`
  and leaves picture, selection, and Undo/Redo availability unchanged.

## Out of scope

- Auto-resizing boxes to fit longer text (`monospace#379`).
- Text on lines, connectors, or standalone text shapes (`monospace#492`).
- Inline canvas caret editing directly inside `<pre>`.
