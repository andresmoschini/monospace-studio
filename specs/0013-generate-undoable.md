---
id: 0013
title: Generate into the live session as undoable steps
status: implemented
---

# 0013 — Generate into the live session as undoable steps

## Scope

Prompt generation (spec 0006) keeps replacing the picture by default, but stops replacing the
session: the accepted candidate is carried into the **active** `MonospaceSession` with two commands
of `monospace-wasm` v0.1.11, so a generation becomes undoable and redoable like every other edit
(spec 0008). The existing Undo and Redo buttons cover it; no new control is added here.

The candidate is still validated standalone first, exactly as spec 0006 defines it — fetch, parse,
`next_id` normalization, deterministic diagnostics, rendering in its own session, at most one repair
round. Only the success path changes. On success, with a live active session:

1. `session.perform({ kind: "clear" })` empties the current picture (monospace#478). When the canvas
   is already empty the engine answers `null` and records no step.
2. `session.perform({ kind: "import", diagram })` imports the candidate (monospace#473), where
   `diagram` is the candidate session's `describe()` — the validated shapes, verbatim, under fresh
   identities. If the accepted candidate has no shapes (`shapes: []`, accepted by spec 0006),
   `import` answers `null` and records no step (so only `clear` is recorded on a non-empty canvas,
   or zero steps on an already-empty canvas); the transfer still succeeds, frees the candidate
   session, re-renders, clears selection and alert, and updates the telemetry badge from the
   response.
3. The candidate's validation session is freed after the transfer, whether the import succeeded or
   threw, and the combined picture is rendered into the current render window (spec 0009), which
   keeps its origin and scroll position. Because generation on a live session no longer replaces the
   session, spec 0009 A10's origin and scroll reset to `(0, 0)` applies only to session-replacement
   flows (opening a file under spec 0007, or adopting a candidate when no active session exists).

Generation therefore records **two steps** on a non-empty canvas and **one** on an empty canvas.
After a generation, one Undo removes the generated shapes and leaves an empty canvas, a second Undo
restores the picture that stood before the generation, and Redo walks the same two steps forward.
Two steps is the accepted behavior: a single replace step would need a new upstream command.

If `import` throws after `clear` has run, the app calls `session.undo()` to take the clear back,
renders the restored picture, and shows the error as a visible alert (`role="alert"`). The engine
cannot discard the redo step of an undone clear, so Redo availability afterwards is whatever
`session.canRedo()` answers, which may be `true`; the path is defensive, because the candidate was
validated before the import. If the rollback itself throws, the alert shows that error instead and
the picture is rendered from whatever the session now holds.

When there is no active session (the initial open failed), the accepted candidate session is adopted
through spec 0003's single session-replacement path, as before: it becomes the active session with
an empty history, and the previous error recovery does not change.

Undo and Redo availability is spec 0008's: disabled exactly when `session.canUndo()` and
`session.canRedo()` answer `false`. A successful generation clears the selection and any active
alert (spec 0003); any recorded mutation — a generation, an undo, a redo — clears the telemetry
badge, and a generation success then sets the badge from the response that produced the accepted
candidate. A failed generation, or a session operation that throws, shows the error as a visible
alert and leaves the picture, selection, history availability and telemetry badge unchanged. While a
generation is in flight the prompt cannot be resubmitted (spec 0006).

All user-facing copy is in English.

## Acceptance criteria

- A1: A successful generation on a non-empty canvas replaces the picture with the candidate's shapes
  by performing `clear` then `import` on the active session, and renders the combined picture into
  the current render window.
- A2: After that generation, one Undo leaves an empty canvas and a second Undo restores the picture
  from before the generation; Redo then restores the empty canvas and the generated shapes in order.
- A3: A successful generation on an already-empty canvas records one step: one Undo restores the
  empty canvas.
- A4: The candidate is validated in its own session before any command touches the active session,
  that session is freed exactly once after the transfer, and a failed validation never performs
  `clear` or `import`.
- A5: Undo is disabled if and only if `session.canUndo()` is `false`, and Redo if and only if
  `session.canRedo()` is `false` — initially, after a generation, after undo and redo, and after the
  no-live-session adoption.
- A6: A successful generation clears the selection and any active alert, any recorded mutation
  (generation, undo, redo) clears the telemetry badge, and a generation success sets the badge from
  the response that produced the accepted candidate.
- A7: A failed generation, or a session operation that throws, shows a visible alert
  (`role="alert"`) and leaves the picture, selection, history availability and telemetry badge
  unchanged.
- A8: When `import` throws after `clear` has run, the app undoes the clear, restores the previous
  picture, shows the error as a visible alert, and frees the candidate session.
- A9: With no active session, the accepted candidate session is adopted through the
  session-replacement path and starts with an empty history.

## Out of scope

- Keeping the current drawing under the generation (spec 0014) and telling the model where it is
  (spec 0015).
- A single-step replace, or grouping `clear` and `import` into one undoable step.
- Changing the Worker, its prompt or the request contract.
- Scrolling to the generated shapes; the scroll position is kept.
- Disabling or gating concurrent canvas or file edits (`Open`, `Clear`, `Move`, `Undo`, `Redo`)
  while a generation request is in flight; spec 0029 now provides this guard.
- Interactive editing, files and Clear (specs 0007, 0008 and 0012).
