# Architecture

Monospace Studio is a browser app (React 19 + Vite + TypeScript) whose document lives inside a
WebAssembly session from the `monospace-wasm` package, plus a Cloudflare Worker that serves the
built assets and a same-origin generation API (`/api/*`). The client and the Worker share one
generation contract from `shared/`. This document describes the internal layout produced by the
refactors in specs `0010` (source layout) and `0011` (generation modules and hook); behavior is
specified by specs `0006` (generation) and `0009` (viewport window). The quality gate in
`CONTRIBUTING.md` is the only definition of green.

## Runtime composition

`src/main.tsx` renders `App` in `StrictMode`. `App.tsx` is the composition root: it owns the render
pipeline (measuring the viewport, computing the visible window, rendering through the session), the
frame scheduler, and zoom/grid/roadmap state, and it wires the concrete adapters (the WASM session
opener and a `fetch` wrapper) into the hooks below. Presentational components in `src/workspace/`
and `src/canvas/` receive only props and callbacks.

```mermaid
flowchart LR
  User["User"] --> App["App.tsx<br/>composition root"]
  App --> Workspace["workspace/<br/>TopBar · Toolbar · PromptBar<br/>RoadmapDrawer · StatusBar"]
  App --> Canvas["canvas/CanvasViewport<br/>probe · rulers · diagram pre"]
  App --> SessionHook["session/use-diagram-session<br/>session lifecycle"]
  App --> GenHook["generation/use-generation<br/>generation UI state"]
  SessionHook --> WasmAdapter["session/wasm-session"]
  WasmAdapter --> WasmPkg["monospace-wasm<br/>package"]
  GenHook --> Client["generation/client"]
  Client --> Validate["generation/validate"]
  Validate -.->|"DiagramSession port"| SessionHook
  Client -->|"POST /api/generate"| Worker["worker/index<br/>routing"]
  Worker --> Handler["worker/handler<br/>validate · rate limit"]
  Handler --> AiClient["worker/ai-client<br/>one upstream fetch"]
  AiClient --> Upstream["AI provider"]
  Worker --> Assets["dist assets<br/>ASSETS binding"]
  Client -.-> Shared["shared/generate-contract"]
  Handler -.-> Shared
```

## Module dependencies

Arrows point from a module to what it imports. Dashed arrows are type-only edges. Two boundaries are
enforced by lint and tests: only `session/wasm-session.ts` may import the `MonospaceSession` value
(package types flow through the port re-exports in `session/diagram-session.ts`), and the pure
modules (`canvas/geometry.ts`, `canvas/rulers.ts`, `generation/candidate.ts`,
`generation/diagnostics.ts`) use no DOM, network, React or session runtime — `candidate.ts` imports
nothing and `diagnostics.ts` imports only `candidate.ts`. No module under `src/generation/` imports
the WASM adapter or the package; concrete defaults exist only in `App.tsx`.

```mermaid
flowchart TD
  Main["src/main.tsx"] --> App["src/App.tsx"]
  Main --> IndexCss["src/index.css<br/>@import cascade"]

  subgraph ClientUI["Client UI"]
    App --> Config["src/config.ts"]
    App --> Drawing["src/drawing.ts"]
    App --> Workspace["src/workspace/*<br/>TopBar · Toolbar · PromptBar<br/>RoadmapDrawer · StatusBar · tools"]
    App --> Ui["src/ui/*<br/>media · clipboard<br/>use-timed-feedback"]
    App --> CanvasViewport["src/canvas/CanvasViewport.tsx"]
    Workspace -.-> Config
    PromptBar["workspace/PromptBar"] -.-> Shared["shared/generate-contract.ts"]
  end

  subgraph CanvasPure["Canvas (pure core + DOM edge)"]
    Geometry["canvas/geometry.ts<br/>window math · cellAtPoint"]
    Rulers["canvas/rulers.ts"]
    Measure["canvas/measure.ts<br/>DOM measurement"]
    CompleteText["canvas/complete-text.ts"]
    Geometry -.-> Port
    Measure -.-> Geometry
    CompleteText -.-> Geometry
    CompleteText -.-> Port
    CanvasViewport --> Geometry
    CanvasViewport -.-> Rulers
    CanvasViewport -.-> Port
    App --> Geometry
    App --> Rulers
    App --> Measure
    App --> CompleteText
  end

  subgraph Generation["Generation (src/generation/)"]
    Candidate["candidate.ts<br/>pure cleanup"]
    Diagnostics["diagnostics.ts<br/>pure checks"]
    Validate["validate.ts<br/>proof render over port"]
    Client["client.ts<br/>fetch + one repair round"]
    GenHook["use-generation.ts<br/>reducer hook"]
    Diagnostics --> Candidate
    Validate --> Candidate
    Validate --> Diagnostics
    Validate -.-> Geometry
    Validate -.-> Port
    Client --> Candidate
    Client --> Validate
    Client -.-> Port
    Client -.-> Shared
    GenHook --> Client
    GenHook -.-> Port
    GenHook -.-> Shared
    App --> GenHook
  end

  subgraph Session["Session port + adapter"]
    Port["session/diagram-session.ts<br/>DiagramSession · OpenSession"]
    Adapter["session/wasm-session.ts<br/>single value import"]
    SessionHook["session/use-diagram-session.ts<br/>latest-ref lifecycle"]
    Port -.-> WasmPkg["monospace-wasm package"]
    Adapter --> WasmPkg
    Adapter -.-> Port
    SessionHook --> Port
    App --> SessionHook
    App --> Adapter
  end

  subgraph Worker["Worker (worker/)"]
    WorkerIndex["worker/index.ts<br/>routing"]
    Handler["worker/handler.ts"]
    AiClient["worker/ai-client.ts"]
    WorkerPrompt["worker/prompt.ts<br/>system prompt · messages"]
    WorkerConfig["worker/config.ts<br/>Env · AI config · limits"]
    Schema["worker/description-schema.ts"]
    WorkerIndex --> Handler
    Handler --> AiClient
    Handler --> WorkerConfig
    Handler -.-> Shared
    AiClient --> WorkerPrompt
    AiClient --> WorkerConfig
    AiClient --> Schema
    AiClient -.-> Shared
  end

  Client -->|"POST /api/generate"| WorkerIndex
```

## State ownership

| State                                           | Owner                                  | Notes                                                                                    |
| ----------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| Document, history, footprint                    | `DiagramSession` (WASM)                | Single source of truth; React keeps only view mirrors derived from session results.      |
| Visible window and picture                      | `App` outcome state                    | Derived by the render pipeline through the session hook's render callback.               |
| Session lifecycle                               | `useDiagramSession`                    | Latest-ref callbacks; render-before-assign, atomic replace, exactly one free.            |
| Generation UI (spinner, error, telemetry badge) | `useGeneration` reducer                | Prompt text is ordinary form state beside the reducer.                                   |
| Prompt text                                     | `useGeneration` (`useState`)           | Beside the reducer, not part of it.                                                      |
| Zoom, grid, roadmap drawer                      | `App`                                  | View state only.                                                                         |
| Share/copy feedback ("copied" for 2 s)          | `ui/use-timed-feedback`                | One timer-plus-reset pattern for all timed feedback.                                     |
| Styles                                          | `src/styles/*.css` via `src/index.css` | Import order is the cascade order; future feature styles import before `responsive.css`. |

## Session lifecycle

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

`useGeneration` owns the submit flow but not session adoption: `App` (through the session hook)
renders and adopts sessions. The adoption funnel inside the hook is internal — when the replacement
callback returns `false` it has already freed the candidate, so the hook records no telemetry, keeps
the previous badge and sets no generation error (the render failure already surfaced through the
render outcome). Unmounting during a flight frees a late successful candidate exactly once and
dispatches nothing afterwards, using only the injected `isMounted` guard from the session hook.

```mermaid
sequenceDiagram
  actor User
  participant Bar as PromptBar
  participant Hook as useGeneration
  participant Client as generation/client
  participant Worker as Worker /api/generate
  participant Validate as generation/validate
  participant Session as DiagramSession (port)

  User ->> Bar: edit prompt, submit
  Bar ->> Hook: submit(event)
  alt empty or whitespace prompt
    Hook-->>Bar: failed(length error from shared contract)
  else in flight guard passes
    Hook->>Hook: dispatch started (keep badge, clear error)
    Hook->>Client: generateFromPrompt(prompt, deps)
    Client->>Worker: POST { prompt }
    Worker-->>Client: candidate + telemetry
    Client->>Validate: validateCandidate(candidate, openSession)
    Validate->>Session: open + proof render (bounded window)
    alt validation refused
      Client->>Worker: POST { prompt, repair }
      Worker-->>Client: repaired candidate + telemetry
      Client->>Validate: validate again
      Validate->>Session: open + proof render
    end
    alt success and still mounted
      Client-->>Hook: success(session, telemetry)
      Hook->>Session: replaceSession(session) via funnel
      alt adopted
        Hook->>Hook: dispatch cleared, then succeeded(telemetry)
      else refused
        Hook->>Hook: candidate already freed; badge kept, no generation error
      end
    else error outcome
      Client-->>Hook: error(string)
      Hook->>Hook: dispatch failed (badge kept)
    end
    alt unmounted while in flight
      Hook->>Session: freeDiagramSession(candidate) once, no dispatch
    end
  end
```

## Worker request flow

`worker/index.ts` routes `/api/health` (GET only), delegates `/api/generate` to the handler, answers
404 JSON for other `/api/*` paths and falls back to assets. The handler validates in a fixed order
(method, JSON body, prompt, repair), then applies the 10-per-minute rate limit keyed by connecting
IP and the provider-configuration check. The AI client makes exactly one upstream call per request,
with the 30-second abort timeout, reasoning-effort payload rule, latency/telemetry measurement and
error mapping (504 on timeout, 502 otherwise) preserved from the original monolith.

```mermaid
flowchart TD
  Request["Request"] --> Routing{"worker/index routing"}
  Routing -->|"GET /api/health"| Health["200 { ok: true }"]
  Routing -->|"non-GET health"| MethodNA["405 + Allow"]
  Routing -->|"/api/generate"| Handler["handler: validate<br/>method → JSON → prompt → repair"]
  Routing -->|"other /api/*"| NotFound["404 JSON"]
  Routing -->|"else"| Assets["env.ASSETS.fetch"]
  Handler --> Rate{"rate limit<br/>10/min per IP"}
  Rate -->|"exceeded"| Limited["429"]
  Rate --> Configured{"AI configured?"}
  Configured -->|"no"| BadConfig["502 not configured"]
  Configured -->|"yes"| Client["ai-client: one fetch<br/>30 s timeout · telemetry"]
  Client -->|"ok"| Success["200 candidate + telemetry"]
  Client -->|"timeout"| Timeout["504"]
  Client -->|"other failures"| UpstreamError["502"]
```

## Testing seams

Tests never need to mock the `monospace-wasm` package module except the acceptance tests that verify
the real package itself (spec `0003` exception). `App` accepts an optional `openSession` prop
(default: the WASM adapter) documented as a test seam, validation and the client receive
`openSession` and `fetchFn` as required dependencies, and `src/test/support/fake-session.ts`
provides a faithful `FakeSession` over the `DiagramSession` port (records render calls and commands,
counts describes/frees, refuses every call after `free`). Shared generation fixtures live once in
`src/test/support/generation-fixtures.ts`. A boundary test in `src/session/` asserts that no
non-test source file imports the package outside the port/adapter pair, and ESLint enforces the same
boundary plus the pure-module rules.
