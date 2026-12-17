---
id: 0021
title: Essential canvas and history keyboard shortcuts
status: implemented
---

# 0021 — Essential canvas and history keyboard shortcuts

## Scope

Add a global `window` `keydown` shortcut handler so users can move, delete, undo/redo, and dismiss
selection quickly without clicking toolbar buttons repeatedly or refocusing the canvas after toolbar
clicks.

- **Editable-target guard**: ignore non-Escape shortcuts whenever the event target is an editable
  element (`<input>`, `<textarea>`, `<select>`, or `isContentEditable` — including `#diagram-prompt`
  and the text editor modal from spec 0020) or `event.defaultPrevented`.
- **Bindings** (inactive while the text editor modal from spec 0020 is open):
  - `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight` (without `Ctrl`, `Meta`, or `Alt`): when a
    shape is selected (and RoadmapDrawer is closed), calls `event.preventDefault()` and invokes the
    same 1-cell move path as spec 0008. When nothing is selected, does nothing and does not prevent
    default scrolling.
  - `Delete` / `Backspace` (without `Ctrl`, `Meta`, or `Alt`): when a shape is selected (and
    RoadmapDrawer is closed), calls `event.preventDefault()` and invokes the same delete path as
    spec 0019. When nothing is selected, no-op.
  - `Ctrl+Z` / `Cmd+Z` (without `Shift`, `Alt`): invokes Undo when `canUndo` is true (prevents
    default browser undo when handled).
  - `Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y` (without `Alt`): invokes Redo when `canRedo` is true
    (prevents default when handled).
- **Unified `Escape` precedence**: pressing `Escape` resolves **exactly one** active layer per
  keystroke, in strict order:
  1. Close the text editor modal (spec 0020) if open.
  2. Close `RoadmapDrawer` if open.
  3. Clear `selectedShapeId` if non-null.

  Coordinate `RoadmapDrawer`'s `Escape` handling with `App.tsx` (for example, centralizing `Escape`
  in `App.tsx` or passing a guard prop) so two layers are never dismissed by a single `Escape`
  keypress.

Issue: #58 (tracker #70).

## Acceptance criteria

- A1: `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight` move the selected shape by one cell via the
  spec 0008 move handler and prevent default scroll when a shape is selected; they are a no-op when
  nothing is selected or when modifier keys are held.
- A2: `Delete` and `Backspace` delete the selected shape via the spec 0019 delete handler when a
  shape is selected; they are a no-op when nothing is selected.
- A3: `Ctrl+Z`/`Cmd+Z` trigger Undo and `Ctrl+Shift+Z`/`Cmd+Shift+Z`/`Ctrl+Y` trigger Redo when
  available.
- A4: Canvas and history shortcuts do not fire when the event target is an `<input>`, `<textarea>`,
  `<select>`, or `contenteditable` element (such as `#diagram-prompt` or the text editor modal).
- A5: `Escape` resolves strictly one layer per keystroke in order: text editor modal >
  `RoadmapDrawer` > clear canvas selection.

## Out of scope

- Full terminal-editor (`monospace` TUI) keyboard parity, sub-modes, or `vim` bindings.
- Configurable keybindings.
- Keyboard shortcuts for shape creation or stroke changes.
