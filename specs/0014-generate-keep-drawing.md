---
id: 0014
title: Generate without clearing the current drawing
status: implemented
---

# 0014 — Generate without clearing the current drawing

## Scope

The prompt bar gains a **Keep current drawing** checkbox, unchecked by default. Unchecked, a
generation replaces the picture exactly as spec 0013 defines it. Checked, the generation is added on
top of what the canvas already holds: the accepted candidate is imported with
`session.perform({ kind: "import", diagram })` and **no `clear` is performed**, so exactly one step
is recorded for a non-empty candidate (zero steps if the accepted candidate has `shapes: []`, as in
spec 0013), the existing shapes stay, and the generated shapes land in front of them in the drawing
order. One Undo removes exactly the generated shapes and one Redo restores them.

The checkbox is plain component state: it lives while the page is open and is neither persisted in
`localStorage` nor reflected in the URL. Toggling it does not start a generation. Its value is
captured when the prompt is submitted, so changing it while a request is in flight does not change
how that generation is applied.

Validation, the repair round, the telemetry badge, the alert and selection rules, the freeing of the
candidate session, the render window and the scroll position are those of spec 0013; only the clear
step is skipped. With no active session the accepted candidate is adopted through spec 0003's
replacement path, whatever the checkbox says, since there is nothing to keep.

The candidate is imported as-is: its shapes keep their own coordinates, so without spec 0015's hint
they may overlap the existing drawing. A failed generation in keep mode leaves the picture, history
availability, selection and telemetry badge untouched and shows the alert.

All user-facing copy is in English.

## Acceptance criteria

- A1: The **Keep current drawing** checkbox renders unchecked by default, and toggling it does not
  start a generation.
- A2: With the checkbox checked, a successful generation keeps the existing shapes, adds the
  candidate's shapes, and performs no `clear` command; exactly one step is recorded.
- A3: One Undo after a keep-mode generation removes exactly the generated shapes and restores the
  previous picture, and one Redo restores the generated shapes.
- A4: The checkbox value that applies is the one at submit time, even when it changes while the
  request is in flight.
- A5: A failed generation in keep mode shows a visible alert (`role="alert"`) and leaves the
  picture, history availability and telemetry badge unchanged.
- A6: With no active session, a keep-mode generation adopts the candidate session through the
  session-replacement path, as spec 0013 defines.
- A7: With the checkbox unchecked, generation behaves as spec 0013 defines (`clear` then `import`).

> Note: spec 0023 replaces the **Keep current drawing** checkbox with a **Modify** / **Add** /
> **Replace** selector. The **Add** mode preserves the keep-drawing semantics described here.

## Out of scope

- Persisting the checkbox, or a default chosen from settings.
- Placing generated shapes away from the existing drawing (spec 0015); this spec imports verbatim.
- Choosing which existing shapes to keep, or merging by selection.
- Scrolling to the generated shapes.
- Disabling or gating concurrent canvas or file edits while a generation request is in flight (same
  as spec 0013); spec 0029 now provides this guard.
