---
id: 0043
title: Screen-space SVG overlay, direct pointer move, and resize
status: implemented
---

# 0043 — Screen-space SVG overlay, direct pointer move, and resize

## Scope

Add direct pointer manipulation for moving and resizing `box` and `line` shapes on Monospace
Studio's free-camera canvas (`specs/0042`), backed by `session.preview(command, window)` and
`PictureGeometry` (`specs/0041`):

- **Screen-space overlay and floating badge (`src/canvas/CanvasOverlay.tsx` + CSS):**
  - Render an `<svg>` overlay and a floating drag badge as siblings of `<pre>` inside
    `.diagram-stage`, outside any `translate3d` or `scale()` transform, projecting cells with
    `cellToScreen(cell, camera, metrics)`.
  - Preserve inline `<mark className="diagram-selection">` runs inside `<pre>` (`specs/0016`)
    unchanged.
  - For a selected `box`, draw a subtle `1 px` screen-space frame around `bounds`, four square
    corner handles (`nw`, `ne`, `sw`, `se`, constant screen size `~8x8 px`) positioned over the
    corner cells (not outside), and four draggable edge hit zones (`n`, `e`, `s`, `w`) with
    directional resize cursors.
  - For a selected `line`, draw a subtle `1 px` screen-space frame along `bounds` and two square
    endpoint handles (`w`/`e` for horizontal lines, `n`/`s` for vertical lines) over its end cells;
    resizing keeps the current axis (no auto-rotation in v1).
  - Do not display attachment points at rest on selected shapes.
  - Show a compact screen-space floating badge near the pointer only during an active drag:
    - Moving `box` or `line`: `(x, y)` (target top-left `at` cell).
    - Resizing `box`: `W × H` (for example `14 × 5`).
    - Resizing `line`: `len N` (for example `len 8`).
- **Pure geometry, clamping, and pointer state machine (`PURE_MODULES`):**
  - Register `src/canvas/pointer-overlay.ts` and `src/canvas/pointer-machine.ts` in `PURE_MODULES`
    (`eslint.config.ts`) with no DOM, React, or `monospace-wasm` imports.
  - Clamp pointer coordinates to the visible stage rectangle (`[0, stageWidth) x [0, stageHeight)`)
    before calling `screenToCell(...)` during any active drag (no edge auto-pan in v1).
  - Deterministic handle hit-test order: on a `box`, corners (`nw > ne > sw > se`) take priority
    over edges (`n > e > s > w`); on a `line` of `len === 1` (overlapping endpoints), the far end
    (`e` for horizontal, `s` for vertical) takes priority so dragging immediately extends the line.
  - **Option 1 resize clamping in `PURE_MODULES`:** clamp raw cell deltas `dx`/`dy` against the
    shape's initial `bounds` (`minWidth = 2`, `minHeight = 2` for `box`; `minLen = 1` for `line`;
    and signed 16-bit / unsigned 16-bit coordinate limits with `-0` normalized to `0`) before
    building commands so the opposite edge never slides when dragging from `n`/`w`/`nw`/`ne`/`sw`:
    - Emit `{ kind: "resize", id, by }` when the origin does not move (`e`, `s`, `se`).
    - Emit `{ kind: "batch", commands: [{ kind: "move", ... }, { kind: "resize", ... }] }` when the
      origin moves (`n`, `w`, `nw`, `ne`, `sw`).
    - Emit no command (`null`) when the net move and resize deltas are both zero.
- **Unified pointer coordinator (`src/canvas/use-canvas-pointer.ts`):**
  - Act as the single pointer event coordinator on `.diagram-stage` (no competing `pointerdown`
    listeners), preserving pan precedence: `Space + drag` and middle-button drag always pan the
    camera via `useCanvasCamera`, even when starting over a shape or an SVG handle.
  - Left-button `pointerdown` on a `box` or `line` enters `pendingMove` (`~4 px` threshold):
    - Releasing before `~4 px` leaves short-click selection and `dblclick` on a `box` (`0020-A1`)
      completely intact (no `setPointerCapture` or `preventDefault()` before crossing the drag
      threshold).
    - Crossing `~4 px` selects the shape (if unselected), acquires `setPointerCapture` defensively
      (`try/catch` with `hasPointerCapture` check on release), and starts live drag.
  - Left-button `pointerdown` on an eligible resize handle starts live resize immediately with
    defensive `setPointerCapture`.
  - During an active drag, invoke `session.preview(command, window)` only when the discrete target
    cell or computed command changes. Both `<pre>` (including `<mark>`) and `<CanvasOverlay>`
    consume `preview().picture` and `preview().geometry` (never invalidating cached
    `WasmDiagramSession.geometry()`).
  - Releasing with zero net delta (`(0, 0)`) or after `preview()` returned `noop` or `invalid`
    discards preview without calling `session.perform(...)`.
  - Releasing a valid drag clears preview and commits exactly one `session.perform(command)` through
    `runUserMutation` and `settleRecordedStep(session, result.affected, "keep")` (one Undo step,
    clearing telemetry badge and `#d=`, persisting draft). A `throw` or `invalid` response on drop
    restores the pre-drag view and shows a visible `role="alert"`.
- **Safe cancellation and coexistence (`specs/0029`, legacy pick modes):**
  - Cancel any active drag cleanly (discarding preview and releasing capture without mutating the
    session, Undo/Redo history, or calling `settleRecordedStep`) on:
    1. `Escape` (highest precedence in `dispatchGlobalKeyDown`, above modals, pick modes, roadmap,
       and deselection).
    2. `window.blur`.
    3. Right-click (`button === 2` / `contextmenu`).
    4. Start of an AI generation flight (`onFlightChange(true)` in `useGenerationBridge`) or session
       replacement.
  - While `mutationsLocked` or legacy pick modes (`addConnectorMode`, `activeEndpointPick`) are
    active, pointer downs on shapes or handles never start a drag or resize; short clicks keep
    selecting or feeding the active pick mode, and pan/selection stay operational (`0029-A3`).

## Acceptance criteria

- A1: Selecting a `box` renders a screen-space `<svg>` frame with four corner handles (`nw`, `ne`,
  `sw`, `se`) and four draggable edges projected with `cellToScreen` outside `translate3d`,
  selecting a `line` renders its frame and two axis endpoints (`len === 1` prioritizes far end
  `e`/`s`), no attachment points render at rest, and inline `<mark className="diagram-selection">`
  inside `<pre>` stays intact (`0016-A1`).
- A2: Pressing and dragging a `box` or `line` past the `~4 px` threshold selects it (if unselected),
  previews each discrete cell change via `session.preview(move, window)` so both `<pre>` and `<svg>`
  update together without mutating history, displays the `(x, y)` floating badge, and commits
  exactly one `session.perform({ kind: "move", ... })` on release through `runUserMutation` and
  `settleRecordedStep`.
- A3: Releasing a short click below `~4 px` selects without calling `preview()` or `perform()`,
  double-clicking a `box` still opens the text editor dialog (`0020-A1`) without `setPointerCapture`
  interference, and dropping a drag back at delta `(0, 0)` emits zero `perform()` calls.
- A4: Dragging any of the four corners or four edges of a `box`, or either endpoint of a `line`
  along its active axis, previews live with the `W × H` / `len N` badge, emits `{ kind: "resize" }`
  from `e`/`s`/`se` and `{ kind: "batch", commands: [move, resize] }` from `n`/`w`/`nw`/`ne`/`sw`,
  and commits as one atomic Undo/Redo step.
- A5: Option 1 clamping in `PURE_MODULES` clamps `dx`/`dy` against `bounds` (`minWidth = 2`,
  `minHeight = 2`, `minLen = 1`, and signed 16-bit / unsigned 16-bit limits) before building
  `batch([move, resize])` so dragging `n`/`w` edges past minimum size never slides the opposite edge
  and never emits out-of-range coordinates.
- A6: During any active drag, pointer coordinates are clamped to the visible stage rectangle before
  calling `screenToCell(...)`, and `setPointerCapture` / `releasePointerCapture` are called
  defensively on drag start and cleanup.
- A7: `Space + drag` and middle-button drag pan the camera even when starting over a shape body or
  an SVG resize handle, without competing `pointerdown` listeners or duplicate `onCellPress` calls.
- A8: Pressing `Escape` (taking priority over modals, pick modes, roadmap, and deselection),
  blurring the window (`window.blur`), right-clicking (`button === 2` / `contextmenu`), or starting
  an AI generation flight cancels an active drag cleanly, discards preview, releases capture, and
  leaves session state and Undo/Redo untouched.
- A9: When `preview()` returns `{ kind: "invalid" }`, the target is not treated as valid and
  releasing emits zero `perform()` calls; when `perform()` on release returns `invalid` or throws,
  the pre-drag picture stays intact and a visible `role="alert"` is shown.
- A10: When `mutationsLocked` or legacy `addConnectorMode` / `activeEndpointPick` is active, pointer
  interactions on shapes and handles do not start move or resize drags while pan, selection, and
  pick modes continue working (`0029-A3`), and no new entries are added to
  `tools/architecture-baseline.json` or `tools/crap-baseline.json`.

## Out of scope

- Direct pointer dragging of connector endpoints (`from`/`to`), anchor proximity/snap, and free
  connector body dragging (`specs/0044`).
- Direct shape creation tool modes (`Box`, `Line`, `Connector`) and removal of `addConnectorMode` /
  `endpointPick` (Block S3 / Wave 3).
- Edge auto-pan during drags, line auto-rotation while resizing, multi-selection, and smart guides.
