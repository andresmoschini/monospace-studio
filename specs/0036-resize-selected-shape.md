---
id: 0036
title: Resize the selected shape
status: implemented
---

# 0036 — Resize the selected shape

## Scope

Add discrete, TUI-parity resizing for the selected box or line through `monospace-wasm`'s `resize`
command (`{ kind: "resize", id, by: { dx, dy } }`), without pointer drag handles.

- **Pure resize helpers (`src/editing/resize-shape.ts`, registered in `PURE_MODULES`)**:
  - Determine whether a shape can be resized (`box` supports horizontal and vertical deltas; `line`
    supports deltas along its active orientation; `connector` is not resizable).
  - Build `{ kind: "resize", id, by }` commands and map `Shift+Arrow` keys to resize deltas for the
    selected shape (ignoring orthogonal `Shift+Arrow` on a line and any `Shift+Arrow` on a
    connector).
- **Contextual toolbar controls (`src/workspace/Toolbar.tsx`)**:
  - Inside the `Edit` group, render compact resize buttons only when a resizable shape is selected:
    - For a selected `box`: `W−` (`Decrease width`, `dx: -1`), `W+` (`Increase width`, `dx: +1`),
      `H−` (`Decrease height`, `dy: -1`), and `H+` (`Increase height`, `dy: +1`).
    - For a selected `line`: `Len−` (`Decrease length`, `-1` along its active orientation) and
      `Len+` (`Increase length`, `+1` along its active orientation).
  - Hide the resize group when nothing or a `connector` is selected.
  - Disable all visible resize buttons while `mutationsLocked` is active (spec 0029).
- **Keyboard shortcuts (`src/App.tsx`, `src/shortcuts.ts`, amending spec 0021)**:
  - `Shift+ArrowLeft`, `Shift+ArrowRight`, `Shift+ArrowUp`, and `Shift+ArrowDown` (with no `Ctrl`,
    `Meta`, or `Alt` modifiers) resize the selected box in all four directions or the selected line
    along its active axis, calling `event.preventDefault()` when handled.
  - Orthogonal `Shift+Arrow` on a line, any `Shift+Arrow` on a connector or empty selection, and any
    `Shift+Arrow` while focus is in an editable target, a modal (`New diagram` or text editor), an
    active pick mode, or a blocking `RoadmapDrawer` is a silent no-op.
  - Amend `specs/0021-essential-keyboard-shortcuts.md` to note `Shift+Arrow` resizing while
    preserving all `0021-A1`–`0021-A7` acceptance criteria.
- **Mutation, history, and error semantics (specs 0008, 0027, 0029)**:
  - Route every resize through `runUserMutation()` and
    `settleRecordedStep(session, touched, "keep")` so selection and viewport scroll/origin are
    preserved, the draft is persisted, and the telemetry badge and `#d=` hash clear on recorded
    steps.
  - Resizing is anchored at the shape's top-left `at` coordinate; reaching model minimums (`2×2` for
    boxes, `1` for lines) returns `null` from `session.perform` and acts as a silent no-op without
    recording an undo step or clearing the telemetry badge.
  - A thrown error renders a visible `role="alert"` leaving picture, selection, and Undo/Redo
    availability unchanged.

## Acceptance criteria

- A1: Selecting a box reveals `W−`, `W+`, `H−`, and `H+` resize controls in the toolbar (hidden for
  empty selection and connectors); each dispatches `{ kind: "resize", id, by }` anchored at
  top-left, updates the picture while preserving selection and scroll, and is undoable and redoable.
- A2: Selecting a horizontal or vertical line reveals `Len−` and `Len+` controls that dispatch
  `{ kind: "resize", id, by }` along the line's active orientation; shrinking at minimum length `1`
  (or a `2×2` box) treats `null` as a silent no-op without recording an undo step.
- A3: `Shift+Arrow` resizes a selected box in all four directions and a selected line along its
  active axis, while ignoring orthogonal `Shift+Arrow` on a line, any `Shift+Arrow` on a connector
  or empty selection, and any `Shift+Arrow` inside editable targets, modals, pick mode, or a
  blocking roadmap drawer.
- A4: All resize buttons and `Shift+Arrow` shortcuts obey the generation mutation lock (spec 0029):
  buttons are disabled and keyboard resize is ignored without invoking `session.perform`.
- A5: A `null` resize result does not clear the telemetry badge or push undo history; a thrown error
  renders `role="alert"` with picture, selection, and Undo/Redo availability unchanged; recorded
  resize steps clear the telemetry badge and `#d=` hash and persist the draft.

## Out of scope

- Drag-to-resize handles on the canvas (#40).
- Resizing connectors or multi-selected shapes.
- Changing anchor edge during resize (always anchored at top-left, matching the TUI).
