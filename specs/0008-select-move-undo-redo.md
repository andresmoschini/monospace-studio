---
id: 0008
title: Select, move shapes, and undo or redo
status: implemented
---

# 0008 — Select, move shapes, and undo or redo

## Scope

The page gains the minimal interactive editing loop on top of the active `MonospaceSession` from
spec 0003: selecting a single shape from the rendered grid, moving it by one cell in any cardinal
direction, and walking the session's own undo and redo history. Nothing here reimplements domain
logic — every move is `session.perform({ kind: "move", id, by })` and every history step is
`session.undo()` or `session.redo()`, followed by re-rendering the session into the current render
window (spec 0009), which is sized to the available canvas space, not a fixed cell count, and whose
origin follows the scroll. All controls and labels are in English.

Selection works by clicking a cell of the rendered `<pre>` grid and looking up the shape id at
`owners[row][column]` of the current rendered window (converting pointer coordinates to cell
coordinates through a small, isolated helper so component tests under jsdom can mock or drive the
cell lookup directly). Clicking a cell owned by a shape selects that shape and displays its id on
the page; clicking an unowned cell deselects.

When a shape is selected, four directional buttons move it by one cell — up (`{ dx: 0, dy: -1 }`),
down (`{ dx: 0, dy: 1 }`), left (`{ dx: -1, dy: 0 }`) and right (`{ dx: 1, dy: 0 }`) — and are
disabled when nothing is selected. `session.perform` returns the touched shape id when a step was
recorded, or `null` when the command changed nothing (for example, moving a connector whose
endpoints are both anchored references). A `null` return is a valid no-op: no alert is shown, and
the picture, selection and undo/redo availability stay unchanged. If a session call throws, the page
shows the error as a visible alert (`role="alert"`, cleared on the next successful action per
spec 0003) and leaves the picture and undo/redo availability unchanged.

Undo and redo buttons call `session.undo()` and `session.redo()` and are disabled exactly when
`session.canUndo()` and `session.canRedo()` return `false`. When `undo` or `redo` returns an id
present in `session.describe().shapes`, selection follows that id; otherwise selection clears.
Replacing the session (specs 0006 and 0007) clears the selection per spec 0003, and any recorded
mutation (move, undo or redo) clears any active generation telemetry badge from spec 0006 so edited
diagrams are not misattributed to an AI generation.

## Acceptance criteria

- A1: Clicking a rendered cell whose entry in `owners[row][column]` names a shape id selects that
  shape and displays its id on the page; clicking an unowned cell clears the selection.
- A2: The four directional move controls (up, down, left, right) are disabled when no shape is
  selected and enabled when a shape is selected.
- A3: Moving a selected box, line or free-point connector by one cell dispatches
  `session.perform({ kind: "move", id, by })` and updates the rendered picture.
- A4: When `session.perform` returns `null` (such as moving a connector with only reference
  endpoints), no alert is shown and the picture and undo/redo availability remain unchanged.
- A5: Undo restores the picture from before the last recorded move and redo reapplies it; the undo
  button is disabled if and only if `session.canUndo()` is `false`, and the redo button is disabled
  if and only if `session.canRedo()` is `false`.
- A6: When a session action throws, the page shows the error as a visible alert (`role="alert"`) and
  leaves the picture and undo/redo availability unchanged.
- A7: Replacing the session clears the selection, and any recorded mutation clears an active
  generation telemetry badge.

## Out of scope

- Multi-selection, pointer dragging, and keyboard shortcuts.
- All other session commands — resizing, editing text, changing stroke, reordering, adding,
  duplicating, removing, rotating lines, and editing connector endpoints (deferred to later specs).
- Choosing fills, and implementing the render window's sizing or scroll rendering (spec 0009); this
  spec reuses whatever window is current, scrolled or not, and lands after it.
