---
id: 0015
title: Tell the model which area the current drawing occupies
status: implemented
---

# 0015 — Tell the model which area the current drawing occupies

## Scope

In keep mode (spec 0014) the generated shapes land verbatim on top of the existing drawing, and the
Worker prompt tells the model to start near `(2, 1)`, so a generation would normally overlap what is
already there. This spec makes a best-effort attempt to avoid it by telling the model where the
drawing is. It is a hint, not a guarantee: the model may still overlap, and the client never moves
candidate shapes after validation (spec 0006's rule that only the repair round changes geometry
stays).

`POST /api/generate` accepts an optional `occupied` field, the footprint of the live drawing as
`session.footprint()` answers it (`monospace-wasm` v0.1.10):
`{ "min": { "x", "y" }, "max": { "x", "y" } }`, in cells. The client sends it only in keep mode when
the footprint is not `null`; it never sends it in replace mode or on an empty canvas, where the
default layout rules apply. A repair request for the same generation carries the same `occupied`
value.

The Worker validates `occupied` strictly as a plain object with `min` and `max` corners whose `x`
and `y` values are integers in the `i16` range (-32768 to 32767) and where `min` does not exceed
`max` on either axis. Any other value (`null`, arrays, primitives, missing corners or coordinates,
non-integers, out-of-range numbers, or `min > max`) is refused with HTTP 400 before any upstream
call, like the other malformed bodies of spec 0006 A4. Only the four validated numbers ever reach
the prompt, never any text from the request.

When `occupied` is valid, the Worker appends a conditional block to the system message stating that
the rectangle is already occupied and that the new diagram must be laid out entirely outside it —
preferring below it (starting two rows after `max.y` when that stays within the schema coordinate
bound of 32767, otherwise beside it), unless the prompt says otherwise — overriding the default
start near `(2, 1)`. Appending to the system message also ensures the repair round inherits the same
placement constraint automatically. When `occupied` is absent, the messages are byte-identical to
today's. The cost is a few prompt tokens and no extra round trip.

## Acceptance criteria

- A1: In keep mode with a non-empty drawing, the generation request carries `occupied` equal to the
  session's footprint, and a repair request for that generation carries the same value.
- A2: In replace mode, or when the footprint is `null`, the generation request carries no `occupied`
  field.
- A3: The Worker rejects a malformed `occupied` — `null`, a non-object, missing fields, a
  non-integer, an out-of-range value, or a `min` greater than a `max` — with HTTP 400, without
  calling the upstream provider.
- A4: When `occupied` is valid, the messages sent to the provider contain the four rectangle numbers
  and the placement instruction; when it is absent, they are identical to the messages sent without
  this spec.
- A5: The client does not move or rewrite candidate shapes after validation: the imported shapes
  equal the validated candidate.

## Out of scope

- Guaranteeing, or measuring, that the generated diagram does not overlap the existing drawing.
- Sending the existing shapes or the current description to the model.
- Placing shapes deterministically on the client; scrolling to the generated shapes is now specified
  by spec 0031.
- Latency or reasoning-budget work (issue #21).
