---
id: 0044
title: Direct pointer manipulation of connector terminals and free connectors
status: implemented
---

# 0044 — Direct pointer manipulation of connector terminals and free connectors

## Scope

Extend Monospace Studio's screen-space SVG overlay and pointer state machine (`specs/0043`) with
direct mouse manipulation of connector terminals (`from`/`to`), anchor proximity and snapping, and
whole-connector dragging when both endpoints are free points:

- **Connector terminal handles and `anchorCell` highlight (`CanvasOverlay` +
  `pointer-overlay.ts`):**
  - When a `connector` is selected, render no outer bounding box frame; keep inline
    `<mark className="diagram-selection">` (`specs/0016`) and draw terminal handles only for
    resolved endpoints (`from !== null`, `to !== null`), tolerating broken references (`null`)
    without throwing or rendering stray handles.
  - Render each resolved endpoint handle at `terminalCell` using a filled circle (`●`) when
    `anchorCell !== null` (attached reference) and a hollow circle (`○`) when `anchorCell === null`
    (free point). When both `from` and `to` resolve to the same cell, hit-testing prioritizes `to`
    over `from` deterministically.
  - Highlight `anchorCell` subtly with an attachment ring whenever
    `anchorCell !== null && (anchorCell.x !== terminalCell.x || anchorCell.y !== terminalCell.y)` —
    covering non-zero `out`, non-zero `offset`, and `symbol`/`glyph` terminals where
    `effective_out = out + 1`.
- **Pure proximity and deterministic snap (`src/canvas/connector-snap.ts`, in `PURE_MODULES`):**
  - Register `src/canvas/connector-snap.ts` in `PURE_MODULES` (`eslint.config.ts`).
  - While dragging a `from` or `to` terminal handle, consider every `box` and `line` in
    `PictureGeometry.all()` (excluding `connector` shapes) whose maximum-axis cell distance
    (`max(|dx|, |dy|)` from the pointer cell to the shape's
    `[x, x + width - 1] x [y, y + height - 1]` bounds, `0` when inside) is `<= 3` cells, and softly
    illuminate all four `ResolvedAnchor` cells of those nearby shapes in the SVG overlay.
  - Activate snap (and strong highlight on the winning anchor) only when the clamped pointer cell
    matches either `anchor.cell` or the adjacent leaving cell
    `anchor.cell + leavingVector(anchor.leaving)`.
  - Resolve ties across shapes and anchors with a strict deterministic priority order:
    1. Exact match on `anchor.cell` beats adjacent match on `anchor.cell + anchor.leaving`.
    2. Higher Z-order (later index in `PictureGeometry.all()`) wins.
    3. Canonical anchor order `top > right > bottom > left`.
- **Endpoint drop commands and protective no-op:**
  - Dropping on the endpoint's original `(target, anchor)` reference is a **protective no-op**: it
    emits no `hang` command so manually tuned `offset` and `out` values are preserved.
  - Dropping on a new valid `(target, anchor)` (validated by `session.preview(cmd, window)`
    returning `kind: "applied"`) commits `{ kind: "hang", id, end, target, anchor }` in one Undo
    step, whether the endpoint was previously a `point` or a `reference`.
  - Dropping in free space (no active snap target) commits
    `{ kind: "setEndpointPoint", id, end, at }` **omitting `leaving`** (preserving the prior leaving
    direction with no automatic inference in v1).
  - If `preview()` returns `kind: "invalid"` for the candidate command, do not mark the anchor as a
    valid snap target, display `from · invalid` / `to · invalid` in the badge, and emit zero
    `perform()` calls on release.
  - Floating badge text during terminal drag:
    - Valid snap target: `from → #<id> <anchor>` / `to → #<id> <anchor>` (for example
      `from → #2 top`).
    - Free space: `from (x, y)` / `to (x, y)`.
    - Invalid preview: `from · invalid` / `to · invalid`.
- **Free connector body dragging:**
  - Allow click-and-drag moving of a connector body (`~4 px` threshold, badge `(+dx, +dy)`) **only**
    when `from !== null && to !== null && from.anchorCell === null && to.anchorCell === null`.
  - If either endpoint is attached (`anchorCell !== null`) or unresolved (`null`), clicking or
    dragging the connector body only selects it and never starts a move drag or detaches endpoints.
- **Coexistence and cancellation:**
  - Full coexistence with `ConnectorEndpointEditor` (fine `offset`/`out`/`leaving`/`terminal`/
    `glyph`/`invertTerminals` edits stay synchronized via `settleRecordedStep(..., "keep")`), legacy
    `addConnectorMode` / `activeEndpointPick`, and `mutationsLocked` (`0029-A3`): terminal handles
    and free-connector dragging do not start while `mutationsLocked` or pick modes are active, and
    `Escape` / `window.blur` / right-click / AI flight start cancel any active terminal or connector
    drag cleanly without touching history.

## Acceptance criteria

- A1: Selecting a connector renders handles at each resolved `terminalCell` (`●` filled when
  `anchorCell !== null`, `○` hollow when `anchorCell === null`), tolerates `from === null` or
  `to === null` without error, and highlights `anchorCell` whenever
  `anchorCell !== null && (anchorCell.x !== terminalCell.x || anchorCell.y !== terminalCell.y)`
  (including `symbol`/`glyph` terminals with `out === 0` via `effective_out`).
- A2: While dragging a connector terminal, all four `ResolvedAnchor` positions of every `box` and
  `line` within `<= 3` cells (maximum-axis distance to `bounds`) are illuminated in the overlay,
  while shapes beyond `3` cells and `connector` shapes are not illuminated.
- A3: Snapping activates on `anchor.cell` or `anchor.cell + anchor.leaving` and breaks ties in the
  exact deterministic order: exact `anchor.cell` > `anchor.cell + anchor.leaving` > higher Z-order
  (later in `PictureGeometry.all()`) > `top > right > bottom > left`.
- A4: Dropping an attached terminal back onto its original `(target, anchor)` is a protective no-op
  that emits zero `perform()` calls and preserves existing `offset` and `out` values.
- A5: Dragging a `point` or `reference` terminal onto a different valid `(target, anchor)` previews
  live with `from → #<id> <anchor>` / `to → #<id> <anchor>`, updates both `<pre>` and `<svg>` from
  `preview()`, and commits a single relaxed `hang` command in one Undo/Redo step on release.
- A6: Dragging a terminal into free space previews live with `from (x, y)` / `to (x, y)` and commits
  `{ kind: "setEndpointPoint", id, end, at }` without a `leaving` field in one Undo/Redo step; when
  `preview()` returns `invalid`, the badge shows `<end> · invalid` and releasing emits zero
  `perform()` calls.
- A7: Dragging the body of a connector moves it (`(+dx, +dy)` badge, live `preview()`, one `move`
  step on release) if and only if
  `from !== null && to !== null && from.anchorCell === null && to.anchorCell === null`; connectors
  with any attached or `null` endpoint only select on click and never start a body drag.
- A8: `Space + drag` and middle-button drag still pan when starting over a connector terminal
  handle, and `Escape`, `window.blur`, right-click, or AI generation flight start cancel any active
  terminal or connector drag cleanly without altering history.
- A9: Connector terminal and body drags stay disabled while `mutationsLocked` or legacy
  `addConnectorMode` / `activeEndpointPick` is active, stay synchronized with
  `ConnectorEndpointEditor` after committed drags, and add no new entries to
  `tools/architecture-baseline.json` or `tools/crap-baseline.json`.

## Out of scope

- Hit-slop around connector segments (`owners[r][c]` remains exact).
- `Alt` modifier to suppress anchor snapping, automatic `leaving` inference on free-space drops, and
  quick-connect from selected boxes or lines.
- Direct connector creation tool mode and removal of `addConnectorMode` / `endpointPick` (Block S3 /
  Wave 3).
