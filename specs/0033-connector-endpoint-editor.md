---
id: 0033
title: Edit a selected connector's endpoint anchors and terminal tips
status: implemented
---

# 0033 — Edit a selected connector's endpoint anchors and terminal tips

## Scope

When a connector is selected on the canvas, the left toolbar gains a compact connector editor for
its two endpoints: each endpoint's attachment anchor (or, for a free point, its exit direction) and
its terminal tip, plus a **Swap ends** action. Originally, the editor edited only the selected
connector's existing endpoints without choosing different From/To shapes; spec 0038 extends it with
canvas pick-mode **Attach** and **Change target** controls. All commands are `monospace-wasm`
commands already exposed by v0.1.11 (`hang`, `detachEndpoint`, `setEndpointLeaving`,
`setEndpointTerminal`, `invertTerminals`); no new dependency or upstream change. When the connector
is not selected the editor is not rendered, preserving the toolbar space for other selections.

### Control layout

Inside the toolbar Edit section, directly after the `.selected-shape` summary and before the Stroke
control (spec 0028), render `.connector-editor` only when `shapesById.get(selectedShapeId)` is a
connector (it disappears for no selection, boxes and lines, and after the connector is deleted or
replaced). It contains:

- **From** fieldset (legend `From`) and **To** fieldset (legend `To`), in that order, with **Swap
  ends** between them or directly beneath both. Endpoint summaries are read-only labels:
  `Attached · shape {id}` or `Free point ({x}, {y})` so the user knows which endpoint they edit
  without offering a shape picker.
- For a **reference endpoint** (`at.kind === "reference"`):
  - Native `<select>` labelled `From anchor` / `To anchor` with exactly `Top`, `Right`, `Bottom`,
    `Left` (values `top`, `right`, `bottom`, `left`), reflecting `at.anchor`. Changing the anchor
    re-anchors this same endpoint to its existing `at.shape` (changing targets is handled by the
    canvas pick-mode **Change target** button added in spec 0038, not the anchor select).
  - A small secondary button **Make free point** (`From`/`To` accessible name via
    `aria-label="Make From endpoint a free point"`) that dispatches `detachEndpoint` for that end.
- For a **free point endpoint** (`at.kind === "point"`):
  - No anchor select and no shape picker. Native `<select>` labelled `From exit` / `To exit` with
    exactly `Up`, `Right`, `Down`, `Left` (values `up`, `right`, `down`, `left`), reflecting
    `leaving`; changing it dispatches `setEndpointLeaving`.
  - No inline shape-picker dropdown (attaching a free point to a box or line via canvas pick mode is
    provided by spec 0038's **Attach** button).
- A native `<select>` labelled `From tip` / `To tip`, reflecting the endpoint's current terminal:
  - `None / Arm` → `{ kind: "arm" }` (the default `from` tip; no symbol)
  - `Solid` → `{ kind: "symbol", style: "solid" }`
  - `Outline` → `{ kind: "symbol", style: "outline" }`
  - `Arrow` → `{ kind: "symbol", style: "arrow" }`
  - `ASCII` → `{ kind: "symbol", style: "ascii" }`
  - `Solid pointer` → `{ kind: "symbol", style: "solid-pointer" }`
  - `Small solid` → `{ kind: "symbol", style: "small-solid" }`
  - `Small outline` → `{ kind: "symbol", style: "small-outline" }`
  - `Custom glyph` → `{ kind: "glyph", glyph }`
  - If an opened/generated description carries a symbol style outside those seven, include a
    selected disabled extra option `Unknown: {style}` so the select never misrepresents the current
    terminal; choosing any known option still works. This mirrors spec 0028's unknown stroke
    fallback.
  - Choosing an arm/symbol option immediately dispatches `setEndpointTerminal`.
  - Choosing **Custom glyph** reveals an optional single-glyph text input (labelled
    `From custom glyph` / `To custom glyph`) and an **Apply glyph** button; the input is prefilled
    when the terminal is already a glyph and starts empty otherwise. Local validation accepts
    exactly one grapheme cluster (`Intl.Segmenter(undefined, { granularity: "grapheme" })` when
    available, otherwise `Array.from(value).length === 1`); empty or multi-glyph input disables
    Apply and shows an inline `role="alert"` message (`Enter exactly one glyph.`). Tests that query
    this inline alert scope the query to the connector editor container (for example
    `within(editor).getByRole("alert")`) so it cannot collide with the page's main error alert.
    Apply dispatches `setEndpointTerminal` with `{ kind: "glyph", glyph: value }`; Enter in the
    input applies when valid. A failed command leaves the prior terminal selected. After a
    successful command the draft input syncs to the session terminal.
- **Swap ends** button (`⇄` icon, label `Swap ends`, title `Swap the tips of both ends`), located
  beneath the two fieldsets, dispatches `{ kind: "invertTerminals", id }`. It swaps the two terminal
  tips only (anchor/point geometry stays where it is as defined by the wasm command); the two tip
  selects update to their new values. (The command is `invertTerminals`, not an endpoint-geometry
  swap.)
- All controls are disabled (native `disabled`) while spec 0029's generation mutation lock is
  active, with the shared disabled opacity/cursor styling. Labels are visible or programmatically
  associated; controls are keyboard operable in native tab order.

### Command handling and state

All of the following go through spec 0029's central user-mutation gate and, when a recorded step is
accepted, `settleRecordedStep(session, touched, "keep")` so the picture re-renders in the current
window preserving origin/scroll and selection, clears the generation telemetry badge and `#d=` hash,
and keeps undo/redo availability accurate. Read the latest endpoint state from the active session
(`shapesById` refreshed on every session render/settlement); after Undo/Redo the form reflects the
restored anchors, exit directions and tips.

- `setEndpointLeaving`: `{ kind: "setEndpointLeaving", id, end: "from" | "to", leaving }` for a
  point endpoint.
- `setEndpointTerminal`: `{ kind: "setEndpointTerminal", id, end, terminal }` for arm, symbol or
  glyph terminals.
- `detachEndpoint`: `{ kind: "detachEndpoint", id, end }` for a reference endpoint; converts it to a
  point at the engine's computed position/leaving and shows exit-direction controls.
- **Anchor change on a reference endpoint**: wasm's `hang` only accepts a point endpoint (verified
  against v0.1.11: calling it on a reference returns `null`), so dispatch `detachEndpoint` followed
  immediately by
  `hang { kind: "hang", id, end, target: previous.at.shape, anchor: selectedAnchor }`. The target is
  always the endpoint's already-attached shape id. On success settle once after the second command;
  this records two undoable steps (one Undo leaves the endpoint detached, a second restores the
  previous anchor), which must be documented in the helper/spec and covered by a test. If
  `detachEndpoint` returns `null`, no-op. If `hang` returns `null` or throws, attempt
  `session.undo()` to restore the detached step; after a successful rollback, resynchronize React
  state from the engine (including recomputing `canUndo()` and `canRedo()` so the Undo/Redo controls
  reflect the restored history, since the rollback may move an entry onto the redo stack) and
  re-render the restored state without clearing badge/hash as if a recorded edit had succeeded; a
  throw shows the error in the visible `role="alert"`, a `null` is silent. If rollback itself
  throws, show that error in `role="alert"` and render the actual session state.
- `invertTerminals`: `{ kind: "invertTerminals", id }`.
- A `null` return from any single command is a silent no-op: no re-render, no settlement, no alert,
  and the controlled select/input snaps back to the session value. A thrown error shows the error in
  the visible `role="alert"` and leaves the picture, selection and Undo/Redo availability as they
  were (for the compound re-anchor, per the rollback rule above).
- A render failure after a recorded command uses `settleRecordedStep`'s existing error alert
  channel; selection and form values still read the session's actual state.

### Visual specification

Keep the editor compact within the desktop 214px toolbar and use existing CSS variables from
`src/styles/base.css` (no new library/design system). Add styles to `src/styles/toolbar.css`:

- `.connector-editor`:
  `display:flex; flex-direction:column; gap:0.4rem; margin:0.15rem 0 0.35rem; padding:0.45rem; border:1px solid var(--border-subtle); border-radius:0.45rem; background:rgba(11,14,20,0.35);`.
- `.connector-editor fieldset`:
  `display:flex; flex-direction:column; gap:0.28rem; min-width:0; margin:0; padding:0; border:0;`,
  each with `<legend className="endpoint-heading">` at
  `font-size:0.62rem; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:var(--text-muted); padding:0; margin:0 0 0.1rem;`.
- `.endpoint-kind`:
  `margin:0; font-family:var(--font-mono); font-size:0.62rem; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;`
  (full text in `title` if it can truncate).
- `.connector-field`:
  `display:grid; grid-template-columns:4.25rem minmax(0, 1fr); align-items:center; gap:0.3rem; font-size:0.64rem; color:var(--text-secondary);`.
  Labels use `font-weight:600; white-space:nowrap;`.
- `.connector-select`, `.connector-glyph-input`: match `.stroke-select`/`.prompt-input` tokens —
  `min-width:0; padding:0.22rem 0.3rem; border-radius:0.35rem; border:1px solid var(--border-strong); background:var(--bg-surface); color:var(--text-primary); font:inherit; font-size:0.68rem;`;
  focus-visible uses the existing sky outline
  `2px solid rgba(56,189,248,0.55); outline-offset:1px;`; disabled opacity `0.5`.
- `.connector-glyph-row`: `display:flex; gap:0.25rem; align-items:center;` with input
  `flex:1; min-width:0;` and `.connector-glyph-apply` a compact secondary button
  (`padding:0.2rem 0.4rem; border-radius:0.35rem; border:1px solid var(--border-strong); background:var(--bg-surface); color:var(--text-primary); font-size:0.64rem; cursor:pointer;`)
  disabled with opacity `0.5`.
- `.connector-inline-error`: `margin:0; color:#fecaca; font-size:0.64rem;` (also carries
  `role="alert"`).
- `.connector-button` (Make free point / Swap ends): reuse `.tool-btn` paint tokens without the wide
  row
  (`display:inline-flex; justify-content:center; gap:0.3rem; padding:0.28rem 0.4rem; border-radius:0.38rem; border:1px solid var(--border-strong); background:var(--bg-surface); color:var(--text-primary); font-size:0.68rem; cursor:pointer;`),
  hover uses `var(--bg-surface-hover)` / sky border, disabled opacity `0.5`. Swap ends spans the
  editor width (`width:100%`), Make free point is full-width within its fieldset. No transitions
  beyond the existing 0.14s ease hover pattern.
- Mobile (`responsive.css` under `max-width: 767px`): the toolbar becomes the horizontal bottom
  rail, so `.connector-editor` switches to
  `flex-direction:row; align-items:flex-end; gap:0.35rem; flex-shrink:0; margin:0; padding:0 0.1rem; border:0; background:none;`;
  fieldsets stay `min-width:7.5rem`; `.connector-button` becomes
  `width:auto; flex-shrink:0; padding:0.28rem 0.5rem; white-space:nowrap;`. The rail already scrolls
  horizontally; do not introduce vertical overflow or hide the controls.

## Acceptance criteria

- A1: With a connector selected, the toolbar renders the From/To editor with current endpoint kind,
  anchor or exit direction, and terminal; it is absent for no selection/box/line and never renders a
  shape-picker dropdown (spec 0038 adds canvas pick-mode **Attach** and **Change target** buttons).
  It reflects current values after selection changes and after Undo/Redo, and shows an unknown
  symbol style as a selected disabled fallback instead of misrepresenting it.
- A2: Changing a reference endpoint's anchor re-anchors the same shape via `detachEndpoint` then
  `hang` with the existing target id and chosen anchor; **Make free point** dispatches
  `detachEndpoint`; changing a free point's exit dispatches `setEndpointLeaving`. The picture
  updates and the form shows the resulting point/reference state; a successful anchor change is
  documented/tested as two undo steps. None of the anchor/exit/detach controls change an endpoint to
  a different shape (retargeting via canvas pick mode is covered by spec 0038).
- A3: Choosing a known arm/symbol tip dispatches `setEndpointTerminal` with the exact `{kind:"arm"}`
  or `{kind:"symbol",style}` object; the seven symbol styles plus `None / Arm` map as listed. Custom
  glyph accepts exactly one grapheme cluster, disables Apply and shows the inline alert for
  empty/multiple input (tests scope the `role="alert"` query to the editor container so it does not
  collide with the main alert), and applies `{kind:"glyph",glyph}` on Apply/Enter; round-trips
  through Undo/Redo and selects `Custom glyph` when the current terminal is a glyph.
- A4: **Swap ends** dispatches `invertTerminals` and both tip selects show the swapped terminals
  (endpoint positions unchanged). Every accepted edit settles through `settleRecordedStep`: current
  origin/scroll and selection are preserved, telemetry badge and `#d=` hash clear, and Undo/Redo
  repaint and re-enable/disable exactly as recorded. A recorded edit after Undo/Redo clears the
  badge and hash again.
- A5: All connector controls are disabled and no command runs while the generation mutation lock is
  active. A `null` command return is a silent no-op with controls snapping back to session values; a
  thrown error shows the visible `role="alert"` and leaves picture, selection and Undo/Redo
  availability unchanged. A failed compound anchor re-anchor attempts rollback to the previous
  endpoint and reports the error without falsely clearing generation state; after a successful
  rollback the React state resynchronizes from the engine so Undo/Redo availability
  (`canUndo()`/`canRedo()`) and the editor fields reflect the restored session.

## Out of scope

- Adding/removing connectors, inline shape-picker dropdowns (canvas pick-mode **Attach** and
  **Change target** are added by spec 0038), or moving an endpoint freely along cells (drag
  endpoints/free-point geometry).
- Changing connector stroke here (spec 0028 owns stroke), line routing style, label text, or
  connector z-order.
- Editing boxes' or lines' endpoints; only connectors have the endpoint editor.
- Changing `monospace-wasm` commands/semantics or adding atomic batching for the detach+hang
  sequence.
- Persisting editor draft state across selection changes or reloads.
