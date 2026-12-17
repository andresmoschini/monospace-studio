---
id: 0017
title: Pointer cursor over selectable canvas cells
status: implemented
---

# 0017 — Pointer cursor over selectable canvas cells

## Scope

Hovering the `<pre className="diagram-canvas">` grid today shows the browser's default text I-beam
cursor everywhere, giving no affordance for which cells belong to a clickable shape. The canvas
gains a pointer cursor affordance driven by the exact same cell lookup as clicking (spec 0008).

`CanvasViewport` already receives `owners` and `renderedWindow` (spec 0016) and converts pointer
coordinates to diagram cells with `cellAtPoint` (`src/canvas/geometry.ts`). `CanvasViewport`
extracts a shared event-to-cell helper used by both `onClick` and `onMouseMove`, and queries
`shapeIdAtCell(owners, renderedWindow, cell)` (`src/canvas/selection.ts`):

- When `onCellPress` is provided and the hovered cell has a non-null owner
  (`owners[row][column] !== null`, whether or not that shape is currently selected),
  `<pre className="diagram-canvas">` carries the `.has-clickable-cell` modifier class, which sets
  `cursor: pointer` in `src/styles/canvas.css`.
- Over unowned cells (`owners[row][column] === null`), outside the rendered grid, or when
  `onCellPress` is absent, `.has-clickable-cell` is not set and `pre.diagram-canvas` uses
  `cursor: default`. Text selection on `<pre>` is left intact (no `user-select: none`).
- Leaving `<pre>` (`onMouseLeave`) clears the hover state immediately.
- Whenever `owners` or `renderedWindow` changes (for example after Move, Clear, Undo/Redo, Generate,
  Open, or scroll/resize), the hover state resets to `false` so a stale pointer cursor never lingers
  under a stationary pointer after the shape underneath moves or disappears.
- Updating hover state uses a boolean (`isOverShape`), so moving the pointer within the same shape
  or across adjacent empty cells causes no extra React re-renders.

The cursor affordance is presentation only: hovering never selects or deselects a shape, never
dispatches any session command, and never alters `diagram-output.textContent`.

## Acceptance criteria

- A1: Moving the pointer over a cell owned by any shape (`owners[row][column] !== null`, selected or
  unselected) applies `.has-clickable-cell` on `<pre data-testid="diagram-output">` (styled with
  `cursor: pointer`).
- A2: Moving the pointer to an unowned cell (`owners[row][column] === null`) or outside the rendered
  grid removes `.has-clickable-cell` from `<pre data-testid="diagram-output">`.
- A3: Leaving `<pre data-testid="diagram-output">` (`onMouseLeave`) removes `.has-clickable-cell`.
- A4: Updating `owners` or `renderedWindow` (such as after moving a shape, clearing the canvas, undo
  or redo, or scrolling) clears `.has-clickable-cell` until the next pointer move over an owned
  cell.
- A5: Hovering over cells never changes the selected shape, never dispatches a session command, and
  never alters `diagram-output.textContent`.

## Out of scope

- Hover highlight or tinting of unselected shapes on the canvas.
- Drag-to-move, drag-to-resize, or grab/move cursors (issues #39 and #40).
- Touch-only hover emulation or keyboard focus cursors.
- Disabling plain-text selection inside `<pre>`.
