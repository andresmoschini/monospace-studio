---
id: 0028
title: Change the selected shape's stroke from the toolbar
status: implemented
---

# 0028 — Change the selected shape's stroke from the toolbar

## Scope

Add a compact **Stroke** control to the Edit section of `src/workspace/Toolbar.tsx` that changes the
selected shape's stroke through the installed `monospace-wasm` command
`{ kind: "setStroke", id, stroke }`. No upstream change or session API extension is needed.

- The control is a native `<select>` with an associated label `Stroke` (visually rendered as a
  compact toolbar row, not an unlabeled floating control). Place it directly below the selected
  shape summary and above the Move buttons.
- Offer the five standalone strokes accepted by generation policy:
  - `light` → `Light`
  - `light-round` → `Light round`
  - `heavy` → `Heavy`
  - `double` → `Double`
  - `ascii` → `ASCII`
- The select reflects the selected shape's current `stroke` on every render, including after
  Undo/Redo and generation. If an opened file contains a stroke outside those five, include that
  exact value as a selected, disabled extra option (or an equivalent visible current-value
  placeholder) so the UI never misrepresents it; picking one of the five still works.
- Eligible shapes are all three shape kinds (`box`, `line`, `connector`), because each carries
  `stroke`. Disabled when there is no active session, no selected shape, or while the generation
  mutation guard (spec 0029) is active; enabled otherwise.
- On `change`, dispatch `session.perform({ kind: "setStroke", id: selectedShapeId, stroke })` and
  settle through `settleRecordedStep(session, touched, "keep")` so the picture re-renders in the
  current window preserving origin/scroll and selection, the generation badge clears, and any hash
  is removed. One recorded history step is created; Undo restores the prior stroke and Redo
  reapplies it.
- `null` from `perform` is a silent no-op (no alert, controlled select snaps back to the session
  value). A throw shows the error in the visible `role="alert"` and leaves picture, selection and
  Undo/Redo availability unchanged.

### Visual specification

The toolbar is 214px wide on desktop. Add a `.stroke-control` row directly under `.selected-shape`:
`display: flex; align-items: center; gap: 0.4rem; padding: 0.1rem 0.45rem 0.25rem;`. Label
`.stroke-label` uses
`font-size: 0.64rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); white-space: nowrap;`.
Select `.stroke-select` takes
`flex: 1; min-width: 0; padding: 0.24rem 0.34rem; border-radius: 0.35rem; border: 1px solid var(--border-strong); background: var(--bg-surface); color: var(--text-primary); font: inherit; font-size: 0.7rem;`.
Add the same sky focus outline used by toolbar controls
(`outline: 2px solid rgba(56, 189, 248, 0.55); outline-offset: 1px;`) and disabled opacity `0.5`
with `cursor: not-allowed`. In `responsive.css` under `max-width: 767px`, keep the row as a compact
pill-width item in the bottom rail without hiding the label:
`.stroke-control { flex-shrink: 0; padding: 0 0.1rem; gap: 0.3rem; }`,
`.stroke-label { font-size: 0.62rem; }`, and
`.stroke-select { flex: 0 0 auto; padding: 0.28rem 0.4rem; font-size: 0.68rem; }`.

Remove `change-stroke` from `COMING_NEXT_TOOLS` in `src/workspace/tools.ts` (so if no other Next
ghost remains, the Coming Next section disappears as already coded).

Issue: #36 (tracker #70).

## Acceptance criteria

- A1: The toolbar shows a labeled **Stroke** `<select>` with exactly the five standalone options
  (`Light`, `Light round`, `Heavy`, `Double`, `ASCII`) plus an unknown-current fallback only when
  needed; it shows the selected shape's current stroke and is disabled when no shape is selected or
  no session exists.
- A2: Choosing a stroke dispatches `setStroke` for the selected shape id and the chosen value,
  updates the rendered picture, preserves the current window origin/scroll and selection, creates
  one undoable step, and Undo/Redo restore/reapply the stroke with availability following
  `canUndo()`/`canRedo()`.
- A3: A `null` answer from `perform` leaves picture and session unchanged and shows no alert; a
  thrown error shows a visible `role="alert"` and leaves picture, selection and Undo/Redo
  availability unchanged.
- A4: A recorded stroke change clears any active generation telemetry badge and clears a `#d=` hash
  through the shared mutation-settling path.
- A5: The `change-stroke` ghost tool is removed from the toolbar; no unimplemented Next stroke
  placeholder remains.

## Out of scope

- Stroke selection for edges of a single shape (mixed/table strokes) or per-side box strokes.
- Changing stroke while nothing is selected or for multiple shapes at once.
- Applying a stroke to terminal tips (spec 0033 owns connector terminals).
- Other styling controls such as fill or text color.
