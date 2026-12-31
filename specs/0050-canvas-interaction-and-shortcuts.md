---
id: 0050
title: Direct canvas 8-handle resize, connector visual feedback, and keyboard quick wins
status: implemented
---

# 0050 — Direct canvas 8-handle resize, connector visual feedback, and keyboard quick wins

<!-- cspell:words nwse nesw -->

## Scope

Upgrade direct canvas manipulation, connector visual feedback, and keyboard ergonomics on top of
`specs/0043`–`0049` without changing `monospace-wasm`:

- **8 box resize handles, move-from-border, semantic cursors, hover outline, and selection pill
  (`src/canvas/pointer-overlay.ts`, `src/canvas/pointer-machine.ts`,
  `src/canvas/use-canvas-pointer.ts`, `src/canvas/CanvasOverlay.tsx`,
  `src/canvas/CanvasViewport.tsx`):**
  - Replace full-side box resize edge strips with 8 dedicated resize handle squares (`nw`, `n`,
    `ne`, `e`, `se`, `s`, `sw`, `w`) projected in screen space.
  - Hide midpoint handles per axis whenever the projected side length on screen is shorter than
    `48px` (`widthPx < 48` hides `n`/`s`; `heightPx < 48` hides `e`/`w`), keeping the 4 corner
    handles visible on small boxes and reduced zoom levels.
  - Start box resize strictly from visible handle hit targets; treat the remaining box border and
    interior as move targets.
  - Compute explicit semantic cursors in `PURE_MODULES` for both hover and active drag: `move` on
    movable bodies and free box borders, directional resize cursors (`nwse-resize`, `nesw-resize`,
    `ns-resize`, `ew-resize`) on handles, `grab`/`grabbing` on `Space + pan` (global priority) and
    middle-button pan, and `crosshair` on creation tools (`Box`, `Line`, `Connector`).
  - Track `hoveredShapeId` in `Select` mode from `owners[row][col]` and render a subtle dashed SVG
    hover outline over unselected hovered shapes without altering selection or dispatching commands.
  - Keep `<mark class="diagram-selection">` intact (`0016-A1`) and render a floating selection pill
    above the selected shape (`Box #id · W×H`, `Line #id · len N`, `Connector #id · #from → #to` or
    `Connector #id · free`).
  - Hide or attenuate the prior selection frame/handles while a creation tool (`Box`, `Line`,
    `Connector`) is active so creation feedback stays uncluttered.
- **Advanced connector visual feedback (`src/canvas/pointer-overlay.ts`,
  `src/canvas/pointer-creation.ts`, `src/canvas/connector-snap.ts`,
  `src/canvas/CanvasOverlay.tsx`):**
  - Project and render a dashed guide line (`stroke-dasharray="2 2"`) connecting the amber anchor
    ring to the filled terminal circle whenever `anchorCell !== terminalCell` (`offset !== (0, 0)`
    or `out > 0`).
  - Render discreet `From` and `To` labels beside the selected connector's terminals, and apply
    `grab` (hover) / `grabbing` (drag) cursors on draggable connector terminals.
  - Enhance contrast and visibility of nearby attachment points during connector hover/creation and
    terminal dragging (building on `0047-A1..A6`), and highlight the snapped target shape's bounding
    outline alongside the live ghost preview before release.
  - Replace generic `"invalid"` connector drag badges with specific actionable reasons (for example
    `"Same anchor — pick another target"`).
- **Declarative keyboard shortcuts, canvas `Tab` cycling, and unified `Escape` cascade
  (`src/shortcuts.ts`, `src/workspace/shortcut-dispatch.ts`,
  `src/workspace/use-global-shortcuts.ts`):**
  - Refactor shortcut dispatch around a DOM-free declarative binding table in `PURE_MODULES`
    enforcing `isEditableTarget` (`<input>`, `<textarea>`, `<select>`, `[contenteditable]`),
    distinguishing `event.key.toLowerCase()` for letters from `event.code` for layout-dependent
    symbols and digits (`BracketLeft`, `BracketRight`, `Equal`/`NumpadAdd`,
    `Minus`/`NumpadSubtract`, `Digit0`/`Numpad0`), and calling `preventDefault()` explicitly for
    browser-intercepted combinations.
  - Preserve all existing shortcuts (`V`/`B`/`L`/`C`, `Arrow*`, `Shift+Arrow*`, `Enter`, `R`,
    `PageUp`/`PageDown`/`Home`/`End`, `Delete`/`Backspace`, `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` /
    `Ctrl+Y`, `Space + drag`, and `Ctrl/Cmd+Enter` inside `EditTextDialog`).
  - Add quick-win shortcuts: `Ctrl/Cmd+D` (Duplicate), `Tab` / `Shift+Tab` (cycle shape selection in
    deterministic order strictly when focus is inside `.canvas-viewport` and no modal is open), `+`
    (`Equal`/`NumpadAdd`), `-` (`Minus`/`NumpadSubtract`), `0` (`Digit0`/`Numpad0`) for zoom, `F`
    (Center view), `G` (Toggle Grid & Rulers), `X` (Swap ends when a connector is selected),
    `Ctrl/Cmd+J` (open `AiPromptModal`, without bare `/`), `Ctrl/Cmd+Shift+M` (Copy as Markdown with
    toast, avoiding `Ctrl/Cmd+Shift+C`), and `[`/`]` plus `Shift+[`/`Shift+]` via `event.code` as
    Z-order aliases.
  - Unify `Escape` priority strictly as: (1) cancel active pointer drag, (2) close active modal
    (`AiPromptModal` or `EditTextDialog`), (3) close `About & Roadmap` on mobile (`< 768px`), (4)
    return from creation tool (`Box`/`Line`/`Connector`) to `Select`, (5) clear shape selection, (6)
    close `About & Roadmap` on desktop (`>= 768px`).
  - Update control `title` tooltips and `aria-keyshortcuts` attributes to reflect the new bindings.

## Acceptance criteria

- A1: A selected `box` projects up to 8 dedicated resize handles (`nw`, `n`, `ne`, `e`, `se`, `s`,
  `sw`, `w`) and hides midpoint handles per axis whenever the projected side length on screen is
  less than `48px` (`widthPx < 48` hides `n`/`s`, `heightPx < 48` hides `e`/`w`), without rendering
  full-side resize edge strips.
- A2: Dragging a visible resize handle resizes the `box` with Option 1 clamping (`0043-A5`), whereas
  dragging any non-handle portion of the box border or interior moves the `box`; semantic cursors
  (`move`, `nwse-resize`, `nesw-resize`, `ns-resize`, `ew-resize`, `grab`/`grabbing` on
  `Space + pan`, `crosshair` on creation tools) update accurately during both hover and drag.
- A3: In `Select` mode, hovering over an unselected shape renders a subtle dashed SVG hover outline
  without changing selection or mutating the session, and clears on pointer leave or geometry
  updates.
- A4: Selecting any shape renders the floating selection pill with the type-specific format
  (`Box #id · W×H`, `Line #id · len N`, `Connector #id · #from → #to` or `Connector #id · free`)
  while preserving `<mark class="diagram-selection">`, and activating `Box`, `Line`, or `Connector`
  clears or attenuates prior selection chrome.
- A5: A selected connector renders `From` and `To` labels beside its terminals, switches cursor to
  `grab` on terminal hover and `grabbing` while dragging a terminal, and draws a dashed guide line
  (`stroke-dasharray="2 2"`) between the amber anchor ring and filled terminal whenever
  `anchorCell !== terminalCell`.
- A6: Creating or dragging a connector near boxes or lines displays high-contrast nearby attachment
  points (preserving `0047-A1..A6`) and highlights the snapped target shape's outline alongside the
  live ghost preview before release.
- A7: Attempting an invalid connector drop (such as targeting the same origin anchor) displays a
  descriptive reason in `[data-testid="drag-badge"]` (for example
  `"Same anchor — pick another target"`) instead of bare `"invalid"`.
- A8: A DOM-free declarative shortcut table handles all preserved bindings and all new quick-win
  shortcuts (`Ctrl/Cmd+D`, `+`/`-`/`0` via `event.code`, `F`, `G`, `X`, `Ctrl/Cmd+J`,
  `Ctrl/Cmd+Shift+M`, `[`/`]` and `Shift+[`/`]` via `event.code`, and `Ctrl/Cmd+Enter` in
  `EditTextDialog`), calling `preventDefault()` on browser-conflicting combinations and ignoring
  letter/symbol shortcuts inside editable targets.
- A9: `Tab` and `Shift+Tab` cycle selection across shapes in deterministic order only when focus is
  inside `.canvas-viewport` and no modal is open (never trapping keyboard navigation outside the
  canvas), and `Escape` resolves strictly one layer per keystroke in the 6-level order: active
  drag > active modal > mobile `About & Roadmap` > creation tool > clear selection > desktop
  `About & Roadmap`.
- A10: Control `title` tooltips and `aria-keyshortcuts` reflect the new shortcuts, historical specs
  `0017` and `0021` are marked `superseded`, and no new entries are added to
  `tools/architecture-baseline.json` or `tools/crap-baseline.json`.

## Out of scope

- Command Palette (`Cmd/Ctrl+K`), keyboard cheat-sheet modal (`?`), context menus, or 5-cell nudge
  shortcuts.
- Multi-selection or `monospace-wasm` engine changes.
- More than four cardinal anchors (`top`, `right`, `bottom`, `left`) per shape.
