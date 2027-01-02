# Architecture

**Status:** Living specification. When implementation and documentation disagree, determine which
behavior is intended. Fix the implementation or amend this document in the same change, and explain
why.

Studio is a React and TypeScript browser app built with Vite. The diagram lives in a WebAssembly
session. A Cloudflare Worker serves the built assets and a same-origin generation API. This document
owns the component boundaries, session lifecycle, and technical guardrails. See:

- [Canvas and editing](canvas-and-editing.md) for projection, interaction, and commands.
- [Workspace and I/O](workspace-and-io.md) for chrome, startup, persistence, and file and link
  actions.
- [AI generation](ai-generation.md) for the prompt, generation lifecycle, API, and deployment.

## Runtime composition

`src/main.tsx` renders `App` in `StrictMode`. `App.tsx` injects the WASM session opener, owns the
active creation tool and shared toast controller, and wires the feature hooks to `WorkspaceShell`.
The shell derives display values and passes props and callbacks to workspace, canvas, and feedback
components. `useViewportRenderer` composes the session and camera hooks. `useGenerationBridge`
connects generation to the mutation guard, session operations, and document persistence.

```mermaid
flowchart LR
  User["User"] --> App["App.tsx<br/>composition root · active tool"]
  App --> Chrome["workspace/use-workspace-chrome<br/>roadmap persistence · grid"]
  App --> ToastHook["ui/use-toast<br/>shared Toast controller"]
  App --> Shell["workspace/WorkspaceShell<br/>presentational composition"]
  App --> ViewportHook["canvas/use-viewport-renderer<br/>render pipeline"]
  App --> GenBridge["generation/use-generation-bridge<br/>mutation lock · submit · adoption"]
  App --> EditingHooks["editing/use-shape-editing<br/>editing/use-connector-editing"]
  App --> DocHooks["workspace/use-document-io<br/>workspace/use-edit-text-dialog"]
  App --> ShortcutHook["workspace/use-global-shortcuts"]
  ShortcutHook --> ShortcutDispatch["workspace/shortcut-dispatch<br/>focus · guards · Escape"]
  ShortcutDispatch --> ShortcutBindings["workspace/shortcut-bindings<br/>pure key bindings · selection cycle"]
  App --> PointerHook["canvas/use-canvas-pointer<br/>pointer state machine · preview drags"]
  App -.->|"CreationTool type"| PointerCreation["canvas/pointer-creation<br/>pure creation geometry · badges"]
  PointerHook --> PointerMachine["canvas/pointer-machine<br/>pure pointer interaction state"]
  PointerHook --> PointerOverlay["canvas/pointer-overlay<br/>screen-space handles · cursors · feedback"]
  PointerHook --> ConnectorSnap["canvas/connector-snap<br/>anchor proximity · deterministic snap"]
  PointerHook -.->|"CreationTool type"| PointerCreation
  PointerMachine --> PointerCreation
  PointerMachine --> ConnectorSnap
  PointerMachine --> PointerOverlay
  PointerOverlay --> PointerCreation
  PointerCreation --> ConnectorSnap
  PointerCreation --> CameraPure["canvas/camera<br/>pure camera math"]
  PointerCreation --> CreateShape["editing/create-shape<br/>default shape builders"]
  PointerCreation -.-> Port["session/diagram-session<br/>DiagramSession port"]
  Shell --> CanvasViewport["canvas/CanvasViewport.tsx<br/>stage · rulers · overlay host"]
  CanvasViewport --> CanvasOverlay["canvas/CanvasOverlay.tsx<br/>screen-space SVG overlay"]
  CanvasViewport -.->|"CreationTool type"| PointerCreation
  CanvasOverlay --> PointerMachine
  CanvasOverlay --> PointerOverlay
  Shell --> ViewModel["workspace/workspace-view-model.ts<br/>pure view model"]
  Shell --> Components["workspace/*<br/>Toolbar · StatusBar · CameraControls · CanvasZoomControls<br/>AiPromptModal · AiFloatingPill · ConnectorEndpointEditor<br/>AboutDrawer · EditTextDialog · stroke-options"]
  Shell --> ToastNode["ui/Toast.tsx<br/>Toast"]
  Components --> ToolPalette["workspace/ToolPalette.tsx<br/>Select · Box · Line · Connector"]
  ToolPalette -.->|"CreationTool type"| PointerCreation
  Shell -.->|"CreationTool type"| PointerCreation
  ViewportHook --> SessionHook["session/use-diagram-session<br/>session lifecycle"]
  ViewportHook --> CameraHook["canvas/use-canvas-camera<br/>free camera · pan · zoom"]
  CameraHook --> CameraPure
  ViewportHook --> ViewportOutcome["canvas/viewport-outcome<br/>pure render state"]
  SessionHook --> Port
  App --> WasmAdapter["session/wasm-session<br/>WasmDiagramSession"]
  WasmAdapter --> PictureGeo["session/picture-geometry<br/>pure bounds cache"]
  WasmAdapter -.-> Port
  WasmAdapter --> WasmPkg["monospace-wasm 0.2.0<br/>package"]
  GenBridge --> Fetch["browserFetch<br/>fetch wrapper"]
  GenBridge --> GenHook["generation/use-generation<br/>generation UI state"]
  GenHook --> Client["generation/client"]
  Client --> Validate["generation/validate"]
  Validate --> Port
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

`tools/checks/architecture.mjs` orders browser layers from foundation (`config.ts`, `drawing.ts`,
`shortcuts.ts`) through features (`about`, `session`, `canvas`, `editing`, `generation`, `ui`,
`share`), workspace, and composition (`App.tsx`, `main.tsx`). Value imports can point to the same or
a lower layer. `shared/` imports only `shared/`; `worker/` imports only `worker/` and `shared/`.
Browser code cannot import `worker/`. The API edge is an HTTP call.

Arrows show the complete internal module dependency graph verified by `npm run check` (`mermaid`)
against the TypeScript syntax tree, with solid arrows (`-->`) for value imports (including pairs
that import both values and types) and dashed arrows (`-.->`) for type-only imports. The value
import of `MonospaceSession` is confined to `session/wasm-session.ts`; package types are re-exported
by `session/diagram-session.ts`. The WASM adapter can be imported as a value only within `session/`
or at the composition root. Generation modules use the injected port and do not import workspace
modules, the adapter, or the package. The pure modules listed in `PURE_MODULES` in
`eslint.config.ts` use no browser, network, React, or session runtime. Within generation,
`candidate.ts` imports nothing and `diagnostics.ts` imports only candidate helpers.

```mermaid
flowchart TD
  Main["src/main.tsx"] --> App["src/App.tsx"]
  Main --> IndexCss["src/index.css<br/>@import cascade"]

  subgraph ClientUI["Client UI and composition"]
    Config["src/config.ts"]
    Drawing["src/drawing.ts"]
    Shortcuts["src/shortcuts.ts"]
    Shared["shared/generate-contract.ts"]
    AboutContent["src/about/about-content.ts<br/>pure About copy · pre-render HTML"]
    Icons["src/ui/icons.tsx"]
    Media["src/ui/media.ts"]
    Clipboard["src/ui/clipboard.ts"]
    Download["src/ui/download.ts"]
    ToastHook["src/ui/use-toast.ts"]
    ToastNode["src/ui/Toast.tsx"]
    UrlCodec["src/share/url-codec.ts"]
    DiagramHash["src/share/diagram-hash.ts"]
    AboutStorage["src/workspace/about-roadmap-storage.ts"]
    AiPromptConfig["src/workspace/ai-prompt-config.ts"]
    ConnectorOptions["src/workspace/connector-endpoint-options.ts"]
    StrokeOptions["src/workspace/stroke-options.ts"]
    Toolbar["src/workspace/Toolbar.tsx"]
    ToolPalette["src/workspace/ToolPalette.tsx<br/>Select · Box · Line · Connector"]
    StatusBar["src/workspace/StatusBar.tsx"]
    CameraControls["src/workspace/CameraControls.tsx"]
    CanvasZoomControls["src/workspace/CanvasZoomControls.tsx"]
    AiPromptModal["src/workspace/AiPromptModal.tsx"]
    AiFloatingPill["src/workspace/AiFloatingPill.tsx"]
    ConnectorEndpointEditor["src/workspace/ConnectorEndpointEditor.tsx"]
    AboutDrawer["src/workspace/AboutDrawer.tsx"]
    EditTextDialog["src/workspace/EditTextDialog.tsx"]
    ViewModel["src/workspace/workspace-view-model.ts"]
    ChromeHook["src/workspace/use-workspace-chrome.ts<br/>roadmap persistence · grid"]
    Shell["src/workspace/WorkspaceShell.tsx"]
    DocIo["src/workspace/use-document-io.ts"]
    EditTextHook["src/workspace/use-edit-text-dialog.ts"]
    ShortcutHook["src/workspace/use-global-shortcuts.ts"]
    ShortcutDispatch["src/workspace/shortcut-dispatch.ts"]
    ShortcutBindings["src/workspace/shortcut-bindings.ts"]
    CreateShape["src/editing/create-shape.ts"]
    ResizeShape["src/editing/resize-shape.ts"]
    ZOrder["src/editing/z-order.ts"]
    ConnectorEndpoint["src/editing/connector-endpoint.ts"]
    ConnectorCommands["src/editing/connector-commands.ts<br/>single + relaxed hang dispatcher"]
    ShapeHook["src/editing/use-shape-editing.ts"]
    ConnectorHook["src/editing/use-connector-editing.ts"]

    App --> ChromeHook
    App --> Shell
    App --> DocIo
    App --> EditTextHook
    App --> ToastHook
    App --> ShortcutHook
    App --> PointerHook
    App --> ViewportHook
    App --> GenBridge
    App --> ShapeHook
    App --> ConnectorHook
    App -.-> PointerCreation

    AboutContent --> Config
    Drawing -.-> Port
    ToastNode -.-> ToastHook

    Shell --> Toolbar
    Shell --> StatusBar
    Shell --> AiPromptModal
    Shell --> AiFloatingPill
    Shell --> AboutDrawer
    Shell --> EditTextDialog
    Shell --> ToastNode
    Shell --> CanvasViewport
    Shell --> ViewModel
    Shell --> Camera
    Shell -.-> CameraHook
    Shell -.-> PointerCreation

    Toolbar --> ToolPalette
    Toolbar --> ConnectorEndpointEditor
    Toolbar --> StrokeOptions
    Toolbar --> Config
    Toolbar --> Shortcuts
    Toolbar --> Icons
    Toolbar -.-> PointerCreation
    Toolbar -.-> ConnectorEndpoint
    Toolbar -.-> ZOrder
    Toolbar -.-> Port

    ToolPalette --> Icons
    ToolPalette -.-> PointerCreation

    StatusBar --> CameraControls
    StatusBar --> ViewModel
    StatusBar -.-> PointerCreation
    StatusBar -.-> Port

    CameraControls --> CanvasZoomControls
    CameraControls --> Icons
    CanvasZoomControls --> Icons

    AiPromptModal --> Shared
    AiPromptModal --> Icons
    AiPromptModal --> AiPromptConfig
    AiPromptConfig -.-> Shared

    AiFloatingPill --> Icons

    ConnectorEndpointEditor --> ConnectorEndpoint
    ConnectorEndpointEditor --> ConnectorOptions
    ConnectorEndpointEditor -.-> Port
    ConnectorOptions --> ConnectorEndpoint

    AboutDrawer --> AboutContent
    AboutDrawer --> Icons

    ViewModel --> CreateShape
    ViewModel --> Camera
    ViewModel --> Rulers
    ViewModel -.-> PointerCreation
    ViewModel -.-> ViewportOutcome
    ViewModel -.-> Port
    ViewModel -.-> Shared

    ChromeHook --> AboutStorage
    ChromeHook --> Media

    ShortcutHook --> ShortcutDispatch
    ShortcutHook --> ViewModel
    ShortcutDispatch --> ShortcutBindings
    ShortcutDispatch --> ResizeShape
    ShortcutDispatch --> Shortcuts
    ShortcutDispatch --> Media
    ShortcutDispatch -.->|"MoveBy type"| Toolbar
    ShortcutDispatch -.-> PointerCreation
    ShortcutDispatch -.-> Port
    ShortcutDispatch -.-> ZOrder
    ShortcutBindings --> ZOrder
    ShortcutBindings -.-> PointerCreation

    DocIo --> Storage
    DocIo --> AiPromptConfig
    DocIo -.-> ToastHook
    DocIo --> UrlCodec
    DocIo --> CompleteText
    DocIo --> Clipboard
    DocIo --> Download
    DocIo --> Port
    EditTextHook -.-> Port

    CreateShape -.-> Port
    ResizeShape -.-> Port
    ZOrder -.-> Port
    ConnectorCommands --> ConnectorEndpoint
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
    ShapeHook --> DiagramHash
    ShapeHook -.->|"MoveBy type"| Toolbar
    ShapeHook -.-> Port
  end

  subgraph CanvasPure["Canvas (pure core + DOM edge)"]
    CanvasViewport["src/canvas/CanvasViewport.tsx"]
    CanvasOverlay["src/canvas/CanvasOverlay.tsx<br/>screen-space SVG overlay"]
    ViewportHook["src/canvas/use-viewport-renderer.ts"]
    CameraHook["src/canvas/use-canvas-camera.ts"]
    PointerHook["src/canvas/use-canvas-pointer.ts<br/>pointer state machine · preview drags"]
    Camera["src/canvas/camera.ts<br/>pan/zoom · windowRectForCamera · AI framing"]
    CompleteText["src/canvas/complete-text.ts"]
    ConnectorSnap["src/canvas/connector-snap.ts<br/>anchor proximity · deterministic snap"]
    Geometry["src/canvas/geometry.ts<br/>footprintRect"]
    Measure["src/canvas/measure.ts"]
    PointerCreation["src/canvas/pointer-creation.ts<br/>creation geometry · badges"]
    PointerMachine["src/canvas/pointer-machine.ts<br/>pointer interaction state machine"]
    PointerOverlay["src/canvas/pointer-overlay.ts<br/>screen-space handles · cursors · feedback"]
    Rulers["src/canvas/rulers.ts"]
    Selection["src/canvas/selection.ts"]
    ViewportOutcome["src/canvas/viewport-outcome.ts<br/>pure render state"]

    ViewportHook --> SessionHook
    ViewportHook --> CameraHook
    ViewportHook --> Camera
    ViewportHook --> Measure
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
    CompleteText --> Geometry
    CompleteText -.-> Port
    Selection -.-> Port
    ViewportOutcome -.-> Geometry
    ViewportOutcome -.-> Port

    CanvasViewport --> CanvasOverlay
    CanvasViewport --> Selection
    CanvasViewport -.-> Camera
    CanvasViewport -.-> Geometry
    CanvasViewport -.-> Rulers
    CanvasViewport -.-> PointerMachine
    CanvasViewport -.-> PointerOverlay
    CanvasViewport -.-> PointerCreation
    CanvasViewport -.-> ConnectorSnap
    CanvasViewport -.-> Port

    CanvasOverlay --> PointerMachine
    CanvasOverlay --> PointerOverlay
    CanvasOverlay -.-> Camera
    CanvasOverlay -.-> ConnectorSnap
    CanvasOverlay -.-> Geometry
    CanvasOverlay -.-> PointerCreation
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
    PointerMachine -.-> Geometry
    PointerMachine -.-> Port

    PointerOverlay --> Camera
    PointerOverlay --> PointerCreation
    PointerOverlay -.-> ConnectorSnap
    PointerOverlay -.-> Geometry
    PointerOverlay -.-> Port

    ConnectorSnap -.-> Port
  end

  subgraph Generation["Generation (src/generation/)"]
    Candidate["src/generation/candidate.ts<br/>pure cleanup"]
    Diagnostics["src/generation/diagnostics.ts<br/>pure checks"]
    Validate["src/generation/validate.ts<br/>proof render over port"]
    Client["src/generation/client.ts<br/>fetch + one repair round"]
    Apply["src/generation/apply.ts<br/>atomic batch candidate import"]
    GenHook["src/generation/use-generation.ts<br/>reducer hook"]
    GenBridge["src/generation/use-generation-bridge.ts"]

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
    Port["src/session/diagram-session.ts<br/>DiagramSession · PerformResult · SessionPreviewResult"]
    PictureGeo["src/session/picture-geometry.ts<br/>PictureGeometry pure cache"]
    Adapter["src/session/wasm-session.ts<br/>WasmDiagramSession (single value import)"]
    SessionHook["src/session/use-diagram-session.ts<br/>latest-ref lifecycle"]
    Storage["src/session/diagram-storage.ts<br/>localStorage draft"]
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

| State                                                                      | Owner                                                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Document, history, footprint, and cached committed geometry                | `DiagramSession` through `WasmDiagramSession`                                               |
| Active session and mount guard                                             | `useDiagramSession`                                                                         |
| Picture, `owners[row][column]`, visible window, metrics, and session alert | `useViewportRenderer` via `viewport-outcome.ts`                                             |
| Camera, stage size, and measurements                                       | `useCanvasCamera`                                                                           |
| Selection and shape actions                                                | `useShapeEditing`                                                                           |
| Pointer interaction and temporary render                                   | `useCanvasPointer`, with pure transitions in `pointer-machine.ts`                           |
| Active creation tool and shared toast controller                           | `App`                                                                                       |
| Text and connector editor drafts                                           | `useEditTextDialog` and `ConnectorEndpointEditor` respectively                              |
| Grid and About visibility                                                  | `useWorkspaceChrome`; About persistence in `about-roadmap-storage.ts`                       |
| Startup source and draft access                                            | `useDocumentIo` and `useViewportRenderer`; serialized draft in `session/diagram-storage.ts` |
| Mutation lock, modal visibility, mode, and profile                         | `useGenerationBridge`; lock ref guards synchronous handlers, React state drives controls    |
| Prompt text, request state, generation error, and telemetry                | `useGeneration`; prompt state is separate from its reducer                                  |

`renderCurrentWindow` is the viewport render entry point for session changes and camera changes. It
publishes the window, exact renderer text, and the topmost shape IDs or null entries from the same
`RenderedPicture`. A camera-only update can reuse a picture when the session, window, and footprint
match and there is no error. Session changes render afresh. A failed render retains the last outcome
with an error; a successful session render clears it. Pointer previews are temporary display values,
separate from the committed outcome.

`src/index.css` owns the cascade: base, layout, toolbar, prompt, canvas, about, status bar, text
editor, and responsive. Import future feature styles before `responsive.css`.

## Session contract

`monospace-wasm` is pinned to the v0.2.0 bundler release. `src/session/diagram-session.ts` is the
port for opening, rendering, reading, mutating, and freeing a session. `describe()` exposes a
snapshot of the opened description and subsequent edits; `serialize()` is the string representation
used by persistence and I/O. `perform()` reports `applied`, `noop`, or `invalid` with a reason. See
[commands and history](canvas-and-editing.md#commands-and-history) for those outcomes in the UI and
[application](ai-generation.md#application) for atomic AI batches.

`WasmDiagramSession.geometry()` wraps committed geometry in `PictureGeometry`. That pure cache keeps
drawing order from back to front and supports constant-time lookup by shape ID. `boundsOf` returns
shape bounds or a rectangle over the connector's resolved terminal cells: one cell for a single
resolved end, null for no resolved ends or a missing shape. Invalidate cached geometry only on
`applied` or non-null Undo/Redo. Reading and rendering reuse it. `preview()` evaluates a command
against a window without changing committed geometry or history; an applied preview returns its own
picture and geometry.

## Session lifecycle

`useDiagramSession` opens and renders in a layout effect before assigning the session. It frees a
refused initial session. It can try a supplied fallback after an open or render failure and calls
`onOpenError` for an open exception without a fallback. File and startup policy lives in
[Workspace and I/O](workspace-and-io.md#startup).

`replaceSession` renders first, then swaps and frees the previous session if the candidate was
accepted. Refusal frees the candidate and keeps the prior session and picture. Reusing the same
session does not free it. On unmount, free the active session once and clear the ref. `StrictMode`
remounts leave one live session. Read current callbacks from a ref so a change in callback identity
does not reopen the session.

```mermaid
flowchart TD
  Mount["useLayoutEffect<br/>open(initial)"] --> Rendered{"renderSession<br/>succeeds?"}
  Rendered -->|"yes"| Assign["assign sessionRef"]
  Rendered -->|"no"| FreeNew["free new session"]
  FreeNew --> Fallback{"fallback available?"}
  Mount -->|"open throws"| Fallback
  Fallback -->|"yes"| Retry["onInitialRejected<br/>open fallback"]
  Retry --> Rendered
  Retry -->|"open throws"| Report["onOpenError(message)"]
  Fallback -->|"no + open exception"| Report
  Replace["replaceSession(next)"] --> RenderNext{"render next<br/>succeeds?"}
  RenderNext -->|"yes"| Swap["swap ref<br/>free previous once"]
  RenderNext -->|"no"| Keep["free next<br/>keep previous session and picture"]
  Unmount["unmount cleanup"] --> FreeActive["free active session once<br/>clear ref · onCleanup"]
  Assign --> Unmount
  Swap --> Unmount
```

## Generation flow

`useGenerationBridge` prepares the request context and hands it to `useGeneration`. The hook
coordinates the client and calls the application callback, which consumes the candidate session. It
publishes success only after the callback accepts it. See
[validation and repair](ai-generation.md#validation-and-repair) and
[application](ai-generation.md#application) for the rules.

```mermaid
sequenceDiagram
  actor User
  participant Bar as AiPromptModal
  participant Bridge as useGenerationBridge
  participant Hook as useGeneration
  participant Client as generation/client
  participant Worker as Worker /api/generate
  participant Validate as generation/validate
  participant Session as DiagramSession (port)

  User->>Bar: submit prompt
  Bar->>Bridge: handlePromptSubmit(event)
  Bridge->>Hook: submit(event, mode and request context)
  opt preflight passes
    Hook->>Bridge: onFlightChange(true)
    Hook->>Client: generateFromPrompt(prompt, request context)
    Client->>Worker: POST prompt, profile, and any context
    opt valid HTTP response
      Worker-->>Client: candidate and telemetry
      Client->>Validate: validateCandidate(candidate, openSession)
      Validate->>Session: open and proof render
      opt candidate refused
        Client->>Worker: POST with same context and repair
        Worker-->>Client: repair response
        Client->>Validate: validate a repaired candidate if returned
      end
    end
    Client-->>Hook: accepted session and telemetry, or error
    alt accepted candidate after unmount
      Hook->>Session: free candidate
    else accepted candidate while mounted
      Hook->>Bridge: applyCandidate(session, mode)
      Bridge-->>Hook: applied or refused (candidate consumed)
      opt application accepted
        Hook-->>Bridge: onSuccess(telemetry)
      end
    else request or validation failed while mounted
      Hook-->>Bar: generation error
    end
    Hook->>Bridge: onFlightChange(false)
  end
```

## Worker request flow

`worker/index.ts` routes the request. The handler validates it, checks the optional rate limit, and
resolves configuration before calling `worker/ai-client.ts`. The client owns the provider request
and its timeout. See [HTTP contract](ai-generation.md#http-contract) for the API rules.

```mermaid
flowchart TD
  Request["Request"] --> Routing{"worker/index routing"}
  Routing -->|"GET /api/health"| Health["200 { ok: true }"]
  Routing -->|"non-GET health"| MethodNA["405 + Allow"]
  Routing -->|"/api/generate"| Method{"POST?"}
  Method -->|"no"| PostOnly["405 + Allow"]
  Method -->|"yes"| Handler["handler: validate<br/>JSON → prompt → repair → occupied → currentDiagram → profile"]
  Routing -->|"other API path"| NotFound["404 JSON"]
  Routing -->|"else"| Assets["env.ASSETS.fetch"]
  Handler -->|"invalid"| BadRequest["400 JSON error"]
  Handler --> Rate{"rate limit if bound<br/>10/min per IP"}
  Rate -->|"exceeded"| Limited["429"]
  Rate --> Configured{"AI key + valid default profile?"}
  Configured -->|"no"| BadConfig["502 AI provider is not configured"]
  Configured -->|"yes"| Client["worker/config profile table → model + effort<br/>ai-client: one fetch · 30 s timeout · telemetry"]
  Client -->|"ok"| Success["200 candidate + telemetry<br/>model · latencyMs · tokensPerSec · profile · effort"]
  Client -->|"timeout"| Timeout["504"]
  Client -->|"other failures"| UpstreamError["502"]
```

## Connector command flow

`ConnectorEndpointEditor` keeps local draft state and delegates commands through the connector
editing hook to `editing/connector-commands.ts`. The command dispatcher shares the mutation guard
and recorded-step settlement with other edits. See
[connector editor](canvas-and-editing.md#connector-editor) for the UI rules.

```mermaid
flowchart TD
  Editor["ConnectorEndpointEditor<br/>anchors · exits · tips · glyph · swap"] --> Dispatcher["editing/connector-commands<br/>runConnectorCommand / runConnectorAnchorChange"]
  Dispatcher --> Gate{"runUserMutation<br/>(mutation lock)"}
  Gate -->|"locked"| Noop["no command"]
  Gate -->|"open"| Perform["DiagramSession.perform"]
  Perform -->|"noop"| SnapBack["silent snap-back render"]
  Perform -->|"invalid"| Invalid["visible role=alert + snap-back"]
  Perform -->|"throw"| Alert["visible role=alert + snap-back"]
  Perform -->|"applied"| Settle["settleRecordedStep(..., 'keep')<br/>render · persist · clear telemetry state + hash"]
```

## Quality guardrails

[`npm run check`](../CONTRIBUTING.md#the-quality-gate) is the single definition of green. The gate
covers the browser, shared contract, and Worker. Its `architecture` step uses the TypeScript syntax
tree to enforce value import layers, reject cycles, and ratchet per-function cyclomatic complexity
(20), distinct imports per file (15), and React hooks per file (12).
`tools/architecture-baseline.json` records exceptions. Exceeding a recorded limit or leaving a stale
exception fails the check. It also verifies the exact path casing of `PURE_MODULES`.

`npm run check:crap` uses V8 coverage to relate complexity to exercised paths. Its ceiling is 30,
with two points of hysteresis for platform noise, and `tools/crap-baseline.json` ratchets the
exceptions. CI runs this separately from the gate. Mutation sampling is also separate: it defaults
to changed lines in PRs and reports a verdict with a Wilson 95% interval. CI publishes the mutation
result as advice in the PR rather than blocking a merge.

The [December 27](test-audits/2026-12-27.md) and [December 28](test-audits/2026-12-28.md) test
audits include coverage and mutation snapshots with structured CSVs. `tools/audit/` contains
separate runners for manifest building, resumable batches, and report consolidation. Their tests run
in `gate-test`; a full mutation campaign runs outside the gate.

## Testing seams

`App` takes an optional `openSession` prop, defaulting to the WASM adapter. The generation validator
takes `openSession`; the generation client also takes `fetchFn`. Inject `FakeSession` from
`src/test/support/fake-session.ts` for controlled render windows, recorded commands, refused
operations, and free counts. Tests that prove package behavior use the real adapter, including
geometry, session ownership, command history, and connector semantics.

Generation suites share `src/test/support/generation-fixtures.ts`; modal tests share `ai-modal.ts`.
Canvas interaction tests use `pointer-events.ts` and `stage-hit-test.ts` in the same directory for
pointer capture and projected hit tests in jsdom. The package boundary has a dedicated test in
`src/session/` as well as the lint rule.
