---
id: 0037
title: Create and rotate lines
status: implemented
---

# 0037 — Create and rotate lines

## Scope

Add manual line creation and orientation toggling matching the TUI contract, using
`monospace-wasm`'s `add` (line) and `rotateLine` commands.

- **Session port re-export (`src/session/diagram-session.ts`)**:
  - Re-export `DescriptionLineShape` alongside `DescriptionBoxShape` and `DescriptionConnectorShape`
    so UI and editing modules stay compliant with the WASM import boundary.
- **Pure line creation helper (`src/editing/create-shape.ts`)**:
  - Add `LINE_LEN = 5` and `buildCenteredLine(window)` producing
    `{ kind: "line", at: { x, y }, len: 5, orientation: "vertical", stroke: "light" }` centered in
    the visible viewport and clamped to signed 16-bit diagram coordinates (`x` in
    `[MIN_COORDINATE, MAX_COORDINATE]`, `y` in `[MIN_COORDINATE, MAX_COORDINATE - LINE_LEN]`) so
    lines stay visible even when the viewport is scrolled into negative coordinates (spec 0030).
- **Toolbar controls (`src/workspace/Toolbar.tsx`)**:
  - Add **Add line** to the `Edit` group alongside **Add box** and **Add connector**, disabled when
    no active session exists or while `mutationsLocked` (spec 0029). Clicking **Add line** cancels
    any active pick mode, dispatches `{ kind: "add", shape: buildCenteredLine(window) }`, and
    selects the newly created line via `settleRecordedStep(session, touched, "follow")`.
  - Add **Rotate line** to the `Edit` group with shortcut hint `R` (`aria-keyshortcuts="r"`),
    enabled only when a `line` shape is selected and `!mutationsLocked`. Clicking **Rotate line**
    dispatches `{ kind: "rotateLine", id }`, toggles `vertical ↔ horizontal` pivoting on `at`, and
    keeps the line selected via `settleRecordedStep(session, touched, "keep")`.
- **Keyboard shortcut (`src/App.tsx`, `src/shortcuts.ts`)**:
  - Pressing plain `R` (`event.key.toLowerCase() === "r"` with no `Ctrl`, `Meta`, `Alt`, or `Shift`
    modifiers) rotates the selected line and calls `event.preventDefault()`, subject to the same
    focus, modal, pick-mode, blocking-roadmap-drawer, and mutation-lock guards as spec 0021.
  - Plain `R` is a silent no-op when selection is empty, a box, or a connector; modified `R`
    combinations (such as `Ctrl+R` or `Cmd+R`) are never intercepted.
- **Spec amendments**:
  - Amend `specs/0021-essential-keyboard-shortcuts.md` (`R` shortcut) and
    `specs/0025-basic-manual-creation.md` (`Add line` moved out of `Out of scope`) while preserving
    all existing acceptance criterion IDs (`0021-A1`–`A7`, `0025-A1`–`A5`).
- **Mutation, history, and error semantics (specs 0008, 0027, 0029)**:
  - Route both commands through `runUserMutation()`, preserve scroll/origin, clear telemetry badge
    and `#d=` hash and persist the draft on recorded steps, treat `null` as a silent no-op, and
    render `role="alert"` on thrown errors without altering picture, selection, or Undo/Redo.

## Acceptance criteria

- A1: `buildCenteredLine(window)` builds a vertical `"light"` line of length `5` centered in the
  visible viewport and clamped to signed 16-bit bounds, including negative viewport origins.
- A2: Clicking **Add line** adds the centered vertical line, selects it, renders in place without
  resetting scroll, clears the telemetry badge and `#d=` hash, persists the draft, and supports Undo
  and Redo.
- A3: Clicking **Rotate line** (enabled only when a line is selected and unlocked) dispatches
  `{ kind: "rotateLine", id }`, toggles orientation between vertical and horizontal while keeping
  the line selected, and supports Undo and Redo; the button is disabled for empty selection, boxes,
  and connectors.
- A4: Pressing plain `R` (with no modifiers) rotates the selected line under the same editable,
  modal, pick-mode, and drawer guards as spec 0021, and is a no-op for non-line selections or when
  any modifier key (such as `Ctrl+R` or `Cmd+R`) is held.
- A5: Both **Add line** and **Rotate line** (button and `R`) obey the generation mutation lock (spec
  0029), treat `null` as a silent no-op, and surface thrown errors via `role="alert"` without
  altering picture, selection, or Undo/Redo availability.

## Out of scope

- Allowing **Add connector** (spec 0025) to pick lines directly (remains box-only; attaching
  connectors to lines is covered by spec 0038).
- Anchoring a new line relative to another selected shape.
- Drag-to-draw or drag-to-rotate lines on the canvas.
