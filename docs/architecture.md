# Architecture

Monospace Studio is a browser app (React 19 + Vite + TypeScript) whose document lives inside a
WebAssembly session from the `monospace-wasm` package (`0.2.0`), plus a Cloudflare Worker that
serves the built assets and a same-origin generation API (`/api/*`). The client and the Worker share
one generation contract from `shared/`. This document describes the internal layout produced by the
refactors in specs `0010` (source layout) and `0011` (generation modules and hook), updated for Wave
2 (specs `0026`–`0033`), v7 (`0034`–`0035` and `#95` follow-ups), Wave 3 (`0036`–`0040`), the Wave B
composition-root refactor, Block S1 (`0041`–`0042`), Block S2 (`0043`–`0044`), Block S3
(`0045`–`0046`), and Block S4 (`0047`–`0048`). Behavior is specified by specs `0006` (generation,
amended by `0032`), `0021` (keyboard shortcuts, amended by `0036`, `0037`, `0040`, `0042`, and
`0045`), `0027` (draft autosave), `0029` (generation mutation guard), `0033` (connector endpoint
editor, amended by `0038` and `0041`, with the `0038` pick-mode controls retired by `0046`), `0036`
(resize), `0039` (endpoint position/offset/standoff/reset), `0040` (Z-order controls), `0041`
(`monospace-wasm@0.2.0` session contract, `PictureGeometry` cache, and atomic undo), `0042` (free
camera, discrete pan/zoom, synchronized rulers, and AI/keyboard navigation — superseding `0009`,
`0030`, and `0031`), `0043` (direct pointer move and resize through the SVG overlay), `0044` (direct
pointer connector terminals, anchor snapping, and free connector body dragging), `0045` (direct
pointer creation tools — Select, Box, Line, Connector — superseding `0025`, `0034`, and `0037`),
`0046` (retire legacy endpoint pick mode and simplify pointer/shortcut guards — superseding `0038`),
`0047` (connector tool hover anchor preview before drag start), and `0048` (auto-orient lines
horizontally or vertically when dragging an endpoint). The quality gate in `CONTRIBUTING.md` is the
only definition of green.

## Runtime composition

`src/main.tsx` renders `App` in `StrictMode`. `App.tsx` is a thin composition root: it injects the
concrete WASM session opener, owns the active creation tool (`activeTool`: `select`, `box`, `line`,
or `connector`), and wires `use-workspace-chrome`, `use-viewport-renderer`, `use-generation-bridge`,
`use-shape-editing`, `use-connector-editing`, `use-canvas-pointer`, `use-document-io`,
`use-new-diagram-dialog`, `use-edit-text-dialog`, and `use-global-shortcuts`, then renders
`WorkspaceShell`. The render pipeline lives in `use-viewport-renderer` (which composes
`useDiagramSession` and `useCanvasCamera`), the mutation/generation funnel and its `browserFetch`
wrapper in `use-generation-bridge`, workspace chrome (`roadmapOpen`, `showGrid`,
`highlightFeedback`) in `use-workspace-chrome`, pointer interaction and creation previews in
`use-canvas-pointer`, and pure view-model helpers in `workspace/workspace-view-model.ts`.
`WorkspaceShell` invokes those view-model helpers and renders the presentational components in
`src/workspace/` (including `Toolbar`, which hosts `ToolPalette` with **Select**, **Box**, **Line**,
**Connector**, and **Rotate line**, plus `CanvasZoomControls`) and `src/canvas/` with props and
callbacks. With no `#d=` link, the initial session opens the autosaved `localStorage` draft (or the
empty description when there is none or it cannot open) and centers the camera on its footprint;
with a `#d=` link, the initial session starts empty while the link decodes asynchronously and is
adopted by replacement, and an invalid link falls back to the draft by replacement.

```mermaid
flowchart LR
  User["User"] --> App["App.tsx<br/>composition root · active tool"]
  App --> Chrome["workspace/use-workspace-chrome<br/>roadmap · grid · feedback"]
  App --> Shell["workspace/WorkspaceShell<br/>presentational composition"]
  App --> ViewportHook["canvas/use-viewport-renderer<br/>render pipeline"]
  App --> GenBridge["generation/use-generation-bridge<br/>mutation lock · submit · adoption"]
  App --> EditingHooks["editing/use-shape-editing<br/>editing/use-connector-editing"]
  App --> DocHooks["workspace/use-document-io<br/>workspace/use-new-diagram-dialog<br/>workspace/use-edit-text-dialog"]
  App --> ShortcutHook["workspace/use-global-shortcuts"]
  App --> PointerHook["canvas/use-canvas-pointer<br/>pointer state machine · preview drags"]
  App -.->|"CreationTool type"| PointerCreation["canvas/pointer-creation<br/>pure creation geometry · badges"]
  PointerHook --> PointerMachine["canvas/pointer-machine<br/>pure pointer interaction state"]
  PointerHook --> PointerOverlay["canvas/pointer-overlay<br/>pure overlay handles · badges"]
  PointerHook --> ConnectorSnap["canvas/connector-snap<br/>anchor proximity · deterministic snap"]
  PointerHook -.->|"CreationTool type"| PointerCreation
  PointerMachine --> PointerCreation
  PointerMachine --> ConnectorSnap
  PointerOverlay --> PointerCreation
  PointerCreation --> ConnectorSnap
  PointerCreation --> CameraPure["canvas/camera<br/>pure camera math"]
  PointerCreation --> CreateShape["editing/create-shape<br/>default shape builders"]
  PointerCreation -.-> Port["session/diagram-session<br/>DiagramSession port"]
  Shell --> CanvasViewport["canvas/CanvasViewport.tsx<br/>stage · rulers · overlay host"]
  CanvasViewport --> CanvasOverlay["canvas/CanvasOverlay.tsx<br/>screen-space SVG overlay"]
  CanvasViewport -.->|"CreationTool type"| PointerCreation
  CanvasOverlay --> PointerOverlay
  Shell --> ViewModel["workspace/workspace-view-model.ts<br/>pure view model"]
  Shell --> Components["workspace/*<br/>TopBar · Toolbar · CanvasZoomControls<br/>PromptBar · ConnectorEndpointEditor<br/>RoadmapDrawer · EditTextDialog · StatusBar · NewDiagramDialog"]
  Components --> ToolPalette["workspace/ToolPalette.tsx<br/>Select · Box · Line · Connector"]
  ToolPalette -.->|"CreationTool type"| PointerCreation
  Shell -.->|"CreationTool type"| PointerCreation
  ViewportHook --> SessionHook["session/use-diagram-session<br/>session lifecycle"]
  ViewportHook --> CameraHook["canvas/use-canvas-camera<br/>free camera · pan · zoom"]
  CameraHook --> CameraPure
  ViewportHook --> ViewportOutcome["canvas/viewport-outcome<br/>pure render state"]
  SessionHook --> Port
  SessionHook --> WasmAdapter["session/wasm-session<br/>WasmDiagramSession"]
  WasmAdapter --> PictureGeo["session/picture-geometry<br/>pure bounds cache"]
  WasmAdapter -.-> Port
  WasmAdapter --> WasmPkg["monospace-wasm 0.2.0<br/>package"]
  GenBridge --> Fetch["browserFetch<br/>fetch wrapper"]
  GenBridge --> GenHook["generation/use-generation<br/>generation UI state"]
  GenHook --> Client["generation/client"]
  Client --> Validate["generation/validate"]
  Validate -.-> Port
  Client -->|"POST /api/generate"| Worker["worker/index<br/>routing"]
  Worker --> Handler["worker/handler<br/>validate · profile · rate limit"]
  Handler --> AiClient["worker/ai-client<br/>one upstream fetch"]
  Handler --> WorkerConfig["worker/config<br/>profile table · AI_DEFAULT_PROFILE"]
  AiClient --> Upstream["AI provider"]
  Worker --> Assets["dist assets<br/>ASSETS binding"]
  Client --> Shared["shared/generate-contract"]
  Handler --> Shared
```

## Module dependencies

Arrows point from a module to what it imports. Dashed arrows are type-only edges. Two boundaries are
enforced by lint and tests: only `session/wasm-session.ts` may import the `MonospaceSession` value
(package types flow through the port re-exports in `session/diagram-session.ts`, including
`DescriptionLineShape`, `Delta`, `PerformResult`, and `ShapeGeometry`), and the pure modules listed
in `PURE_MODULES` (`eslint.config.ts` — `canvas/camera.ts`, `canvas/complete-text.ts`,
`canvas/connector-snap.ts`, `canvas/geometry.ts`, `canvas/pointer-creation.ts`,
`canvas/pointer-machine.ts`, `canvas/pointer-overlay.ts`, `canvas/rulers.ts`, `canvas/selection.ts`,
`canvas/viewport-outcome.ts`, `editing/connector-commands.ts`, `editing/connector-endpoint.ts`,
`editing/create-shape.ts`, `editing/resize-shape.ts`, `editing/z-order.ts`,
`generation/candidate.ts`, `generation/diagnostics.ts`, `session/picture-geometry.ts`,
`share/url-codec.ts`, `workspace/connector-endpoint-options.ts`,
`workspace/workspace-view-model.ts`) use no DOM, network, React or session runtime — `candidate.ts`
imports nothing and `diagnostics.ts` imports only `candidate.ts`. No module under `src/generation/`
imports the WASM adapter or the package; concrete defaults exist only in `App.tsx`.

```mermaid
flowchart TD
  Main["src/main.tsx"] --> App["src/App.tsx"]
  Main --> IndexCss["src/index.css<br/>@import cascade"]

  subgraph ClientUI["Client UI and composition"]
    App --> ChromeHook["src/workspace/use-workspace-chrome.ts<br/>roadmap · grid · feedback"]
    App --> Shell["src/workspace/WorkspaceShell.tsx"]
    App --> DocIo["src/workspace/use-document-io.ts"]
    App --> NewDialog["src/workspace/use-new-diagram-dialog.ts"]
    App --> EditTextHook["src/workspace/use-edit-text-dialog.ts"]
    App --> ShortcutHook["src/workspace/use-global-shortcuts.ts"]
    App --> PointerHook["src/canvas/use-canvas-pointer.ts<br/>pointer state machine · preview drags"]
    App --> ViewportHook["src/canvas/use-viewport-renderer.ts"]
    App --> GenBridge["src/generation/use-generation-bridge.ts"]
    App --> ShapeHook["src/editing/use-shape-editing.ts"]
    App --> ConnectorHook["src/editing/use-connector-editing.ts"]
    App -.-> PointerCreation

    Shell --> Components["src/workspace/*<br/>TopBar · Toolbar · CanvasZoomControls<br/>PromptBar · ConnectorEndpointEditor<br/>RoadmapDrawer · EditTextDialog · StatusBar · NewDiagramDialog"]
    Shell --> CanvasViewport["src/canvas/CanvasViewport.tsx"]
    CanvasViewport --> CanvasOverlay["src/canvas/CanvasOverlay.tsx<br/>screen-space SVG overlay"]
    Shell --> ViewModel["src/workspace/workspace-view-model.ts"]
    Shell --> Camera
    Shell -.-> CameraHook
    Shell -.-> PointerCreation
    Components --> Config["src/config.ts"]
    Components --> ConnectorOptions["src/workspace/connector-endpoint-options.ts"]
    Components --> ConnectorEndpoint["src/editing/connector-endpoint.ts"]
    Components --> Shortcuts["src/shortcuts.ts"]
    Components --> ToolPalette["src/workspace/ToolPalette.tsx<br/>Select · Box · Line · Connector"]
    Components --> ResizeShape["src/editing/resize-shape.ts"]
    Components -.-> ZOrder["src/editing/z-order.ts"]
    Components -.-> PointerCreation
    Components -.-> Port
    Components --> Shared["shared/generate-contract.ts"]
    ToolPalette -.-> PointerCreation

    ConnectorOptions --> ConnectorEndpoint
    ViewModel --> CreateShape["src/editing/create-shape.ts"]
    ViewModel --> Camera
    ViewModel --> Rulers
    ViewModel -.-> ViewportOutcome
    ViewModel -.-> Port
    ViewModel -.-> Shared

    ChromeHook --> TimedFeedback["src/ui/use-timed-feedback.ts"]
    ChromeHook --> Media["src/ui/media.ts"]

    ShortcutHook --> ShortcutDispatch["src/workspace/shortcut-dispatch.ts"]
    ShortcutHook --> ViewModel
    ShortcutDispatch --> ResizeShape
    ShortcutDispatch --> ZOrder
    ShortcutDispatch --> Shortcuts
    ShortcutDispatch --> Media
    ShortcutDispatch -.->|"MoveBy type"| Components
    ShortcutDispatch -.-> PointerCreation
    ShortcutDispatch -.-> Port

    DocIo --> Storage
    DocIo --> UrlCodec["src/share/url-codec.ts"]
    DocIo --> CompleteText
    DocIo --> Clipboard["src/ui/clipboard.ts"]
    DocIo --> Download["src/ui/download.ts"]
    DocIo --> TimedFeedback
    DocIo --> Port
    EditTextHook -.-> Port

    ViewportHook --> SessionHook
    ViewportHook --> CameraHook["src/canvas/use-canvas-camera.ts"]
    ViewportHook --> Camera
    ViewportHook --> Measure["src/canvas/measure.ts"]
    ViewportHook --> Rulers
    ViewportHook --> Selection
    ViewportHook --> ViewportOutcome
    ViewportHook --> Port
    ViewportHook -.-> Shared
    CameraHook --> Camera
    CameraHook --> Measure
    CameraHook --> Shortcuts
    CameraHook -.-> Geometry
    CameraHook -.-> Port
    CameraHook -.-> Shared

    CreateShape -.-> Port
    ResizeShape -.-> Port
    ZOrder -.-> Port
    ConnectorCommands["src/editing/connector-commands.ts<br/>single + relaxed hang dispatcher"] --> ConnectorEndpoint
    ConnectorCommands -.-> Port
    ConnectorEndpoint -.-> Port
    ConnectorHook --> ConnectorCommands
    ConnectorHook --> ConnectorEndpoint
    ConnectorHook -.-> Port
    ShapeHook --> CreateShape
    ShapeHook --> ResizeShape
    ShapeHook --> ZOrder
    ShapeHook --> Selection
    ShapeHook --> Storage
    ShapeHook --> DiagramHash["src/share/diagram-hash.ts"]
    ShapeHook -.->|"MoveBy type"| Components
    ShapeHook -.-> Port
  end

  subgraph CanvasPure["Canvas (pure core + DOM edge)"]
    Camera["canvas/camera.ts<br/>pan/zoom · windowRectForCamera · AI framing"]
    ConnectorSnap["canvas/connector-snap.ts<br/>anchor proximity · deterministic snap"]
    Geometry["canvas/geometry.ts<br/>footprintRect"]
    PointerCreation["src/canvas/pointer-creation.ts<br/>creation geometry · badges"]
    PointerMachine["canvas/pointer-machine.ts<br/>pointer interaction state machine"]
    PointerOverlay["canvas/pointer-overlay.ts<br/>overlay handles · resize · badges"]
    Rulers["canvas/rulers.ts"]
    PointerCreation --> CreateShape
    PointerCreation --> Camera
    PointerCreation --> ConnectorSnap
    PointerCreation -.-> Port
    Camera --> Config
    Camera -.-> Geometry
    Camera -.-> Port
    Camera -.-> Shared
    Geometry -.-> Port
    Measure -.-> Geometry
    CompleteText["canvas/complete-text.ts"] --> Geometry
    CompleteText -.-> Port
    Selection["canvas/selection.ts"] -.-> Port
    ViewportOutcome["src/canvas/viewport-outcome.ts<br/>pure render state"] -.-> Geometry
    ViewportOutcome -.-> Port
    CanvasViewport --> Selection
    CanvasViewport -.-> Camera
    CanvasViewport -.-> Geometry
    CanvasViewport -.-> Rulers
    CanvasViewport -.-> PointerMachine
    CanvasViewport -.-> PointerCreation
    CanvasViewport -.-> ConnectorSnap
    CanvasViewport -.-> Port
    CanvasOverlay --> Camera
    CanvasOverlay --> PointerMachine
    CanvasOverlay --> PointerOverlay
    CanvasOverlay -.-> ConnectorSnap
    CanvasOverlay -.-> Geometry
    CanvasOverlay -.-> Port
    PointerHook --> PointerMachine
    PointerHook --> PointerOverlay
    PointerHook --> ConnectorSnap
    PointerHook --> Selection
    PointerHook --> Camera
    PointerHook -.-> PointerCreation
    PointerHook -.-> ViewportOutcome
    PointerHook -.-> CameraHook
    PointerHook -.-> Port
    PointerMachine --> Camera
    PointerMachine --> PointerOverlay
    PointerMachine --> ConnectorSnap
    PointerMachine --> PointerCreation
    PointerMachine -.-> Port
    PointerOverlay --> Camera
    PointerOverlay --> PointerCreation
    PointerOverlay -.-> Port
    ConnectorSnap -.-> Port
  end

  subgraph Generation["Generation (src/generation/)"]
    Candidate["candidate.ts<br/>pure cleanup"]
    Diagnostics["diagnostics.ts<br/>pure checks"]
    Validate["validate.ts<br/>proof render over port"]
    Client["client.ts<br/>fetch + one repair round"]
    Apply["apply.ts<br/>atomic batch candidate import"]
    GenHook["use-generation.ts<br/>reducer hook"]
    Diagnostics --> Candidate
    Validate --> Candidate
    Validate --> Diagnostics
    Validate --> Geometry
    Validate --> Port
    Client --> Candidate
    Client --> Validate
    Client -.-> Port
    Client --> Shared
    GenHook --> Client
    GenHook --> Port
    GenHook --> Shared
    GenBridge --> GenHook
    GenBridge --> Apply
    GenBridge --> Storage
    GenBridge --> DiagramHash
    GenBridge -.-> Shared
    GenBridge -.-> ViewportOutcome
    GenBridge -.-> Port
    Apply --> Port
  end

  subgraph Session["Session port + adapter"]
    Port["session/diagram-session.ts<br/>DiagramSession · PerformResult · SessionPreviewResult"]
    PictureGeo["session/picture-geometry.ts<br/>PictureGeometry pure cache"]
    Adapter["session/wasm-session.ts<br/>WasmDiagramSession (single value import)"]
    SessionHook["session/use-diagram-session.ts<br/>latest-ref lifecycle"]
    Storage["session/diagram-storage.ts<br/>localStorage draft"]
    Port -.-> WasmPkg["monospace-wasm 0.2.0"]
    Port -.-> PictureGeo
    PictureGeo -.-> Port
    Adapter --> WasmPkg
    Adapter --> PictureGeo
    Adapter -.-> Port
    SessionHook --> Port
    Storage -.-> Port
    App --> Adapter
    App -.-> Port
  end

  subgraph Worker["Worker (worker/)"]
    WorkerIndex["worker/index.ts<br/>routing"]
    Handler["worker/handler.ts"]
    AiClient["worker/ai-client.ts"]
    WorkerPrompt["worker/prompt.ts<br/>system prompt · messages"]
    WorkerConfig["worker/config.ts<br/>Env · profile table · AI_DEFAULT_PROFILE"]
    Schema["worker/description-schema.ts"]
    WorkerIndex --> Handler
    WorkerIndex -.-> WorkerConfig
    Handler --> AiClient
    Handler --> WorkerConfig
    Handler --> Shared
    AiClient --> WorkerPrompt
    AiClient --> WorkerConfig
    AiClient --> Schema
    AiClient -.-> Shared
    WorkerPrompt -.-> Shared
    WorkerConfig --> Shared
  end

  Client -->|"POST /api/generate"| WorkerIndex
```

## State ownership

| State                                                   | Owner                                                                 | Notes                                                                                                                                                                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document, history, footprint, cached geometry           | `DiagramSession` / `WasmDiagramSession` (WASM)                        | Single source of truth; `PictureGeometry` cache invalidates only on `applied` mutations.                                                                                                                          |
| Visible window and picture                              | `useViewportRenderer` outcome state                                   | Derived by the render pipeline through the session hook's render callback.                                                                                                                                        |
| Free camera (pan, 8-step discrete zoom, stage size)     | `useCanvasCamera` (composed by `useViewportRenderer`)                 | Owns `ZOOM_LEVELS` index (`DEFAULT_ZOOM_INDEX = 2`), pan, `ResizeObserver`, and wheel/drag math.                                                                                                                  |
| Session lifecycle                                       | `useDiagramSession` (composed by `useViewportRenderer`)               | Latest-ref callbacks; render-before-assign, atomic replace, exactly one free.                                                                                                                                     |
| Startup source (empty, draft, `#d=` link)               | `useDocumentIo` (`resolveStartupDraft`) + `useViewportRenderer`       | `#d=` link first; otherwise restore autosaved draft centered on footprint (0026/0027/0042).                                                                                                                       |
| Autosaved draft                                         | `session/diagram-storage` (`localStorage`)                            | Written after recorded session changes; invalid drafts are removed silently.                                                                                                                                      |
| Generation mutation lock                                | `useGenerationBridge` ref + state                                     | Spec 0029 gate blocks same-tick events synchronously and drives native `disabled` props.                                                                                                                          |
| Generation profile                                      | `useGenerationBridge` (`generationProfile`)                           | Prompt-bar selection captured at submit and reused for its repair round; not persisted.                                                                                                                           |
| Generation UI (spinner, error, telemetry badge)         | `useGeneration` reducer (invoked by `useGenerationBridge`)            | Prompt text is ordinary form state beside the reducer.                                                                                                                                                            |
| Prompt text                                             | `useGeneration` (`useState`)                                          | Beside the reducer, not part of it.                                                                                                                                                                               |
| Connector editor drafts                                 | `ConnectorEndpointEditor` local state                                 | Glyph draft resets per connector/terminal scope; no persistence across selections.                                                                                                                                |
| Pointer interaction (move, resize, terminals, creation) | `useCanvasPointer` (`pointerState`, `connectorHover`)                 | Pure transitions in `pointer-machine.ts` and creation geometry in `pointer-creation.ts`; previews use the session, commits run once on release (0043–0048).                                                       |
| Generation mode and starter reset                       | `useGenerationBridge` (`generationMode` + `starterReplacePendingRef`) | Starter chips switch a non-empty canvas to `Replace` once and reset back to `Modify` on success.                                                                                                                  |
| Active creation tool                                    | `App` (`activeTool`)                                                  | `select`, `box`, `line`, or `connector`; every creation returns to `select`; Box/Line/Connector stay disabled while `mutationsLocked`; cleared on Escape, blur, right-click, generation lock, and New/Open/Clear. |
| Roadmap drawer, grid overlay, ghost-tool highlight      | `useWorkspaceChrome`                                                  | View state only (`roadmapOpen`, `showGrid`, `highlightFeedback`).                                                                                                                                                 |
| Share/copy feedback ("copied" for 2 s)                  | `useDocumentIo` via `ui/use-timed-feedback`                           | One timer-plus-reset pattern for all timed feedback.                                                                                                                                                              |
| Styles                                                  | `src/styles/*.css` via `src/index.css`                                | Import order is the cascade order; future feature styles import before `responsive.css`.                                                                                                                          |

## Session contract (`monospace-wasm` 0.2.0)

Spec `0041` adopts the `monospace-wasm@0.2.0` session contract through `src/session/`:

- `src/session/diagram-session.ts` defines `DiagramSession` with `PerformResult` (`applied` / `noop`
  / `invalid`), `SessionPreviewResult` / `preview()`, `geometry()`, and re-exports package types
  including `ShapeGeometry`, `Bounds`, `ResolvedAnchor`, and `ResolvedEndpoint`. Commands include
  atomic `batch`, `setEndpointPoint`, and relaxed `hang` (retargeting an attached endpoint in one
  Undo/Redo step).
- `src/session/picture-geometry.ts` is a pure module (listed in `PURE_MODULES`) providing
  `PictureGeometry` (`size`, `get`, `has`, `all`, `boundsOf` in back-to-front drawing order). It
  does not import `monospace-wasm`.
- `src/session/wasm-session.ts` wraps `MonospaceSession` in `WasmDiagramSession`, caching
  `PictureGeometry` across reads and invalidating it only when `perform()` returns `applied` or when
  `undo()`/`redo()` returns non-null. `preview()` never invalidates the cache.

## Free camera and viewport (`0042`)

Spec `0042` replaces the native scroll viewport with a free camera over a fixed `.diagram-stage`
(`translate3d`), superseding specs `0009`, `0030`, and `0031`:

- `src/canvas/camera.ts` is a pure module (listed in `PURE_MODULES`) implementing `Camera`,
  `StageSize`, `clampCameraPan`, `cellToScreen`, `screenToCell`, `windowRectForCamera` (signed
  16-bit clamping with `+1` sub-cell margin and `-0` normalization), `zoomCameraAtPoint`,
  `centerCameraOnFootprint`, `ensureBoundsVisible`, and `cameraForAiCandidate` (`replace`, `modify`,
  `add`).
- `src/canvas/use-canvas-camera.ts` owns the camera state, `ZOOM_LEVELS` index (8 discrete steps:
  `[75, 85, 100, 115, 125, 150, 175, 200]`, `DEFAULT_ZOOM_INDEX = 2`), `ResizeObserver`, native
  non-passive `wheel` zoom/pan, pointer drag panning (`Space + drag` or middle button with capture
  guards), and `pendingZoomAnchor` layout adjustment. `use-viewport-renderer.ts` composes it beside
  `useDiagramSession`.
- `src/workspace/CanvasZoomControls.tsx` renders the discrete zoom controls (`−`, `{zoomPercent}%`
  reset to `100%`, `+`) and **Center view** inside `Toolbar`.

## Direct pointer manipulation (`0043`–`0048`)

Specs `0043` and `0044` add direct mouse manipulation of shapes, lines, connector terminals, and
free connectors through a screen-space SVG overlay, spec `0045` adds direct creation tools (Select,
Box, Line, Connector) backed by live previews, spec `0047` previews connector anchors on hover
before the first click, and spec `0048` auto-orients line endpoints around their opposite pivot:

- `src/canvas/pointer-overlay.ts` is a pure module (listed in `PURE_MODULES`) for pointer-to-stage
  clamping, resize-handle hit testing, overlay frames, connector terminal handles (`filled` for
  attached endpoints, `hollow` for free points), anchor rings, nearby-anchor highlights, and badge
  text (`(x, y)`, `W × H`, `len N`, `from → #id anchor`, `from (x, y)`, `(+dx, +dy)`). For line
  endpoint drags it derives the fixed opposite pivot with `linePivotCell` and plans the minimal
  atomic command with `planLineEndpointDrag`: same-axis `resize`, `move`, or `batch([move, resize])`
  when the orientation holds, `rotateLine` or `batch([rotateLine, ...resize, ...move])` when the
  dominant axis changes, and extreme deltas split into `i16`-safe steps inside one `batch`. Box
  resize clamping (`0043-A5`) is unchanged; line geometry delegates to `buildDraggedLineSpan` in
  `pointer-creation.ts` (same layer, no cycle).
- `src/canvas/connector-snap.ts` is a pure module (listed in `PURE_MODULES`) for nearby box/line
  anchor detection within 3 cells, deterministic snap priority (exact `anchor.cell` before adjacent
  `anchor.cell + leaving`, higher Z-order, then `top > right > bottom > left`), original-reference
  detection, and `hang` / `setEndpointPoint` command planning. For connector hover it exposes
  `connectorHoverForCell` (reusing the same nearby and snap rules, returning `null` when nothing is
  nearby) and `sameConnectorHover` (compares rendered nearby anchors and snap target to skip
  unchanged updates).
- `src/canvas/pointer-creation.ts` is a pure module (listed in `PURE_MODULES`) for creation geometry
  and badges: `CreationTool` (`select`, `box`, `line`, `connector`), `buildDraggedBox` (all four
  quadrants from the start cell, minimum `2×2`, signed `i16` / unsigned `u16` clamping),
  `buildDefaultBox` (`11×3` light `"Box"`), `buildDraggedLineSpan` (dominant axis, minimum length
  `1`, top-left of the span, and preserved `zeroDeltaOrientation` at the pivot) shared by
  `buildDraggedLine` and line endpoint editing, `buildDefaultLine` (vertical light line of length
  `5`), `buildConnectorCreationPlan` (reuses `connector-snap.ts` for both endpoints, infers
  free-point `leaving` from the drag vector, defaults `from` arm and `to` solid, flags a same-anchor
  reference as invalid), and the `W × H`, `len N`, and `from ... → to ...` badge formatters.
- `src/canvas/pointer-machine.ts` is a pure module (listed in `PURE_MODULES`) implementing the
  pointer interaction state machine: `idle`, `pendingMove`, `draggingMove`, `draggingResize`,
  `draggingTerminal`, `pendingCreate`, and `draggingCreate`; `DRAG_THRESHOLD_PX = 4` gating, preview
  application, commit/cancel transitions, creation commands (`{ kind: "add", shape }`) and connector
  creation plans for anchor illumination, and connection of terminal drags to `connector-snap.ts`.
  Line endpoint drags use `planLineEndpointDrag` from the pivot to the current cell while boxes keep
  `buildResizeCommand`, and the line resize badge reads the planner's target length so `len N` stays
  correct after a rotation. Releasing a creation commits the last valid command, or a single-click
  default for Box/Line or a no-op for Connector; an invalid preview commits nothing.
- `src/canvas/use-canvas-pointer.ts` wires DOM pointer events, pointer capture, preview requests
  (`session.preview(command, window)`), selection, undo-step settling
  (`settleRecordedStep(..., "keep")` for direct manipulations and `"follow"` for creations), and
  cancellation. Four callback refs are consolidated into one `callbacksRef` to keep the file within
  the `hooks <= 12` budget. Connector hover state lives outside `PointerState` (the state stays
  `idle`): while `activeTool === "connector"`, idle, unlocked, and not panning or holding `Space`,
  pointer moves project the clamped cell, skip recomputation for the same cell and geometry
  reference, skip state updates when `sameConnectorHover` holds, and expose `connectorHover` plus
  `handlers.onPointerLeave`. Hover clears on `pointerleave`, pan start, tool switch, `window.blur`,
  `mutationsLocked`, `pointerdown`, and camera/metrics changes. `effectiveGeometry` also reads the
  cached `session.geometry()` while the Connector tool is active and unlocked for an idle pointer
  without selection (`0041` cache preserved). While a creation tool is active the hook ignores
  move/resize/terminal drags on existing shapes, renders the crosshair cursor (`data-active-tool`),
  suppresses double-click text editing, and keeps pan priority (`Space + drag`, middle button,
  wheel). A valid creation release commits once through `runUserMutation`, selects the new shape,
  calls `ensureBoundsVisible` for a single-click Box/Line default, and returns `activeTool` to
  `select`; a Connector single click is a no-op. Escape (`cancelPointerDrag`), window blur,
  right-click/`contextmenu`, generation submit or flight lock, New/Open/Clear, and session
  replacement cancel any active drag and return the tool to `select` through
  `cancelPointerInteraction`. `App.tsx` owns `activeTool` and passes it to the pointer hook,
  shortcut dispatcher, and `WorkspaceShell`; `CanvasViewport.tsx` and `CanvasOverlay.tsx` render the
  live preview picture, creation badges, and nearby/snapped anchors beside the `<pre>` canvas,
  including the idle connector hover rings and snap highlight without a floating badge.

## Startup, autosave and session lifecycle

With no `#d=` link, `App` resolves the startup source with `resolveStartupDraft` from
`use-document-io.ts` and passes the autosaved draft from `diagram-storage.ts` (spec 0027) through
`useViewportRenderer` as the `initial` session to `useDiagramSession`, so it opens before the first
paint; if the draft cannot be opened or rendered it is removed silently (`removeDiagramDraft` is
passed as `onInitialRejected`) and the empty description from spec 0026 opens as the silent
fallback. With a `#d=` link, the initial session is `EMPTY_DESCRIPTION` and the link decodes
asynchronously (spec 0024): a valid link is adopted by replacement without persisting, while an
invalid link reports an alert and then falls back to the valid saved draft by replacement (or stays
empty). There is no built-in startup drawing: `src/drawing.ts` remains only a test sample. Every
accepted recorded edit, generation adoption or New diagram updates the draft through
`writeDiagramDraft` (including New, which saves the new empty description so a reload does not
resurrect an older draft), so a reload restores the latest picture.

During generation, `useGenerationBridge` owns the spec 0029 mutation lock: it passes an
`onFlightChange` callback to `useGeneration`, `mutationsLockedRef` rejects same-tick events before
React renders, and the `mutationsLocked` state sets native `disabled` on every mutating control,
including the connector editor. All editing commands pass through `runUserMutation`, which checks
that ref first.

`useDiagramSession` is the single owner of the session lifecycle. It opens in a layout effect before
the first paint, renders before assigning (a refused initial render frees the new session and
assigns none; a throwing open reports through `onOpenError`), replaces atomically (render the new
session, only then swap and free the previous one), and frees the active session exactly once on
unmount. Callbacks are read through a latest-ref, so changing their identity after mount neither
reopens the session nor is ignored by later operations. Under `StrictMode` remounting exactly one
session stays live.

```mermaid
flowchart TD
  Mount["useLayoutEffect<br/>open(initial)"] --> Rendered{"renderSession<br/>succeeds?"}
  Rendered -->|"yes"| Assign["assign sessionRef"]
  Rendered -->|"no"| FreeNew["free new session<br/>assign none"]
  Mount -->|"open throws"| Report["onOpenError(message)"]
  Replace["replaceSession(next)"] --> RenderNext{"render next<br/>succeeds?"}
  RenderNext -->|"yes"| Swap["swap ref<br/>free previous once"]
  RenderNext -->|"no"| Keep["free next<br/>keep previous session and picture"]
  Unmount["unmount cleanup"] --> FreeActive["free active session once<br/>clear ref · onCleanup"]
  Assign --> Unmount
  Swap --> Unmount
```

## Generation flow

`useGeneration` owns the prompt, reducer, and request lifecycle, while `useGenerationBridge` owns
the submit flow and adoption funnel: it supplies `browserFetch`, cancels any active pointer drag and
creation tool (`cancelPointerInteraction`) on submit, flight lock, adoption, and session
replacement, prepares the payload, applies validated candidates, and wires the session hook's render
and replace callbacks. The prompt bar's **Profile** select stores one of the fixed keys
(`luna-medium` default, `luna-low`, `mini-low`) in `useGenerationBridge`; the key is captured at
submit, sent on the initial and repair bodies, and never accompanied by a model id or effort. The
Worker owns the profile table in `worker/config.ts`, validates the key before rate limiting or any
upstream call, and resolves the model id and reasoning effort server-side (`reasoning_effort` only
for the OpenAI host; non-OpenAI hosts omit it). The success response telemetry carries the resolved
`profile` and `effort` beside upstream `model`, `latencyMs` and `tokensPerSec`; the client rejects
malformed telemetry through the existing invalid-response path. The adoption funnel inside the hook
is internal — when the replacement callback returns `false` it has already freed the candidate, so
the hook records no telemetry, keeps the previous badge and sets no generation error (the render
failure already surfaced through the render outcome). Unmounting during a flight frees a late
successful candidate exactly once and dispatches nothing afterwards, using only the injected
`isMounted` guard from the session hook. After a successful adoption, `useGenerationBridge` applies
camera framing via `cameraForAiCandidate` (`src/canvas/camera.ts`, spec `0042`), resets
`generationMode` back to `"modify"` when `starterReplacePendingRef` marks a one-shot starter chip
`Replace` (preserving manual `Replace` selections), and persists the draft; recorded edits clear the
telemetry badge and `#d=` hash. `replaceWithCandidate` in `src/generation/apply.ts` performs an
atomic single-step `batch([clear, import])` (spec `0041`).

```mermaid
sequenceDiagram
  actor User
  participant Bar as PromptBar
  participant Bridge as useGenerationBridge
  participant Hook as useGeneration
  participant Client as generation/client
  participant Worker as Worker /api/generate
  participant Validate as generation/validate
  participant Session as DiagramSession (port)

  User ->> Bar: choose Profile, edit prompt, submit
  Bar ->> Bridge: handlePromptSubmit(event)
  Bridge->>Bridge: cancel pointer drag/tool · resolve mode, profile, payload
  Bridge->>Hook: submit(event, {mode, profile, occupied, currentDiagram})
  alt empty or whitespace prompt
    Hook-->>Bar: failed(length error from shared contract)
  else in flight guard passes
    Hook->>Bridge: onFlightChange(true) locks mutations (spec 0029)
    Hook->>Hook: dispatch started (keep badge, clear error)
    Hook->>Client: generateFromPrompt(prompt, {profile, ...})
    Client->>Worker: POST { prompt, profile }
    Worker-->>Client: candidate + telemetry {..., profile, effort}
    Client->>Validate: validateCandidate(candidate, openSession)
    Validate->>Session: open + proof render (bounded window)
    alt validation refused
      Client->>Worker: POST { prompt, profile, repair }
      Worker-->>Client: repaired candidate + telemetry
      Client->>Validate: validate again
      Validate->>Session: open + proof render
    end
    alt success and still mounted
      Client-->>Hook: success(session, telemetry)
      Hook->>Bridge: applyCandidate(session, {mode})
      Bridge->>Bridge: camera framing (0042) · reset starter mode · persist draft
      alt adopted
        Hook->>Hook: dispatch cleared, then succeeded(telemetry)
      else refused
        Hook->>Hook: candidate already freed, badge kept, no generation error
      end
    else error outcome
      Client-->>Hook: error(string)
      Hook->>Hook: dispatch failed (badge kept)
    end
    alt unmounted while in flight
      Hook->>Session: freeDiagramSession(candidate) once, no dispatch
    end
    Hook->>Bridge: onFlightChange(false) unlocks mutations
  end
```

## Worker request flow

`worker/index.ts` routes `/api/health` (GET only), delegates `/api/generate` to the handler, answers
404 JSON for other `/api/*` paths and falls back to assets. The handler validates in a fixed order:
method, JSON body, prompt, repair object, then the profile key (an unknown or non-string `profile`
returns HTTP 400 `Unknown generation profile` before rate limiting or any upstream call). Next come
the 10-per-minute rate limit keyed by connecting IP and the server configuration check (`AI_API_KEY`
and a valid `AI_DEFAULT_PROFILE`, defaulting to `luna-medium` when unset/blank; an invalid default
returns HTTP 502 `AI provider is not configured` before upstream). `worker/config.ts` holds the
single profile table mapping each opaque key to `{ modelId, effort }`; there is no model-name regex
and `AI_MODEL_ID` is retired. The AI client receives the resolved model id and effort explicitly,
makes exactly one upstream call per request with the 30-second abort timeout, sends the table's
effort as `reasoning_effort` only for the OpenAI host, reports `model`, `latencyMs`, `tokensPerSec`,
`profile` and `effort` telemetry, and maps timeout to 504 and other failures to 502.

```mermaid
flowchart TD
  Request["Request"] --> Routing{"worker/index routing"}
  Routing -->|"GET /api/health"| Health["200 { ok: true }"]
  Routing -->|"non-GET health"| MethodNA["405 + Allow"]
  Routing -->|"/api/generate"| Handler["handler: validate<br/>method → JSON → prompt → repair → profile"]
  Routing -->|"other /api/*"| NotFound["404 JSON"]
  Routing -->|"else"| Assets["env.ASSETS.fetch"]
  Handler -->|"bad profile"| BadProfile["400 Unknown generation profile"]
  Handler --> Rate{"rate limit<br/>10/min per IP"}
  Rate -->|"exceeded"| Limited["429"]
  Rate --> Configured{"AI key + valid default profile?"}
  Configured -->|"no"| BadConfig["502 AI provider is not configured"]
  Configured -->|"yes"| Client["worker/config profile table → model + effort<br/>ai-client: one fetch · 30 s timeout · telemetry"]
  Client -->|"ok"| Success["200 candidate + telemetry<br/>model · latencyMs · tokensPerSec · profile · effort"]
  Client -->|"timeout"| Timeout["504"]
  Client -->|"other failures"| UpstreamError["502"]
```

## Connector endpoint editor

When the selected shape is a connector, `Toolbar` renders `ConnectorEndpointEditor` directly after
the `.selected-shape` summary and before Stroke. The editor is absent for no selection, boxes and
lines. The endpoint domain lives in `editing/connector-endpoint.ts`: endpoint kind (`endpointKind`),
attached offset/standoff/reset helpers (`endpointOffset`, `endpointOut`, `canResetEndpoint`),
single-grapheme validation (`isSingleGrapheme` using `Intl.Segmenter` with an `Array.from`
fallback), `SYMBOL_STYLES`, and the exact command builders (`buildDetachEndpointCommand`,
`buildHangCommand`, `buildSetEndpointLeavingCommand`, `buildSetEndpointTerminalCommand`,
`buildInvertTerminalsCommand`, `buildMoveEndpointCommand`, `buildResetEndpointCommand`).
`workspace/connector-endpoint-options.ts` imports that module and holds only what the editor draws:
anchor and exit options, the endpoint summary line, and the tip options, including the selected
disabled fallback for an unknown symbol style. The direction is `workspace -> editing`, never the
reverse. Local state in the editor holds only the custom-glyph draft, scoped by connector id and
current terminal keys so selection and Undo/Redo resynchronize it without an effect.

For free endpoints (`point`), the editor exposes the endpoint summary, an exit select, 4-way
position buttons (`←`/`↑`/`→`/`↓`, `moveEndpoint`), the terminal tip select/custom-glyph input, and
**Swap ends**. For attached endpoints (`reference`), it exposes the endpoint summary, an anchor
select (retargeting the same target's anchor through `runConnectorAnchorChange`), the displayed
offset, 4-way offset controls, `Out −`/`Out +` standoff controls, **Reset** (`resetEndpoint` when
offset or `out` is non-zero), **Make free point** (`detachEndpoint`), the terminal tip
select/custom-glyph input, and **Swap ends** (`invertTerminals`). Attaching a free endpoint or
retargeting an attached endpoint is exclusively mouse-driven through direct connector-terminal
dragging (`0044`) or the **Connector** creation tool (`0045`): `ConnectorEndpointEditor` has no
**Attach** or **Change target** buttons, no target dropdown, and no canvas pick-mode banner or
`endpointPick` state (`0046` retires the `0038` pick controls and the deleted
`editing/pick-mode.ts`, `derivePickModeBanner`, and `.connector-status` banner).

Every connector mutation goes through `editing/connector-commands.ts` and the spec 0029 gate.
`runConnectorCommand` performs one command and settles through
`settleRecordedStep(session, result.affected, "keep")` when `perform` returns `applied`; a `noop`
return is a silent snap-back, an `invalid` result shows its reason and snaps back, and a throw shows
the alert and snaps back without changing session state, picture or history.
`runConnectorAnchorChange` delegates directly to `runConnectorCommand` with a relaxed `hang` command
(one atomic Undo/Redo step) and propagates the `boolean` return from `settleRecordedStep`. Accepted
edits preserve origin/scroll and selection, persist the draft, clear the generation badge and `#d=`
hash, and repaint Undo/Redo availability. Anchor/exit changes, free-point moves, attached
offset/standoff/reset commands, tip selects (arm, seven symbol styles, custom glyph) and Swap ends
(`invertTerminals`) all follow this path; mobile styles move the editor into the horizontal tool
rail.

## Editing helpers and keyboard shortcuts

Wave 3 completes toolbar and keyboard parity across `monospace-editing` commands, and spec `0045`
replaces immediate Add buttons and the legacy connector pick mode with creation tools:

- `src/editing/create-shape.ts` exports the default dimensions and coordinate constants
  (`BOX_WIDTH`, `BOX_HEIGHT`, `LINE_LEN`, `MIN_COORDINATE`, `MAX_COORDINATE`, `DUPLICATE_DX`,
  `DUPLICATE_DY`), `buildCenteredBox` (`11×3` light `"Box"` centered in the current window),
  `buildCenteredLine` (length-5 vertical light line centered in the window), `canDuplicateShape`
  (`box`, `line`, or a connector whose endpoints are both free `point`s), and `buildDuplicateShape`
  (clones shifted by `(+2, +1)` clamped to signed 16-bit bounds; attached connectors are rejected).
  `findShape(session, selectedShapeId)` lives in `src/editing/use-shape-editing.ts`. The old
  `buildAnchoredBox` and `buildAttachedConnector` helpers retired with the superseded manual-insert
  and legacy pick-mode flows.
- `src/editing/resize-shape.ts` provides `canResizeShape`, `lineResizeDelta`, `resizeDeltaForKey`,
  and `buildResizeCommand` backing contextual `W−`/`W+`/`H−`/`H+` (box) and `Len−`/`Len+` (line)
  controls in `Toolbar.tsx` plus `Shift+Arrow` shortcuts.
- `src/editing/z-order.ts` provides `ZOrderAction`, `zOrderActionForKey`, and `buildZOrderCommand`
  backing **Bring forward**, **Send backward**, **Bring to front**, and **Send to back** toolbar
  buttons and `PageUp`/`PageDown`/`Home`/`End` shortcuts.
- **Duplicate** clones the selected `box`, `line`, or unattached `connector`, selects the clone,
  pans minimally with `ensureBoundsVisible`, and is disabled when nothing is selected or the
  selected connector has an attached endpoint.
- **Tool palette** (`workspace/ToolPalette.tsx`, rendered inside `Toolbar.tsx`) exposes a creation
  tool group with **Select** (`V`), **Box** (`B`), **Line** (`L`), and **Connector** (`C`)
  (`aria-pressed`, `aria-keyshortcuts`), disabling the three creation tools while there is no active
  session or `mutationsLocked` applies. **Rotate line** is the only other tool there; `App.tsx` owns
  `activeTool` and `selectTool` blocks non-select tools under the same conditions.
- **Rotate line** (`ToolPalette.tsx` + plain `R` shortcut defined in `src/shortcuts.ts`, dispatched
  by `workspace/shortcut-dispatch.ts` through `useGlobalShortcuts`) dispatches `rotateLine` for a
  selected `line`, keeps it selected, calls `ensureBoundsVisible`, and is guarded by
  `rotateLineDisabled`, `mutationsLocked`, roadmap focus, and `creationToolActive`.
- **Creation tools and keyboard parity**: `V` always returns to `Select`; `B`/`L`/`C` activate
  `Box`/`Line`/`Connector` only when unlocked with an active session and outside editable fields,
  modals, and blocking roadmap focus. With `Box` or `Line` active, plain `Enter` inserts the default
  centered shape (`handleCreateCenteredShape` -> `buildCenteredBox`/`buildCenteredLine`), selects it
  in one undoable step, calls `ensureBoundsVisible`, and returns to `Select`. With `Select` active,
  `Enter` edits the selected box's text; `Connector` has no keyboard creation gesture. Arrows,
  `Delete`/`Backspace`, Z-order keys, and `R` are suppressed while a creation tool is active.
- `dispatchGlobalKeyDown` in `workspace/shortcut-dispatch.ts` (registered by `useGlobalShortcuts`)
  enforces spec `0021`/`0029` guards (`isEditableTarget`, `runUserMutation()`,
  `roadmapBlocksCanvas`, `creationToolActive`, and `isInteractiveControlTarget` for `Enter`) and
  handles `Escape` in strict precedence: active pointer drag (`cancelPointerDrag`) ->
  `newDiagramModalOpen` modal -> text edit dialog (`editingShapeId`) -> active creation tool
  (`activeTool !== "select"` returns to `select`) -> `roadmapOpen` drawer -> `selectedShapeId`
  deselection. No pick-mode branches remain (`pickModeActive`, `addConnectorMode`, and
  `activeEndpointPick` are removed by `0045`/`0046`).

```mermaid
flowchart TD
  Editor["ConnectorEndpointEditor<br/>anchors · exits · tips · glyph · swap"] --> Dispatcher["editing/connector-commands<br/>runConnectorCommand / runConnectorAnchorChange"]
  Dispatcher --> Gate{"runUserMutation<br/>(0029 gate)"}
  Gate -->|"locked"| Noop["no command"]
  Gate -->|"open"| Perform["DiagramSession.perform"]
  Perform -->|"noop"| SnapBack["silent snap-back render"]
  Perform -->|"invalid"| Invalid["visible role=alert + snap-back"]
  Perform -->|"throw"| Alert["visible role=alert"]
  Perform -->|"applied"| Settle["settleRecordedStep(..., 'keep')<br/>render · persist · clear badge + hash"]
```

## Quality guardrails

`npm run check` is the single definition of green, and the `architecture` step is the part of it
that measures shape rather than behavior. It runs `tools/checks/architecture.mjs`, which reads the
syntax tree with the `typescript` compiler and applies a ratchet recorded in
`tools/architecture-baseline.json`:

- `CC <= 20` per function, `fan-out <= 15` distinct imports per file and `<= 12` React hooks per
  file. Exceeding a recorded number fails as a regression; coming under it fails as a stale entry,
  so the debt can only shrink.
- No import cycles, and no value import that points at a higher layer (the root helpers below
  `session/`, `canvas/`, `editing/`, `generation/`, `ui/` and `share/`, below `workspace/`, below
  `App.tsx`). `shared/` and `worker/` are islands: `shared/` imports only `shared/`, `worker/`
  imports only `worker/` and `shared/`, and no `src/` layer imports `worker/`. Only `session/` and
  the composition root (`App.tsx`) may import the `wasm-session.ts` adapter as a value. Type-only
  imports are exempt because they erase.
- Every path in `PURE_MODULES` exists with the exact casing on disk. ESLint silently ignores a glob
  that matches nothing, so the check asks the question the glob cannot, and a case-insensitive
  filesystem would otherwise hide a path Linux cannot resolve.

Block S4 added no baseline entries: connector hover state and the consolidated `callbacksRef` keep
`use-canvas-pointer.ts` within `hooks <= 12`, `App.tsx` adds no value imports (`fanOut <= 15`), and
the line endpoint planner stays within the `CC <= 20` and `CRAP <= 30` ceilings. After Wave B,
`App.tsx` carries no entries in either baseline; the structural baseline records only `Toolbar` (25)
in `Toolbar.tsx`, and no layer inversion: `collectDiagnostics` (15) and `handleGenerate` (16) left
it after their decomposition, and `editing/connector-endpoint.ts` removed the only inversion. Spec
`0046` removed the stale `ConnectorEndpointEditor` complexity entry, so that component sits within
the `<= 20` ceiling as well. Each later refactor that removes one lowers the baseline in the same
change; leaving it stale is a failure, not a mercy. The CRAP baseline no longer keeps `App.tsx`
entries.

`CRAP` (`CC^2 * (1 - coverage)^3 + CC`) answers what complexity alone cannot: a complex function
whose tests pass but never enter its worst branches. `npm run check:crap` writes V8 coverage and
runs `tools/checks/crap.mjs`, whose ratchet lives in `tools/crap-baseline.json` with a ceiling of 30
and two points of hysteresis for platform noise. It is not a gate step, because coverage adds 3.7 s
to 8.2 s to the test step; `.github/workflows/crap.yml` runs it on every pull request and push to
`main`, saves `coverage/crap.json`, writes coverage totals, changed-file coverage, and CRAP scores
to the job summary, posts or updates one sticky pull request comment (skipped for fork pull requests
and non-PR runs), and uploads the `coverage-report` artifact (`coverage/index.html`, coverage JSONs,
and `crap.json`, kept 30 days) even when a later check fails.

Mutation sampling closes the last gap, between "this line ran" and "a test would notice it is
wrong". `stryker.config.mjs` mutates only quick pure modules by default (`editing/z-order.ts`,
`worker/config.ts`); `tools/checks/mutation-sample.mjs` narrows that to the lines a pull request
changed (`--base <ref>`) or to one `file:start-end` block such as a function in `App.tsx`, samples
them deterministically, and reports a Wilson 95% interval with a `GO` / `NO-GO` / `INCONCLUSIVE`
verdict. `.github/workflows/mutation.yml` runs it advisory against the pull request's base commit,
writes the expanded summary (scope, counts, sampled ranges, survivors, and every outcome) to the job
summary, posts or updates one sticky pull request comment (skipped for fork pull requests and
`workflow_dispatch`), and uploads the `mutation-report` artifact (`mutation.html` and
`mutation.json`, kept 30 days) when produced, so it never blocks a merge while the floors are
calibrated.

Full audit snapshots of the test baseline live under `docs/test-audits/`
(`docs/test-audits/2026-12-27.md` with its `summary.csv` and `inventory.csv`), and the reusable
long-running runners live in `tools/audit/`: `build-manifest.mjs` builds a dynamic manifest from
`git ls-files`, `run-queue.mjs` resumes and bounds batch execution with an injectable executor for
tests, and `consolidate.mjs` writes the same `summary.csv` schema plus `consolidated-metrics.json`.
They are not gate steps because a full mutation campaign runs for hours; their own tests run under
`node --test` as part of `gate-test`.

## Testing seams

Tests never need to mock the `monospace-wasm` package module except the acceptance tests that verify
the real package itself (spec `0003` exception). `App` accepts an optional `openSession` prop
(default: the WASM adapter) documented as a test seam, validation and the client receive
`openSession` and `fetchFn` as required dependencies, and `src/test/support/fake-session.ts`
provides a faithful `FakeSession` over the `DiagramSession` port (records render calls and commands,
counts describes/frees, supports `PerformResult`, `preview()`, and `PictureGeometry` from
`geometry()`, and refuses every call after `free`). Shared generation fixtures live once in
`src/test/support/generation-fixtures.ts`. jsdom interaction tests share
`src/test/support/pointer-events.ts` (`PolyfillPointerEvent`, `installPointerEventsSupport`,
`setupPointerEventsSupport`, `createPointerEvent`) for pointer-capture stubs and
`src/test/support/stage-hit-test.ts` for projected `.diagram-stage` hit-testing. Connector
dispatcher tests combine the real wasm session for endpoint semantics and `FakeSession` for
`noop`/`invalid`/`throw`/lock cases; the mutation-guard suite covers spec 0029; free-camera and
negative-coordinate tests use `FakeSession` for controlled footprints and windows. A boundary test
in `src/session/` asserts that no non-test source file imports the package outside the port/adapter
pair, and ESLint enforces the same boundary plus the pure-module rules.
