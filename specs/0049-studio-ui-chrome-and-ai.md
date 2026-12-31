---
id: 0049
title: Redesign Studio UI chrome, ergonomic toolbar, StatusBar, and AI modal
status: implemented
---

# 0049 — Redesign Studio UI chrome, ergonomic toolbar, StatusBar, and AI modal

## Scope

Streamline the Monospace Studio desktop chrome, toolbar, status bar, right-hand panel, and AI
generation flow without changing `monospace-wasm` or adding external icon or notification
dependencies:

- **Inline SVG iconography and informative Toast system (`src/ui/icons.tsx`, `src/ui/Toast.tsx`):**
  - Provide a minimal internal module of monochrome `16x16` inline SVG icons (`currentColor`, zero
    external icon dependencies) replacing the colored `📂` emoji and ambiguous duplicate Unicode
    glyphs (`⧉`, `⬇`) across toolbar and camera controls.
  - Provide a floating, non-blocking, strictly informative `Toast` component (no action buttons and
    no inline `Undo` button; auto-dismisses after ~3 seconds; supports informational and transient
    error variants).
  - Route transient action confirmations (`"Copied as Markdown"`, `"Share link copied"`,
    `"Canvas cleared"`, `"Generated with <profile> (<X.Xs>)"`) and transient quick-action errors
    (clipboard failures, oversized `#d=` Share links) to `Toast` without mutating trigger button
    labels or widths. Keep blocking WASM/session errors, file/URL `#d=` load errors, and
    modal/editor validation errors on inline `role="alert"` channels.
- **Redesigned `StatusBar` and migrated `CameraControls` (`src/workspace/StatusBar.tsx`,
  `src/workspace/workspace-view-model.ts`):**
  - Display active tool and shortcut on the left (for example `Select [V]`), followed by the
    selected shape summary (`#id · Box · W×H`, `#id · Line · len N`, `#id · Connector · #from → #to`
    or `free`) or total shape count (`N shapes` / `Empty canvas`), omitting live cursor `(col, row)`
    coordinates to avoid `pointermove` re-renders.
  - Display compact diagram dimensions (for example `47 × 156`) and migrated `CameraControls`
    (`Zoom -`, `100%`, `Zoom +`, `Center view`, `Grid & Rulers`) on the right.
  - Remove internal engine/owner jargon (`"Owners tracked: ..."`, `"Engine: monospace-wasm"`) and
    the duplicate repository link from `StatusBar`, while exposing rendered origin metadata on the
    canvas stage element for test helpers.
  - Remove the `Canvas` section from the left `Toolbar` and place `Copy as Markdown` under `File`.
- **Persistent `About & Roadmap` panel and removal of `TopBar` (`src/workspace/RoadmapDrawer.tsx`,
  `src/workspace/use-workspace-chrome.ts`):**
  - Remove `TopBar` completely (including `"Merry Shipmas '26"` and `"WASM Live"`), reducing
    `.studio-shell` to two rows (workspace area and `StatusBar`).
  - Move the `┌┐ Monospace Studio` brand header to the top of the left `Toolbar` and `Share` into
    `File`.
  - Rename the right-hand panel to **About & Roadmap**, add an explicit hide control (`Hide ▸`),
    consolidate external links (`Docs`, `andresmoschini/monospace`,
    `andresmoschini/monospace-studio`), persist open/closed state in `localStorage` (open by default
    on desktop first visit, closed by default on mobile `< 768px`, ignoring storage failures
    silently), and render a discreet floating `About & Roadmap ◂` tab in the top-right canvas corner
    whenever the panel is closed (accessible on both desktop and mobile `< 768px`).
- **Ergonomic left `Toolbar` and compact `Properties` (`src/workspace/Toolbar.tsx`,
  `src/workspace/ConnectorEndpointEditor.tsx`):**
  - Order the left `Toolbar` strictly into 7 sections: Brand header, `File` (`New`, `New from AI`,
    `Open`, `Save`, `Export as text`, `Copy as Markdown`, `Share`), `History` (compact horizontal
    `Undo | Redo` row), `Tools` (`Select`, `Box`, `Line`, `Connector`), `Actions` (compact
    horizontal `Duplicate | Delete` row), `Order` (compact 4-icon Z-order row with tooltips and
    shortcuts), and `Properties`.
  - Keep `Stroke` always visible in `Properties` (disabled without a selection); show `Edit text`
    below `Stroke` for a selected `box`; show `ConnectorEndpointEditor` with `Swap ends` at the top
    and `From | To` tabs showing one endpoint at a time for a selected `connector`, fixing the
    `"To custom glyph"` label so it never clips at `214px`.
  - Unify `New` to clear the canvas directly via one undoable `clear` step without a confirmation
    modal, firing the `"Canvas cleared"` toast; retire `NewDiagramDialog`, `use-new-diagram-dialog`,
    `Later → Text Tool`, `Selected shape: id`, `Clear`, and the `Move`/`Resize`/`Rotate line`
    toolbar buttons. Preserve empty-canvas startup, `Shift+Arrow` resize, and `Undo`/`Redo`.
  - Bring `Toolbar.tsx` within the standard complexity budget (`CC <= 20`) and clear
    `tools/architecture-baseline.json` and `tools/crap-baseline.json`.
- **Unified AI Modal and Floating Pill (`src/workspace/ai-prompt-config.ts`,
  `src/workspace/AiPromptModal.tsx`, `src/workspace/AiFloatingPill.tsx`):**
  - Retire the fixed top `PromptBar`.
  - Provide two entry points into a single accessible `AiPromptModal` (`role="dialog"`,
    `aria-modal="true"`): `File → New from AI` (preselects `Create / Replace`) and a bottom-edge
    `AiFloatingPill` (preselects `Modify` when shapes exist, or `Create / Replace` on an empty
    canvas).
  - Place the mode selector (`Create / Replace`, `Modify`, `Add below`) at the top of the modal,
    disabling `Modify` and `Add below` when the canvas is empty; swap contextual example chips
    between the 4 creation examples (`Create / Replace`, `Add below`) and 4 editing examples
    (`Modify`).
  - Inside the modal textarea, `Enter` inserts a newline and `Ctrl+Enter` / `Cmd+Enter` submits;
    keep the existing `Profile` selector (`Luna · medium`, `Luna · low`, `Mini · low`) and
    `prefers-reduced-motion` spinner.
  - Keep the modal open with an inline `role="alert"` and intact prompt text if generation fails; on
    success, close the modal and display an informative toast naming the resolved profile and
    latency (for example `"Generated with Luna · medium (1.2s)"`).

## Acceptance criteria

- A1: `src/ui/icons.tsx` renders monochrome `16x16` inline SVG icons inheriting `currentColor`
  without adding external icon packages to `package.json`, replacing `📂` and duplicate `⧉`/`⬇`
  glyphs across the toolbar and camera controls while respecting disabled states.
- A2: `Toast` renders floating, non-blocking, strictly informative messages (with no action buttons)
  that auto-dismiss after ~3 seconds; `Copy as Markdown` shows `"Copied as Markdown"` and `Share`
  shows `"Share link copied"` without mutating button labels or widths, and clipboard or
  oversized-share failures surface the toast error variant (`role="alert"`) while session/file/URL
  load errors remain inline `role="alert"`.
- A3: `StatusBar` displays active tool with shortcut and either selected shape summary or total
  shape count on the left (with no live cursor `(col, row)` coordinates), compact diagram dimensions
  and `CameraControls` (`-`, `100%`, `+`, `Center view`, `Grid & Rulers`) on the right, and omits
  `"Owners tracked"`, `"Engine: monospace-wasm"`, and the duplicate repository link.
- A4: The `Canvas` section is removed from the left `Toolbar`, `Copy as Markdown` is available under
  `File`, and camera controls in `StatusBar` preserve zoom, reset, `Center view`, and
  `Grid & Rulers` behavior including during active AI generation (`0029-A3`).
- A5: `TopBar` is absent from the DOM (no `"Merry Shipmas '26"` or `"WASM Live"`),
  `┌┐ Monospace Studio` renders as the left `Toolbar` header, and `Share` resides in
  `Toolbar → File`.
- A6: **About & Roadmap** opens by default on desktop first visit, renders an explicit hide control
  and external links (`Docs`, `andresmoschini/monospace`, `andresmoschini/monospace-studio`),
  persists open/closed state in `localStorage` across reloads without alerting on storage errors,
  shows the floating `About & Roadmap ◂` tab when closed, and remains usable on mobile (`< 768px`).
- A7: The left `Toolbar` renders the exact 7 sections in order (Brand, `File`, `History`, `Tools`,
  `Actions`, `Order`, `Properties`) with compact horizontal rows for `History`, `Actions`, and
  `Order`, and retires `Later → Text Tool`, `Selected shape: id`, standalone `Clear`, `Move`,
  `Resize`, and `Rotate line` toolbar buttons while preserving empty-canvas startup, keyboard
  `Shift+Arrow` resize, and `Undo`/`Redo`.
- A8: `File → New` clears a non-empty canvas directly in one undoable `clear` step without opening a
  confirmation modal, displays the `"Canvas cleared"` toast, restores the diagram on `Undo`, and
  `NewDiagramDialog` / `use-new-diagram-dialog` are retired.
- A9: In `Properties`, `Stroke` stays visible (disabled with no selection), `Edit text` appears for
  selected boxes, and `ConnectorEndpointEditor` shows `Swap ends` at the top with `From | To` tabs
  rendering one endpoint at a time without clipping `"To custom glyph"` at `214px`.
- A10: The fixed top `PromptBar` is removed; `File → New from AI` opens `AiPromptModal` in
  `Create / Replace`, and `AiFloatingPill` opens it in `Modify` when shapes exist or
  `Create / Replace` when empty, disabling `Modify` and `Add below` on an empty canvas and switching
  contextual example chips by mode.
- A11: Inside `AiPromptModal`, `Enter` inserts a newline and `Ctrl+Enter` / `Cmd+Enter` submits;
  generation errors stay inline inside the open modal without losing the prompt text, while
  successful generation closes the modal and displays an informative toast with profile and latency
  (reversible via `History → Undo` or `Ctrl/Cmd+Z`).
- A12: Historical specs `0008`, `0012`, `0018`, `0026`, `0035`, and `0036` are marked `superseded`,
  `Toolbar.tsx` meets `CC <= 20`, and `tools/architecture-baseline.json` and
  `tools/crap-baseline.json` hold zero entries (`complexity: {}`, `functions: {}`).

## Out of scope

- Editable document titles and title persistence in JSON or `#d=` URLs.
- WASM-rendered visual stroke previews inside the `Stroke` selector.
- Action buttons (such as `Undo`) inside `Toast`.
- Live cursor `(col, row)` coordinates in `StatusBar`.
- Deep mobile (`< 768px`) layout redesign beyond keeping existing mobile navigation functional.
- Direct canvas 8-handle resize, connector overlay refinements, and keyboard shortcut quick wins
  (covered in `specs/0050-canvas-interaction-and-shortcuts.md`).
