---
id: 0025
title: Basic manual shape creation (add box, add connector, duplicate)
status: implemented
---

# 0025 — Basic manual shape creation (add box, add connector, duplicate)

## Scope

Expose the highest-value manual shape creation commands in the Edit toolbar
(`src/workspace/Toolbar.tsx`) using `monospace-wasm`'s existing `perform({ kind: "add", shape })` —
no upstream changes and no expansion of `DiagramSession`'s method surface:

- **Port types (`src/session/diagram-session.ts`)**: re-export `ShapeInput`, `DescriptionShape`,
  `DescriptionBoxShape`, and `DescriptionConnectorShape` from `"monospace-wasm"` inside
  `diagram-session.ts`, preserving the spec 0010 package-boundary rule (`0010-A1`).
- **Pure creation helpers (`src/editing/create-shape.ts` or `src/canvas/create-shape.ts`)**:
  - **Box placement**: builds a `box` `ShapeInput` with odd width `11`, height `3`, stroke
    `"light"`, text `"Box"`, centered in the current visible viewport window
    (`origin + floor((size - boxSize) / 2)`), clamped to `[0, 32767 - size]`.
  - **Auto-anchor connector builder**: given two distinct `DescriptionBoxShape` objects (`source`,
    `target`), compares their center deltas (`dx = targetCenterX - sourceCenterX`,
    `dy = targetCenterY - sourceCenterY`). If `Math.abs(dx) >= Math.abs(dy)`, connects
    `right → left` (when `dx >= 0`) or `left → right` (when `dx < 0`); otherwise connects
    `bottom → top` (when `dy >= 0`) or `top → bottom` (when `dy < 0`). Builds a `connector`
    `ShapeInput` with stroke `"light"`, both endpoints attached via
    `{ kind: "reference", shape, anchor }` (`DescriptionReferenceAt`),
    `from.terminal: { kind: "arm" }`, and `to.terminal: { kind: "symbol", style: "solid" }`
    (`Terminal`).
  - **Duplicate eligibility & offset**: pure helper `canDuplicateShape(shape)` returns `true` for
    `box`, `line`, and `connector` whose `from.at.kind === "point"` and `to.at.kind === "point"`;
    returns `false` when any connector endpoint has `at.kind === "reference"`.
    `buildDuplicateShape(shape)` strips `id` and shifts coordinates (`at.x`/`at.y` on boxes/lines
    and `from.at`/`to.at` on point connectors) by `(+2, +1)` clamped within signed 16-bit integer
    bounds (`-32768..32767`).
- **Add box**:
  - Button **Add box** in Edit toolbar, enabled whenever there is an active session.
  - Dispatches `session.perform({ kind: "add", shape })`, settles via
    `settleRecordedStep(session, touched, "follow")` (selects the new box, re-renders in-place,
    clears telemetry badge, updates `hasShapes`). Undo removes it; Redo restores it.
- **Add connector (2-click attach mode)**:
  - Toggle button **Add connector** in Edit toolbar, enabled when the active diagram contains at
    least 2 boxes.
  - Activating enters pick mode (`sourceBoxId: number | null`): displays an inline status prompt
    (`role="status"`, e.g., `"Click source box (Esc to cancel)"` →
    `"Click target box (Esc to cancel)"`).
  - While pick mode is active, clicking a cell owned by a `box` picks the source box first, then a
    **different** `box` picks the target, dispatches `perform({ kind: "add", shape })`, settles via
    `"follow"` (selecting the new connector), and exits pick mode.
  - Clicking an empty cell, a non-box shape, or the same box again does **not** mutate the session.
  - Clicking **Add connector** again, pressing `Escape`, opening a file, clearing, or generating
    exits pick mode without mutating the session.
  - **Extended `Escape` precedence** (extending spec 0021; shared with spec 0038 endpoint pick
    mode):
    `New diagram modal (0026) > Text editor modal (0020) > Active pick mode (Add connector 0025 or Endpoint attach/retarget 0038) > RoadmapDrawer > clear selection`.
- **Duplicate**:
  - Button **Duplicate** in Edit toolbar, enabled only when an active session has a selected shape
    for which `canDuplicateShape(shape)` is `true`.
  - Dispatches `session.perform({ kind: "add", shape })`, settles via `"follow"` (selecting the
    clone), clears telemetry badge, records one undoable step.
- **No-op / throw semantics**: `null` return is a silent no-op; a throw surfaces `role="alert"` and
  leaves picture, selection, and history unchanged.
- **Ghost tool retirement**: remove `draw-shape` from `LATER_TOOLS` in `src/workspace/tools.ts`
  (keeping `text-tool` for standalone text shapes).

Issue: #65 (tracker #70).

## Acceptance criteria

- A1: **Add box** dispatches `perform({ kind: "add", shape })` creating an `11×3` `"light"` box
  labeled `"Box"` centered in the current visible viewport window, selects the new box, re-renders
  in-place, clears the telemetry badge, and is undoable/redoable.
- A2: **Add connector** is disabled when fewer than 2 boxes exist; activating it enters 2-click pick
  mode, and clicking a source box followed by a different target box creates an attached connector
  with auto-chosen opposite anchors and an arrow terminal on `to`, selects it, exits pick mode, and
  is undoable/redoable.
- A3: Pressing `Escape` (with precedence ahead of `RoadmapDrawer` and deselection) or toggling **Add
  connector** cancels pick mode without mutating the session; clicking empty space, non-box shapes,
  or the same box never mutates the session.
- A4: **Duplicate** clones a selected `box`, `line`, or unattached `connector` shifted by
  `(+2, +1)`, selects the clone, and is undoable/redoable; **Duplicate** is disabled when nothing is
  selected or when the selected shape is a connector with any attached `reference` endpoint.
- A5: A `null` return from `perform` is a silent no-op with no alert; a thrown error shows a visible
  `role="alert"` and leaves picture, selection, and Undo/Redo availability unchanged.

## Out of scope

- Freeform dragging to create shapes or resizing new boxes on creation (`Add line` was added by spec
  0037).
- Re-attaching, detaching, or manually editing connector endpoints (handled by specs 0033 and 0038;
  **Add connector** remains box-only).
- Duplicating attached connectors.
- Standalone text-only tool (`monospace#492`).
