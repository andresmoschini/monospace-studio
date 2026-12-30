---
id: 0047
title: Connector hover anchor preview before drag start
status: implemented
---

# 0047 — Connector hover anchor preview before drag start

## Scope

Preview nearby attachable anchors and the candidate `from` snap target while hovering over the
canvas with the **Connector** creation tool (`C`) before the initial `pointerdown`, building on
`specs/0044-direct-pointer-connectors.md` and `specs/0045-direct-pointer-creation.md`:

- **Pure hover preview calculation (`PURE_MODULES`):**
  - Add pure helpers in `src/canvas/connector-snap.ts` (registered in `PURE_MODULES`, with no DOM,
    React, or `monospace-wasm` imports) to compute the connector hover preview for a discrete cell:
    - `ConnectorHoverPreview`: `{ cell: Pos; nearby: NearbyAnchor[]; snap: SnapTarget | null }`.
    - `connectorHoverForCell(geometry, cell)`: queries `nearbyAnchors(geometry, cell)` (`<= 3`
      maximum-axis cells from any `box` or `line`, connectors excluded) and
      `snapTargetForCell(geometry, cell)` using the exact S2/S3 deterministic precedence
      (`anchor.cell` > `anchor.cell + anchor.leaving` > higher Z-order >
      `top > right > bottom > left`). Returns `null` when `geometry === null` or when both `nearby`
      is empty and `snap` is `null`.
    - `sameConnectorHover(a, b)`: compares the rendered anchor set (`nearby` target IDs, anchor
      names, and cells) and `snap` (`targetId`, `anchor`, `exact`) so callers can skip state updates
      whenever the hover overlay output has not changed.
- **Pointer coordinator integration and render discipline (`src/canvas/use-canvas-pointer.ts`,
  `src/canvas/CanvasViewport.tsx`, `src/workspace/WorkspaceShell.tsx`, `src/App.tsx`):**
  - Keep hover state separate from active drag gestures so `pointerState.kind` remains `"idle"`
    while hovering and `hasActivePointerDrag(pointerState)` stays `false`.
  - While `activeTool === "connector"`, `pointerState.kind === "idle"`, `!mutationsLocked`,
    `!camera.isPanning`, and `!camera.isSpacePressed`, moving the pointer over `.diagram-stage`
    projects the clamped stage point with `screenToCell(...)` and computes `connectorHoverForCell`.
  - Skip recomputation when the pointer moves within the same discrete cell against the same
    `PictureGeometry` reference, and skip React state updates when `sameConnectorHover(prev, next)`
    is true.
  - Ensure `effectiveGeometry` is exposed by `useCanvasPointer` while `activeTool === "connector"`
    and `!mutationsLocked` even when `selectedShapeId === null`, reading `session.geometry()`
    without invalidating the `WasmDiagramSession` `PictureGeometry` cache (`specs/0041`).
  - Clear hover state immediately on:
    1. `pointerleave` on `.diagram-stage` (wired through `CanvasPointerHandlers`,
       `WorkspaceViewport`, and `CanvasViewport`).
    2. Starting a pan gesture (`Space` pressed, middle-button `pointerdown`, or `isPanning`).
    3. Changing `activeTool` away from `"connector"`.
    4. `window.blur`.
    5. Activating `mutationsLocked` (`specs/0029`).
    6. Starting a pointer drag (`pointerdown` entering `pendingCreate` / `draggingCreate`) or a
       camera/metrics change (`panX`, `panY`, `zoomIndex`, `charWidth`, `lineHeight`).
  - Keep hook count in `src/canvas/use-canvas-pointer.ts` within the architecture budget
    (`hooks <= 12`) and add no new entries to `tools/architecture-baseline.json` or
    `tools/crap-baseline.json`.
- **Screen-space overlay rendering (`src/canvas/CanvasOverlay.tsx`):**
  - Accept the optional `connectorHover` prop (`ConnectorHoverPreview | null`).
  - When `pointerState.kind === "idle"` and `connectorHover !== null`, render the nearby anchor
    rings (`[data-near-anchor]`, `r = 3`) and the winning candidate `from` snap highlight
    (`[data-snap-anchor]`, `r = 5`) using the same `<circle>` classes and attributes as S2/S3
    (`canvas-overlay-anchor is-near` / `is-snap`).
  - Render no floating drag badge while hovering (`dragBadgeForState` remains `null` in `"idle"`).
  - Once a connector creation drag enters `draggingCreate`, `CanvasOverlay` continues displaying the
    drag's `connectorPlan` nearby and snapped anchors without interference from hover state.

## Acceptance criteria

- A1: Pure hover helpers in `src/canvas/connector-snap.ts` (`PURE_MODULES`) compute nearby anchors
  within `3` maximum-axis cells (excluding connectors) and the winning snap target with S2/S3
  precedence (`anchor.cell` > `anchor.cell + anchor.leaving` > higher Z-order >
  `top > right > bottom > left`), return `null` when nothing is nearby, and detect equivalent hover
  results with `sameConnectorHover`.
- A2: While `activeTool === "connector"` and the pointer is `idle` (even with
  `selectedShapeId === null`), hovering near a `box` or `line` renders `[data-near-anchor]` rings
  (`r = 3`) and `[data-snap-anchor]` (`r = 5`) in `CanvasOverlay` without showing a floating drag
  badge (`[data-testid="drag-badge"]` absent) and without breaking the `PictureGeometry` cache
  (`0041`).
- A3: Moving the pointer within the same cell or across cells whose nearby anchor set and snap
  target do not change produces no redundant hover state updates in `useCanvasPointer`.
- A4: Hover anchor highlights clear immediately on `pointerleave`, on starting pan (`Space` key or
  middle-button pan), on switching tools away from `connector`, on `window.blur`, and when
  `mutationsLocked` becomes `true` (`0029`).
- A5: Pressing and dragging from a hovered snap cell transitions cleanly into `draggingCreate`
  (anchoring `from` to the previewed anchor), commits one undoable connector on release, and leaves
  zero stale hover rings after returning to `select`.
- A6: No new entries are added to `tools/architecture-baseline.json` or `tools/crap-baseline.json`,
  and `src/canvas/use-canvas-pointer.ts` remains within the `hooks <= 12` architecture budget.

## Out of scope

- Floating coordinate or target badge during hover before `pointerdown`.
- Hover anchor previews while `Select`, `Box`, or `Line` tool is active.
- Changing S2/S3 snap radius (`3` cells) or snap tie-break precedence.
