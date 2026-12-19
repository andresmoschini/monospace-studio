---
id: 0040
title: Z-order layering controls
status: implemented
---

# 0040 — Z-order layering controls

## Scope

Add Z-order layering controls and TUI-matching keyboard shortcuts for any selected shape (`box`,
`line`, or `connector`) using `monospace-wasm`'s `forward`, `backward`, `toFront`, and `toBack`
commands, completing issue #41's 20/20 `monospace-editing` command coverage.

- **Pure Z-order helper (`src/editing/z-order.ts`, registered in `PURE_MODULES`)**:
  - Define `ZOrderAction = "forward" | "backward" | "toFront" | "toBack"`.
  - Map `ZOrderAction` to `{ kind: action, id }` and map keyboard keys (`PageUp` → `forward`,
    `PageDown` → `backward`, `Home` → `toFront`, `End` → `toBack`) to `ZOrderAction | null`.
- **Toolbar controls (`src/workspace/Toolbar.tsx`, `src/shortcuts.ts`)**:
  - Render four layering buttons in the `Edit` group:
    - **Bring forward** (`PgUp`, `aria-keyshortcuts="PageUp"`)
    - **Send backward** (`PgDn`, `aria-keyshortcuts="PageDown"`)
    - **Bring to front** (`Home`, `aria-keyshortcuts="Home"`)
    - **Send to back** (`End`, `aria-keyshortcuts="End"`)
  - Disable all four buttons when `selectedShapeId === null || mutationsLocked`; enable them for any
    selected `box`, `line`, or `connector`.
- **Keyboard shortcuts (`src/App.tsx`, `src/shortcuts.ts`, amending spec 0021)**:
  - Plain `PageUp`, `PageDown`, `Home`, and `End` (no `Ctrl`, `Meta`, `Alt`, or `Shift` modifiers)
    dispatch `forward`, `backward`, `toFront`, and `toBack` for the selected shape.
  - Guarded by all spec 0021 guards: ignored when no shape is selected, when modifiers are held, or
    when focus is inside an editable target, a modal (`New diagram` or text editor), an active pick
    mode (`Add connector` or endpoint attach/retarget), a blocking `RoadmapDrawer`, or
    `mutationsLocked`.
  - Call `event.preventDefault()` **only** when the shortcut actually handles a selected shape
    (never when no shape is selected or when guards reject the event), so normal page/canvas
    scrolling with `PageUp`/`PageDown`/`Home`/`End` remains unaffected.
  - Amend `specs/0021-essential-keyboard-shortcuts.md` to document Z-order shortcuts while
    preserving all `0021-A1`–`0021-A7` IDs.
- **Mutation, history, and error semantics (specs 0008, 0027, 0029)**:
  - Route all Z-order commands through `runUserMutation()` and
    `settleRecordedStep(session, touched, "keep")` so selection and scroll/origin stay intact, the
    draft persists, and the telemetry badge and `#d=` hash clear on recorded steps.
  - Already-at-front / already-at-back `null` responses are silent no-ops (no alert, no undo step,
    telemetry badge preserved); thrown errors render `role="alert"` leaving picture, selection, and
    Undo/Redo availability unchanged.

## Acceptance criteria

- A1: The toolbar renders **Bring forward**, **Send backward**, **Bring to front**, and **Send to
  back** buttons disabled when no shape is selected (or while `mutationsLocked`) and enabled for any
  selected `box`, `line`, or `connector`.
- A2: Clicking each Z-order button dispatches its WASM command (`forward`, `backward`, `toFront`,
  `toBack`) for the selected shape, updates overlap rendering while preserving selection and scroll,
  and supports Undo and Redo.
- A3: Pressing plain `PageUp`, `PageDown`, `Home`, or `End` with a selected shape dispatches
  `forward`, `backward`, `toFront`, or `toBack` and calls `preventDefault()`, while remaining a
  no-op without calling `preventDefault()` when no shape is selected, when modifiers are held, or
  inside editable targets, modals, pick modes, or a blocking roadmap drawer.
- A4: All Z-order buttons and shortcuts obey the generation mutation lock (spec 0029) without
  invoking `session.perform`.
- A5: Already-at-front / already-at-back `null` responses are silent no-ops without recording undo
  history or clearing the telemetry badge; thrown errors render `role="alert"` with picture,
  selection, and Undo/Redo unchanged; recorded steps clear the telemetry badge and `#d=` hash and
  persist the draft.

## Out of scope

- A separate layers list panel or drag-to-reorder layers UI.
- Grouping shapes or locking individual layers.
- Multi-selection batch reordering.
