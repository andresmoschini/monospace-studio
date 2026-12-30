---
id: 0048
title: Auto-orient lines horizontally or vertically when dragging an endpoint
status: implemented
---

# 0048 — Auto-orient lines horizontally or vertically when dragging an endpoint

## Scope

Allow dragging either endpoint handle of a selected `line` (`w`/`e` on horizontal lines, `n`/`s` on
vertical lines) to re-orient the line automatically between `"horizontal"` and `"vertical"` around
the fixed opposite endpoint (`pivotCell`), extending the line-endpoint resize behavior introduced in
`specs/0043-direct-pointer-move-resize.md` to match the dominant-axis geometry of
`specs/0045-direct-pointer-creation.md`:

- **Shared pure line-span geometry (`src/canvas/pointer-creation.ts`, `PURE_MODULES`):**
  - Extract a shared pure helper
    `buildDraggedLineSpan(pivotCell, currentCell, zeroDeltaOrientation)` returning
    `{ at: Pos; len: number; orientation: "horizontal" | "vertical" }` with `i16`/`u16` clamping and
    minimum `len = 1`:
    - When `currentCell` equals `pivotCell` (`dx === 0 && dy === 0`), returns `at = pivotCell`,
      `len = 1`, and `orientation = zeroDeltaOrientation` (defaulting to `"horizontal"` for
      creation, and preserving the line's original orientation during endpoint editing so returning
      to the pivot never rotates a vertical line spuriously).
    - Otherwise picks `"horizontal"` when `|dx| >= |dy|`
      (`at = { x: min(pivot.x, current.x), y: pivot.y }`, `len = |dx| + 1`) and `"vertical"` when
      `|dy| > |dx|` (`at = { x: pivot.x, y: min(pivot.y, current.y) }`, `len = |dy| + 1`),
      supporting reverse drags across the pivot cell in all four directions.
  - `buildDraggedLine(startCell, currentCell)` delegates to `buildDraggedLineSpan` so line creation
    and line endpoint editing share identical geometry and clamping.
- **Line endpoint drag planning (`src/canvas/pointer-overlay.ts`, `PURE_MODULES`):**
  - Determine `pivotCell` from the selected line's initial `bounds`, `orientation`, and dragged
    `LineHandle`:
    - Horizontal: `handle === "e"` pivots on `w` (`{ x: bounds.x, y: bounds.y }`); `handle === "w"`
      pivots on `e` (`{ x: bounds.x + bounds.width - 1, y: bounds.y }`).
    - Vertical: `handle === "s"` pivots on `n` (`{ x: bounds.x, y: bounds.y }`); `handle === "n"`
      pivots on `s` (`{ x: bounds.x, y: bounds.y + bounds.height - 1 }`).
    - For a unit line (`len === 1`), both ends coincide at `{ x: bounds.x, y: bounds.y }`, which
      acts as the unambiguous `pivotCell` for dragging in any direction.
  - Plan the minimal atomic `Command` transforming `(origAt, origLen, origOrientation)` into the
    target `LineSpan`:
    - Return `null` when `orientation`, `at`, and `len` are all unchanged (no-op).
    - When `orientation` is unchanged: emit `{ kind: "resize", id, by }` if only `len` changes,
      `{ kind: "move", id, by }` if only `at` changes (for example, mirroring the same length across
      the pivot), or `{ kind: "batch", commands: [move, resize] }` when both change — preserving
      `0043-A4` for along-axis drags.
    - When `orientation` changes: emit `{ kind: "rotateLine", id }` if `at` and `len` are unchanged,
      or `{ kind: "batch", commands: [...] }` combining `rotateLine`, `resize` along the new
      orientation (if `len` changed), and `move` (if `at` changed), so live `session.preview(...)`
      and commit `session.perform(...)` preserve the line's shape ID and record **1 single Undo/Redo
      step**.
    - Keep every `move.by` and `resize.by` delta within signed 16-bit bounds (`-32768..32767`),
      splitting extreme deltas across two commands inside the `batch` if needed so `monospace-wasm`
      never throws on `i16` serialization.
- **Pointer machine and drag badge (`src/canvas/pointer-machine.ts`):**
  - Use the pivot-based line endpoint planner during `draggingResize` whenever
    `state.selection.kind === "line"`, computing the target from `pivotCell` and `currentCell` while
    keeping `box` resize clamping (`0043-A5`) untouched.
  - Update the line resize badge (`dragBadgeForState`) so it displays `len N` using the target
    line's resulting length (whether rotated or not), flagged with `invalid: true` (`is-invalid`)
    whenever `session.preview(...)` returns `{ kind: "invalid" }`.
  - Preserve existing cancellation and safety behavior (`Escape`, right-click, `window.blur`,
    `mutationsLocked`, `suppressNextClick`, and zero `perform()` calls on `invalid` preview).
- **WASM contract verification with attached connectors:**
  - Verify against real `monospace-wasm` that rotating and resizing/moving a line via atomic `batch`
    preserves the line ID and any connectors attached to its anchors (`top`, `right`, `bottom`,
    `left`), dynamically re-resolves attached connector anchor cells, and reverts cleanly in a
    single `undo()` step.
  - Verify `invalid` preview and `invalid`/throwing `perform()` handling leaves the confirmed
    diagram and history intact.

## Acceptance criteria

- A1: `buildDraggedLineSpan` in `src/canvas/pointer-creation.ts` (`PURE_MODULES`) is shared by both
  `buildDraggedLine` and line endpoint dragging, producing identical dominant-axis orientation
  (`|dx| >= |dy|` horizontal, `|dy| > |dx|` vertical), reverse-drag spans across the pivot,
  `len >= 1`, and `i16`/`u16` clamping, while keeping `origOrientation` when `currentCell` equals
  `pivotCell`.
- A2: Dragging `w`/`e` on a horizontal line or `n`/`s` on a vertical line keeps the opposite
  endpoint fixed as `pivotCell` (and uses the sole cell as `pivotCell` for `len === 1`), emitting
  minimal same-axis commands (`resize`, `move`, or `batch([move, resize])`) when orientation stays
  unchanged and an atomic `rotateLine` or `batch([rotateLine, ...])` command with `i16`-safe deltas
  when orientation changes.
- A3: Dragging a line endpoint across axes in the live app previews the rotated and resized line
  with `session.preview(...)`, shows `len N` reflecting the target length in
  `[data-testid="drag-badge"]`, commits the new orientation, origin, and length in one
  `session.perform(...)` call, and reverts the full change in 1 Undo step (and reapplies in 1 Redo
  step).
- A4: Dragging a line endpoint past its pivot cell flips the line to the opposite side along the
  active axis, and dragging the endpoint of a `len === 1` line extends it in any of the four
  directions (`horizontal` or `vertical`) in one undoable step.
- A5: Rotating and resizing a line with connectors attached to its anchors (`top`, `right`,
  `bottom`, `left`) via real `monospace-wasm` preserves the line ID and connector references,
  updates resolved connector anchor cells, and reverts cleanly in 1 Undo step; an `invalid` preview
  marks the badge `is-invalid` and commits zero `perform()` calls on release, while `Escape`,
  right-click, `window.blur`, `mutationsLocked`, and `suppressNextClick` keep working.
- A6: No new entries are added to `tools/architecture-baseline.json` or `tools/crap-baseline.json`.

## Out of scope

- Auto-rotating or flipping `box` shapes during box resize drags (boxes retain `0043-A5` minimum
  `2×2` clamping).
- Removing the **Rotate line** toolbar button or plain `R` shortcut (`0045-A11`).
- Adding orientation labels to the floating drag badge (stays `len N` for parity with `0045`).
- Free-angle (diagonal) lines or snapping line endpoints to other shapes.
