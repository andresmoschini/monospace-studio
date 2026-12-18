---
id: 0019
title: Delete the selected shape
status: implemented
---

# 0019 — Delete the selected shape

## Scope

With a shape selected (spec 0008), the Edit section of the left toolbar
(`src/workspace/Toolbar.tsx`) gains a **Delete** control that dispatches
`session.perform({ kind: "remove", id })` (exposed by `monospace-wasm` v0.1.11; no upstream
changes).

- **Availability**: **Delete** is disabled whenever there is no active session or
  `selectedShapeId === null`.
- **No confirmation dialog**: removing a shape records one undoable history step, mirroring spec
  0008 and spec 0012 (`Clear`).
- **Settling semantics**: uses `settleRecordedStep(session, touched, "follow")` — re-renders the
  current viewport window preserving origin and scroll, updates `hasShapes`, clears any active
  generation telemetry badge, clears selection (since the deleted id no longer exists), and clears
  transient error alerts on success.
- **Undo / Redo**: Undo restores the deleted shape and follows its id back into selection; Redo
  removes it again and clears selection; Undo/Redo availability follows `canUndo()`/`canRedo()`.
- **No-op and failure**: a `null` return from `perform` is a silent no-op (no alert; picture,
  selection, and history availability unchanged). A thrown error surfaces as a visible
  `role="alert"` and leaves picture, selection, and history availability unchanged.
- **Ghost tool retirement**: remove `delete-shape` from `COMING_NEXT_TOOLS` in
  `src/workspace/tools.ts`.

Issue: #34 (tracker #70).

## Acceptance criteria

- A1: Activating **Delete** dispatches `perform({ kind: "remove", id })` for the selected shape,
  updates the rendered picture, and clears selection; **Delete** is disabled whenever there is no
  active session or nothing is selected.
- A2: Undo after a deletion restores the deleted shape (and selection follows the restored id); Redo
  removes it again; Undo/Redo availability and `hasShapes` (including Clear enablement) stay exact.
- A3: A `null` return from `perform` changes nothing and shows no alert; a thrown error shows a
  visible `role="alert"` and leaves picture, selection, and Undo/Redo availability unchanged.
- A4: A recorded deletion clears any active generation telemetry badge and preserves the current
  viewport origin and scroll position.

## Out of scope

- Deleting via keyboard (`Delete`/`Backspace` — covered by spec 0021).
- Multi-shape selection deletion.
- Confirmation dialogs.
