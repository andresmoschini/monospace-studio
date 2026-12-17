---
id: 0012
title: Clear the canvas in one undoable step
status: implemented
---

# 0012 — Clear the canvas in one undoable step

## Scope

The page gains a **Clear** control that empties the canvas as one recorded step of the active
`MonospaceSession` from spec 0003. Nothing here reimplements domain logic: Clear is
`session.perform({ kind: "clear" })` — the command `monospace-wasm` v0.1.11 ships (monospace#478) —
followed by re-rendering the session into the current render window (spec 0009). One Undo restores
the picture the canvas held before, and one Redo empties it again, through the existing Undo and
Redo buttons of spec 0008. Removing shapes one by one is not a substitute: it would record one step
per shape. All controls and labels are in English.

Clear differs from the _New_ empty diagram of issue #33, which replaces the session and so starts
with an empty history. Because the step itself is the safety net, Clear asks for no confirmation.

The control lives in the left toolbar beside Undo and Redo, labelled **Clear**, and is disabled
whenever there is no active session or the diagram holds no shapes (`session.describe().shapes` is
empty), so an empty or unavailable canvas offers nothing to clear. If the session nevertheless
answers `null` — `clear` on an empty diagram records no step, following monospace#285 — the handler
is a no-op: no alert, no re-render side effects, and selection, telemetry badge and history
availability stay as they were.

A successful clear clears the selection, the generation telemetry badge of spec 0006 and any active
alert (spec 0003). It keeps the current render window origin and scroll position. If a session call
throws, the page shows the error as a visible alert (`role="alert"`) and leaves the picture,
selection and history availability unchanged.

`session.perform` for a whole-diagram command, and `session.undo()` and `session.redo()` for the
step it recorded, answer `"whole"` instead of a shape id (the facade of `monospace-wasm` v0.1.11
types them `number | "whole" | null`). Spec 0008's rule that selection follows an id present in
`session.describe().shapes` extends naturally: `"whole"` names no single shape, so selection clears.
The `DiagramSession` interface in `src/session/diagram-session.ts` mirrors that answer type; it is
widened by the `monospace-wasm` v0.1.11 bump that precedes this spec's implementation.

## Acceptance criteria

- A1: Activating Clear on a non-empty canvas dispatches exactly one `clear` command through
  `session.perform`, with no confirmation prompt, renders an empty canvas, and clears the selection.
- A2: One Undo after a clear restores the pre-clear picture exactly, and one Redo empties the canvas
  again.
- A3: The Clear control is disabled if and only if there is no active session or the diagram holds
  no shapes, and Undo and Redo stay disabled exactly when `session.canUndo()` and
  `session.canRedo()` answer `false`, before and after clear, undo and redo.
- A4: A successful clear clears the generation telemetry badge and any active alert.
- A5: When the session throws during clear, the page shows the error as a visible alert
  (`role="alert"`) and leaves the picture, selection and history availability unchanged.
- A6: When `perform` answers `null` for a clear, nothing changes: no alert is shown, and the
  selection, telemetry badge and history availability stay as they were.
- A7: When undo or redo answers `"whole"`, the selection clears and the picture is re-rendered.

## Out of scope

- A confirmation prompt, a keyboard shortcut, or a replace-the-session _New_ command (issue #33).
- Clearing only the selection, or deleting a single shape (issue #34).
- Changing how the render window is sized or scrolled (spec 0009); Clear reuses the current window.
- Generation into the live session (specs 0013 to 0015).
