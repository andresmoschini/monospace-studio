---
id: 0045
title: Direct pointer creation tools (Select, Box, Line, Connector)
status: implemented
---

# 0045 — Direct pointer creation tools (Select, Box, Line, Connector)

## Scope

Replace immediate one-click shape insertion (`Add box`, `Add line`) and the legacy 2-click box-only
`Add connector` pick mode with Excalidraw-style creation tools backed by live
`session.preview({ kind: "add", shape }, window)` and single-step `session.perform(...)` commits:

- **Pure creation geometry module (`src/canvas/pointer-creation.ts`, registered in
  `PURE_MODULES`):**
  - Export `CreationTool = "select" | "box" | "line" | "connector"`.
  - **`Box` drag builder:** given `(startCell, currentCell)`, supports dragging in all four
    quadrants from `startCell` while enforcing minimum `2×2` dimensions and signed 16-bit / unsigned
    16-bit bounds (`-32768..32767`), producing a `"light"` box labeled `"Box"`.
  - **`Box` single-click builder:** builds the default `11×3` `"light"` box labeled `"Box"` anchored
    at `startCell` (clamped to `i16` bounds).
  - **`Line` drag builder:** given `(startCell, currentCell)`, chooses orientation automatically
    from the dominant drag axis (`|dx| >= |dy|` → `"horizontal"`, `|dy| > |dx|` → `"vertical"`,
    minimum `len = 1`, `at` at the top-left cell of the span, clamped to `i16`/`u16` bounds),
    producing a `"light"` line.
  - **`Line` single-click builder:** builds the default vertical `"light"` line of `len = 5`
    anchored at `startCell` (clamped to `i16` bounds).
  - **`Connector` drag builder:** reuses `src/canvas/connector-snap.ts` (`nearbyAnchors` and
    `snapTargetForCell` with the S2 precedence
    `anchor.cell > anchor.cell + anchor.leaving > higher Z-order > top > right > bottom > left`) for
    both `from` (at `pointerdown`) and `to` (on `pointermove`).
    - When an endpoint snaps to a `ResolvedAnchor`, emits `{ kind: "reference", shape, anchor }`.
    - When an endpoint is in free space, emits `{ kind: "point", at, leaving }` where `leaving` is
      inferred from the drag vector `(dx, dy)` between the effective `from` and `to` cells:
      - `|dx| >= |dy|`: `from` leaves `dx >= 0 ? "right" : "left"`, `to` leaves the opposite
        direction (`dx >= 0 ? "left" : "right"`).
      - `|dy| > |dx|`: `from` leaves `dy >= 0 ? "down" : "up"`, `to` leaves the opposite direction
        (`dy >= 0 ? "up" : "down"`).
    - Default terminals: `from.terminal = { kind: "arm" }`,
      `to.terminal = { kind: "symbol", style: "solid" }`, `stroke = "light"`.
- **Pointer state machine and live preview (`src/canvas/pointer-machine.ts`,
  `src/canvas/use-canvas-pointer.ts`, `src/canvas/CanvasOverlay.tsx`):**
  - Extend the pointer state machine with `activeTool` and creation drag state using the existing
    `DRAG_THRESHOLD_PX = 4` threshold and viewport clamping (`clampPointerToStage`).
  - While `activeTool !== "select"`, render `crosshair` cursor on the canvas stage, do not start
    move/resize/terminal drags on existing shapes, and suppress `dblclick` text editing.
  - During a creation drag (`>= 4 px`), call `session.preview({ kind: "add", shape }, window)` live,
    render the previewed ASCII output and floating badge (`W × H` for `Box`, `len N` for `Line`,
    `from → to` / target or coordinates for `Connector`, or `invalid` when `preview()` returns
    `kind: "invalid"`), and illuminate nearby/snapped anchors during `Connector` drags.
  - On `pointerup`:
    - If a drag completed with a valid preview, commit a single
      `session.perform({ kind: "add", shape })` via `runUserMutation` +
      `settleRecordedStep(session, touched, "follow")` (selecting the new shape in 1 Undo/Redo step)
      and automatically return `activeTool` to `"select"`.
    - If `preview()` returned `kind: "invalid"`, emit zero `perform()` calls and return to
      `"select"`.
    - If released below the drag threshold (single click):
      - `Box` and `Line`: insert the default shape at the clicked cell, select it via `"follow"`,
        call `ensureBoundsVisible` if it extends past the visible viewport, and return to
        `"select"`.
      - `Connector`: cancel as a no-op (zero `perform()` calls) and return to `"select"`.
  - Cancel any active creation drag and return to `"select"` cleanly (without touching Undo/Redo) on
    `Escape`, right-click (`button === 2` / `contextmenu`), `window.blur`, AI generation flight
    start (`0029`), `New diagram`, `Open`, or `Clear`.
  - Preserve pan priority: `Space + drag`, middle-button drag, and wheel/trackpad pan continue to
    pan even when a creation tool is active.
- **Toolbar palette, keyboard shortcuts, and keyboard creation parity (`src/workspace/Toolbar.tsx`,
  `src/workspace/ToolPalette.tsx`, `src/workspace/shortcut-dispatch.ts`):**
  - Render an explicit tool group with **Select** (`V`), **Box** (`B`), **Line** (`L`), and
    **Connector** (`C`) buttons (`aria-pressed`, `aria-keyshortcuts`). Disable **Box**, **Line**,
    and **Connector** when there is no active session or while `mutationsLocked` (`0029`).
  - Global single-key shortcuts (no modifiers, obeying editable, modal, and blocking-drawer guards):
    `V` activates `Select`, and `B`/`L`/`C` activate `Box`/`Line`/`Connector` when unlocked (keeping
    `R` exclusively for rotating a selected line).
  - Keyboard creation parity: when `activeTool` is `"box"` or `"line"` (unlocked, focus outside
    editable/interactive controls and modals), pressing `Enter` inserts the default centered shape
    (`buildCenteredBox` / `buildCenteredLine`), selects it, calls `ensureBoundsVisible`, and returns
    to `"select"`.
  - `Escape` cascade: active pointer drag > `New diagram` modal > `Edit text` dialog > active
    creation tool (`activeTool !== "select"` returns to `"select"`) > remaining pick mode (until
    spec `0046`) > `RoadmapDrawer` > clear selection.
  - Retire `addConnectorMode` and `connectorSourceId` completely.
- **Carried-over manual editing guarantees and historical spec superseding:**
  - Supersede `specs/0025-basic-manual-creation.md`, `specs/0034-place-add-box-near-selection.md`,
    and `specs/0037-create-and-rotate-line.md` (`status: superseded`).
  - Carry over and preserve two live guarantees from `0025` and `0037`:
    - **Duplicate** clones a selected `box`, `line`, or unattached `connector` shifted by `(+2, +1)`
      (clamped to `i16`), selects the clone, calls `ensureBoundsVisible`, and is disabled when
      nothing is selected or when a connector has any attached `reference` endpoint.
    - **Rotate line** (button and plain `R` shortcut) toggles a selected line between `vertical` and
      `horizontal`, keeps it selected, obeys `mutationsLocked` and guards, and is undoable/redoable.

## Acceptance criteria

- A1: Toolbar exposes an explicit tool group with **Select** (`V`), **Box** (`B`), **Line** (`L`),
  and **Connector** (`C`) (`aria-pressed`, `aria-keyshortcuts`); activating a creation tool switches
  the canvas cursor to `crosshair`, and pressing `V`/`B`/`L`/`C` switches tools without colliding
  with `R` (rotate line) or firing inside editable fields/modals.
- A2: Dragging with the **Box** tool previews a `"light"` box in live ASCII across all four
  quadrants while enforcing minimum `2×2` bounds and viewport/`i16` clamping, commits one undoable
  `add` step selecting the new box on release, and returns to **Select**.
- A3: Single-clicking on the canvas with the **Box** tool inserts the default `11×3` `"light"` box
  at the clicked cell, invokes `ensureBoundsVisible` when it overflows the visible viewport, selects
  it in one undoable step, and returns to **Select**.
- A4: Dragging with the **Line** tool selects `"horizontal"` when `|dx| >= |dy|` and `"vertical"`
  when `|dy| > |dx|` (minimum `len = 1`, supporting reverse drags) with live `preview()`, commits
  one undoable `add` step selecting the new line on release, and returns to **Select**;
  single-clicking inserts the default vertical `len = 5` line at the clicked cell with
  `ensureBoundsVisible` and returns to **Select**.
- A5: Dragging with the **Connector** tool illuminates nearby anchors (`<= 3` cells) and snaps both
  `from` and `to` using S2's deterministic precedence
  (`anchor.cell > anchor.cell + anchor.leaving > higher Z-order > top > right > bottom > left`),
  previews live, commits one undoable `add` step selecting the new connector on release, and returns
  to **Select**; single-clicking without dragging cancels as a no-op (zero `perform()` calls) and
  returns to **Select**.
- A6: When creating a **Connector**, any endpoint that starts or ends in free space (`point`) infers
  its initial `leaving` direction from the drag vector `(dx, dy)` (`|dx| >= |dy|` → `right`/`left`
  and opposite; `|dy| > |dx|` → `down`/`up` and opposite), while snapped endpoints emit `reference`
  without `leaving`.
- A7: When `session.preview()` returns `kind: "invalid"` during creation, the floating badge shows
  an invalid status and releasing the pointer emits zero `perform()` calls while returning to
  **Select**; a thrown error on `perform()` surfaces `role="alert"` without altering picture,
  selection, or history.
- A8: Pressing `Enter` outside editable/interactive controls while **Box** or **Line** tool is
  active inserts the default centered shape, invokes `ensureBoundsVisible`, selects the new shape in
  one undoable step, and returns to **Select**.
- A9: `Space + drag`, middle-button drag, and wheel/trackpad pan continue to pan with priority while
  a creation tool is active; `Escape`, right-click, `window.blur`, and AI generation flight start
  (`0029`) cancel any active creation drag or active tool cleanly and return to **Select** without
  mutating history; **Box**, **Line**, and **Connector** remain disabled while `mutationsLocked`.
- A10: Legacy `addConnectorMode` and `connectorSourceId` are fully removed (no 2-click box-only
  connector mode remains), and `specs/0025`, `specs/0034`, and `specs/0037` are marked `superseded`.
- A11: Carried-over editing guarantees remain intact: **Duplicate** clones a selected `box`, `line`,
  or unattached `connector` shifted by `(+2, +1)` (disabled for attached connectors or empty
  selection), and **Rotate line** (button and plain `R`) toggles a selected line's orientation in
  one undoable step under mutation-lock and focus guards.

## Out of scope

- Sticky/locked creation tool mode (every creation returns to **Select**).
- Multi-selection or marquee selection.
- Standalone text-only creation tool (`monospace#492`).
- Removing legacy `endpointPick` / `activeEndpointPick` and `ConnectorEndpointEditor` pick buttons
  (handled in spec `0046`).
