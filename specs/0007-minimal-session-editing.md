---
id: 0007
title: Minimal session editing with undo and redo
status: draft
---

# 0007 — Minimal session editing with undo and redo

## Scope

The page gains the smallest editor that reaches the editing session's command vocabulary: one
selected shape at a time, controls that dispatch the commands that shape can take, and undo/redo
over the same session. Nothing here reimplements domain logic — every action is
`session.perform(command)` or `session.add(shape)`, followed by a re-render of the session into the
page's window, and the session's own history is the undo history. The selection mechanism is settled
when this spec is accepted; the working assumption, to confirm or replace then, is clicking a cell
of the rendered grid and reading the shape id from `owners[row][column]`, with click-away
deselecting.

Controls follow the selected shape's kind. A box can be moved by a cell, resized, given text
(clearing it removes the text), restyled, reordered (forward, backward, to front, to back) and
removed. A line can be moved, resized in length, rotated and removed. A connector can have its
terminals inverted and each endpoint moved, reset, detached, re-hung on a target anchor, given a
leaving direction or a new terminal. Adding creates a box, a line or a connector with a minimal
default placement and selects the figure the session assigned. Duplicating boxes and lines is an
`add` of a copy without the id — the command vocabulary has no duplicate arm — while duplicating a
connector is out of scope until its endpoint references have defined semantics. After every
successful action the selection follows the id the session answered where the API returns one.

Undo and redo are buttons bound to the session: each reports whether a step exists behind or ahead
of the current position, and both are disabled when none does.

## Acceptance criteria

- A1: Clicking a cell owned by a shape selects it, clicking an empty cell deselects, and the page
  shows which shape is selected.
- A2: With a box selected, moving, resizing, setting or clearing text, changing stroke, reordering
  and removing it each take effect in the rendered picture.
- A3: With a line selected, moving, lengthening or shortening, rotating and removing it each take
  effect in the rendered picture.
- A4: With a connector selected, inverting its terminals and moving, resetting, detaching, hanging,
  re-directing or re-terminating either endpoint each take effect in the rendered picture.
- A5: Adding a box, a line or a connector creates it with the id the session assigns, renders it,
  and selects it.
- A6: Duplicating a selected box or line creates a front-most copy under a new id and leaves the
  original unchanged.
- A7: Undo restores the picture from before the last action and redo reapplies it; the undo button
  is disabled exactly when the session reports nothing to undo, and likewise for redo.
- A8: A refused command shows its message as a visible alert and leaves the picture and the
  undo/redo availability unchanged.

## Out of scope

- Multi-selection, dragging with the pointer, and mouse-driven endpoint editing.
- Duplicating connectors, and creating connectors beyond a minimal default placement.
- Choosing a box's fill from the UI, and view scrolling or zooming.
- Keyboard parity with the terminal editor; keys may be added later without changing what the
  controls here already do.
