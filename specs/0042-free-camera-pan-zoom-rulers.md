---
id: 0042
title: Free camera, discrete cursor-centered zoom, synchronized rulers, and AI/keyboard navigation
status: implemented
---

# 0042 — Free camera, discrete cursor-centered zoom, synchronized rulers, and AI/keyboard navigation

## Scope

Replace Monospace Studio's native-scroll viewport pipeline (`specs/0009`, `0030`, `0031`, which move
to `status: superseded`) with a free-camera canvas architecture that supports crisp 1:1 monospace
rendering across eight discrete zoom levels, smooth sub-cell panning, synchronized dot grid and
rulers, and seamless coexistence with AI generation, keyboard editing, and existing pick modes:

- **Pure camera core (`src/canvas/camera.ts`, registered in `PURE_MODULES`):**
  - Camera state `{ panX, panY, zoomIndex }` where `(panX, panY)` is the CSS pixel offset of cell
    origin `(0, 0)` relative to the top-left corner of the fixed drawing stage.
  - Pure projection functions `cellToScreen(cell, camera, metrics)` and
    `screenToCell(point, camera, metrics)` using `Math.floor` (accurate for negative coordinates).
  - `windowRectForCamera(camera, stageSize, metrics)` returning `{ window, offsetPx }`:
    - Clamps `pan` and `(window.x, window.y)` strictly within signed 16-bit integer bounds
      (`-32768..=32767`) with no `-0` values so WASM rendering never receives out-of-range origins.
    - Computes sub-cell `offsetPx` in `(-charWidth, 0]` and `(-lineHeight, 0]` for CSS
      `translate3d`.
    - Computes `width` and `height` as `Math.ceil((stageSize - offsetPx) / cellSize)` clamped to
      `[1, 65535]`, requesting the extra `+1` column/row whenever sub-cell panning exposes a partial
      trailing edge.
  - `zoomCameraAtPoint(camera, nextZoomIndex, anchorScreenPx, prevMetrics, nextMetrics)` preserving
    the fractional cell under `anchorScreenPx`.
  - `centerCameraOnFootprint(footprint, stageSize, metrics, zoomIndex)`: centers
    `[min.x, max.x + 1] x [min.y, max.y + 1]` in `stageSize` (aligning `min` with a 1-2 cell margin
    on any axis where the footprint exceeds `stageSize`), or places `(0, 0)` at `(0, 0)` when
    `footprint === null`.
  - `ensureBoundsVisible(camera, bounds, stageSize, metrics, marginCells = 2)`: minimally adjusts
    `panX`/`panY` only when `bounds` lies outside the visible stage rect with margin; returns the
    camera unchanged when already visible.
  - `cameraForAiCandidate(mode, camera, candidateFootprint, resultFootprint, stageSize, metrics)`:
    always centers `resultFootprint` for `replace`; keeps the camera steady for `modify` if
    `resultFootprint` intersects the visible stage (centering `resultFootprint` only if completely
    off-screen); keeps the camera steady for `add` if `candidateFootprint` intersects the visible
    stage (centering `candidateFootprint` only if completely off-screen).
  - Synchronized column/row ruler tick helpers aligned to `(window, offsetPx, metrics)`.
- **Camera hook (`src/canvas/use-canvas-camera.ts`, composed by `use-viewport-renderer.ts`):**
  - Owns camera state (`panX`, `panY`, `zoomIndex`, default `DEFAULT_ZOOM_INDEX = 2` for `100%`),
    guarded `ResizeObserver` (`typeof ResizeObserver === "function"`), and a native non-passive
    `wheel` listener (`{ passive: false }`) on the viewport.
  - Supports free panning via: empty-space left drag (`pendingPan` threshold `~4 px`; a short click
    below threshold delegates to `handleCellPress(cell)` so selection, `addConnectorMode`, and
    `endpointPick` stay intact), `Space + drag` anywhere on the canvas (ignoring `Space` when focus
    is in an editable target or modal), middle-button drag, and wheel/touchpad scrolling.
  - Handles `Ctrl/Cmd + wheel` zoom by preventing browser zoom, queuing `pendingZoomAnchorRef`,
    updating `--zoom`, re-measuring the metrics probe in `useLayoutEffect`, and applying
    `zoomCameraAtPoint` with the freshly measured metrics.
  - Guards `setPointerCapture` / `releasePointerCapture` with method checks and `try/catch`.
- **DOM, CSS, metrics, and zoom/center UI:**
  - `ZOOM_LEVELS = [75, 85, 100, 115, 125, 150, 175, 200] as const` in `src/config.ts`.
  - Remove `padding: 0.75rem 0.9rem` coupling across `.canvas-metrics-probe`, `pre.diagram-canvas`,
    `.ruler-x-slice`, `.ruler-y-slice` (preserving horizontal padding matching
    `rulerYWidthForDigits`), `src/canvas/measure.ts`, and `src/canvas/CanvasViewport.tsx`.
  - `<main className="canvas-viewport" tabIndex={0}>` uses `overflow: hidden; touch-action: none;`.
    The fixed stage carries the CSS dot grid (`background-size` and `background-position` synced to
    camera and metrics) and serves as the `getBoundingClientRect()` reference for `screenToCell`
    hit-testing. The world layer applies `transform: translate3d(offsetPx.x, offsetPx.y, 0)` around
    `<pre className="diagram-canvas">` (`padding: 0`, `background: transparent`, no dashed borders,
    `user-select: none`). Rulers render as fixed bars synced to `window` and `offsetPx`.
  - Extract compact `src/workspace/CanvasZoomControls.tsx` rendered inside the `Toolbar` Canvas
    section (`-`, `{zoomPercent}%` resetting to `100%`, `+`, and `Center view`), preserving
    `Toolbar.tsx::Toolbar` complexity in `tools/architecture-baseline.json`.
  - Retire native-scroll modules and helpers: `src/canvas/use-frame-scheduler.ts`,
    `src/generation/auto-scroll.ts`, and native-scroll functions in `src/canvas/geometry.ts`
    (keeping `footprintRect` for `src/canvas/complete-text.ts`).
- **Navigation integration and test support:**
  - Center camera with `centerCameraOnFootprint` on: Open JSON, `#d=` shared link adoption, AI
    adoption with no live session, non-empty `localStorage` draft recovery at startup, AI `replace`,
    and clicking `Center view`; reset to `(0, 0)` on New diagram, Clear to empty, or empty startup
    draft.
  - Call `ensureBoundsVisible(session.geometry().boundsOf(id))` after keyboard/toolbar shape
    movement (`Arrow*`), resize (`Shift+Arrow*`), line rotation (`R`), and shape insertion or
    duplication (`Add box`, `Add line`, `Duplicate`). Keep camera unchanged on simple selection,
    Z-order, stroke change, and delete.
  - Preserve `0029-A3` (pan, zoom, `Center view`, `Grid & Rulers`, and selection remain active
    during AI generation flight) and keep `addConnectorMode` / `endpointPick` operational under
    arbitrary pan and zoom.
  - Add reusable jsdom pointer helper `src/test/support/pointer-events.ts`.

## Acceptance criteria

- A1: `windowRectForCamera` and camera panning clamp coordinates strictly within signed 16-bit
  bounds (`-32768..=32767`) with no `-0`, compute sub-cell `offsetPx` in `(-charWidth, 0]` and
  `(-lineHeight, 0]`, and expand `width`/`height` by `+1` cell when sub-cell pan exposes a trailing
  partial cell (bounded to `[1, 65535]`).
- A2: `cellToScreen` and `screenToCell` round-trip accurately across positive, zero, and negative
  cell coordinates and non-zero pan/zoom, and `CanvasViewport` hit-testing projects pointer
  coordinates against the fixed stage rectangle (working in jsdom regardless of `translate3d`).
- A3: `pre.diagram-canvas` renders with `padding: 0`, `background: transparent`, no dashed border,
  `user-select: none`, and `translate3d(offsetPx.x, offsetPx.y, 0)` inside an `overflow: hidden`
  viewport with `tabIndex={0}`, while the stage CSS dot grid and fixed X/Y rulers stay synchronized
  with camera pan, zoom, and negative origins, and `Copy as Markdown` / complete text export still
  renders the full `footprintRect`.
- A4: `ZOOM_LEVELS` exposes the 8 discrete levels `[75, 85, 100, 115, 125, 150, 175, 200]` starting
  at `100%` (index `2`), `CanvasZoomControls` provides `-`, `{zoomPercent}%` (reset to `100%`), `+`,
  and `Center view`, and `Ctrl/Cmd + wheel` uses a non-passive listener that prevents default
  browser zoom, re-measures metrics after `--zoom` commits, and preserves the fractional cell under
  the cursor via `zoomCameraAtPoint`.
- A5: Panning works via empty-space drag above the `~4 px` threshold (short clicks below threshold
  delegate to cell selection/pick mode), `Space + drag` (ignored while focused on editable inputs or
  open modals), middle-click drag, and wheel/touchpad scroll.
- A6: `centerCameraOnFootprint` centers the diagram on Open JSON, `#d=` link adoption, non-empty
  `localStorage` draft recovery at startup, AI `replace`, AI adoption with no session, and
  `Center view` (positioning empty diagrams at `(0, 0)`), while AI `modify` and `add` keep the
  camera steady when the relevant footprint intersects the visible stage and center it when
  completely off-screen.
- A7: Moving, resizing, rotating a line, or inserting/duplicating a shape via keyboard or toolbar
  invokes `ensureBoundsVisible` using `session.geometry().boundsOf(id)` so off-screen edits pan
  minimally into view, while simple selection, Z-order, stroke change, and delete do not move the
  camera.
- A8: During an active AI generation flight (`0029-A3`), panning, zooming (`-`/`100%`/`+`/wheel),
  `Center view`, `Grid & Rulers`, and canvas selection remain usable without calling
  `runUserMutation`, and legacy `addConnectorMode` / `endpointPick` remain fully functional under
  non-zero pan and non-100% zoom.
- A9: `src/test/support/pointer-events.ts` polyfills `PointerEvent` and pointer capture
  (`setPointerCapture`, `releasePointerCapture`, `hasPointerCapture`) for jsdom tests, and
  production code guards `ResizeObserver` and pointer capture calls safely.
- A10: Native-scroll modules (`use-frame-scheduler.ts`, `auto-scroll.ts`, and obsolete scroll
  helpers in `geometry.ts`) are retired, specs `0009`, `0030`, and `0031` are marked `superseded`,
  and no new entries are added to `tools/architecture-baseline.json` or `tools/crap-baseline.json`.

## Out of scope

- Screen-space `<svg>` overlays, floating drag badges, resize handles, or direct drag move/resize
  (Block S2 / Wave 1B).
- Mouse dragging of connector endpoints or free connector bodies, and anchor proximity/snap (Block
  S2 / Wave 2).
- Direct creation tool modes (`Box`, `Line`, `Connector`) and removal of legacy `addConnectorMode` /
  `endpointPick` (Block S3 / Wave 3).
- Keyboard zoom shortcuts (`Ctrl/Cmd + +/-/0`) and edge auto-pan during drags.
