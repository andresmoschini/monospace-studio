---
id: 0052
title: Polish sidebar alignment, dividers, hover/active feedback, and sticky creation tools
status: implemented
---

# 0052 — Polish sidebar alignment, section dividers, hover/active feedback, and make creation tools sticky

## Scope

Build on top of `0051` (UI polish) and `0050` (direct canvas interaction & shortcuts) without
modifying `monospace-wasm`, adding external dependencies, or introducing baseline debt:

- **Sidebar button alignment (`src/styles/toolbar.css`):**
  - Left-align icon and text tightly (`justify-content: flex-start; text-align: left;`) across all
    sidebar `.tool-btn` controls that pair an icon with a label (`File` including `New from AI`,
    `Tools` 2×2 grid, `History`, `Actions`, and `Properties`), fixing
    `.tool-palette-grid .tool-label` so `Tools` labels no longer stretch away from their icons.
  - Keep icon-only `Order` buttons (`.toolbar-row-order .tool-btn`) centered
    (`justify-content: center; text-align: center;`).
- **Subtle CSS-only section dividers (`src/styles/toolbar.css`, `src/styles/responsive.css`):**
  - Separate adjacent `.toolbar-section` blocks on desktop with a subtle top divider
    (`.toolbar-section + .toolbar-section`) and tuned `.toolbar` spacing so total sidebar height
    stays compact, without adding `<hr>` nodes to `Toolbar.tsx`.
  - Clear the top divider and extra top padding inside `@media (max-width: 767px)` in
    `src/styles/responsive.css` so the horizontal mobile toolbar rail stays clean.
- **Hover, focus, and click-down (`:active`) button feedback (`src/styles/toolbar.css`):**
  - Guard `.tool-btn:hover` with `:not(:disabled):not([aria-disabled="true"])` and raise contrast
    (`var(--bg-surface-hover)`, `var(--border-strong)`, `#f0f6fc`).
  - Add a dedicated `.tool-btn-ai:hover:not(:disabled):not([aria-disabled="true"])` rule so hovering
    `New from AI` strengthens its sky-to-indigo gradient and sky border instead of flattening it,
    and enhance `.tool-btn.is-active:hover:not(:disabled):not([aria-disabled="true"])` while
    preserving the base `.tool-btn.is-active` rules checked by `0051-A7`.
  - Add `:focus-visible` styling to `.tool-btn` and tactile click-down `:active:not(:disabled)`
    feedback (subtle `translateY(1px)` press and darker/firmer surface/border) across `.tool-btn`,
    `.tool-btn-ai`, `.zoom-step-btn`, `.zoom-reset-btn`, and `.connector-button`, disabling
    `transform` under `@media (prefers-reduced-motion: reduce)`.
- **Sticky creation tools (`src/canvas/use-canvas-pointer.ts`, `src/App.tsx`):**
  - Keep the active creation tool (`box`, `line`, or `connector`) selected after pointer creation
    finishes — including drag creation, Box/Line single-click creation, Connector single-click
    no-op, and invalid-preview release — so users can draw consecutive shapes without re-selecting
    the tool (refining the post-creation return-to-Select clause of `0045-A2..A5, A7` and
    `0047-A5`).
  - Leave connector hover rings cleared immediately on `pointerup` (`0047-A5`) and let the next
    `pointermove` refresh hover anchors against the updated geometry.
  - Keep the active `box` or `line` tool selected after centered keyboard creation via `Enter`
    (refining `0045-A8`).
  - Preserve every explicit exit and cancellation path back to `select`: `Escape` (mid-drag cancel
    and idle `Escape` cascade), `V`, clicking **Select**, right-click / `contextmenu`,
    `window.blur`, `pointercancel`, `New`/`Clear`, and AI generation flight start (`0045-A9`,
    `0050-A9`).
  - Keep historical specs `0045` and `0047` intact in `status: implemented` while retaining test
    citations for all their criteria alongside `0052-A4..A6`.

## Acceptance criteria

- A1: All sidebar `.tool-btn` buttons with icon + text (`File` including `New from AI`, `Tools` 2×2,
  `History`, `Actions`, `Properties`) left-align icon and label tightly (including
  `.tool-palette-grid .tool-label`), while icon-only `Order` buttons remain centered.
- A2: Adjacent `.toolbar-section` blocks render a subtle CSS-only top divider on desktop without
  inserting `<hr>` elements into `Toolbar.tsx`, and the top divider is reset to `0` under
  `@media (max-width: 767px)` in `src/styles/responsive.css`.
- A3: Sidebar buttons provide distinct enabled-only `:hover` contrast, a dedicated
  `.tool-btn-ai:hover` rule that preserves and enhances its gradient, `:focus-visible` outlines on
  `.tool-btn`, and tactile `:active:not(:disabled)` press-down feedback across `.tool-btn`, zoom
  controls, and connector buttons (disabling `transform` under `prefers-reduced-motion: reduce`),
  preserving `0051-A5` and `0051-A7`.
- A4: Completing pointer creation with `box`, `line`, or `connector` (drag create, Box/Line
  single-click, Connector single-click no-op, or invalid-preview release) retains the active
  creation tool so consecutive shapes can be drawn without re-selecting it, and leaves zero stale
  connector hover rings immediately after `pointerup` (refining `0045-A2..A5, A7` and `0047-A5`).
- A5: Pressing `Enter` outside editable controls while `box` or `line` is active commits the
  centered shape and retains the active creation tool (refining `0045-A8`).
- A6: Explicit exit and cancellation paths (`Escape` mid-drag or idle cascade, `V`, clicking
  **Select**, right-click/`contextmenu`, `window.blur`, `pointercancel`, `New`/`Clear`, and AI
  flight lock) continue returning to `select` cleanly (`0045-A9`, `0050-A9`), with zero entries in
  `tools/architecture-baseline.json` and `tools/crap-baseline.json`.

## Out of scope

- Any changes to `monospace-wasm`, `package.json`, `package-lock.json`, `src/styles/canvas.css`,
  `src/index.css`, or `src/workspace/Toolbar.tsx`.
- Adding an optional "lock tool" toggle button (sticky creation is always on by default).
- Changing `Escape` cascade order, keyboard shortcut keys, or connector snap precedence.
