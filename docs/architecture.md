# Architecture

Monospace Studio is a browser app (React 19 + Vite + TypeScript) whose document lives inside a
WebAssembly session from the `monospace-wasm` package, plus a Cloudflare Worker that serves the
built assets and a same-origin generation API (`/api/*`). The client and the Worker share one
generation contract from `shared/`. This document describes the internal layout produced by the
refactors in specs `0010` (source layout) and `0011` (generation modules and hook), updated for Wave
2 (specs `0026`–`0033`), v7 (`0034`–`0035` and `#95` follow-ups), and Wave 3 (`0036`–`0040`).
Behavior is specified by specs `0006` (generation, amended by `0032`), `0009` (viewport window,
extended by `0030` and `0031`), `0021` (keyboard shortcuts, amended by `0036`, `0037`, and `0040`),
`0025` (manual creation, amended by `0037` and `0038`), `0027` (draft autosave), `0029` (generation
mutation guard), `0030` (negative-coordinate bounds), `0031` (auto-scroll after generation), `0033`
(connector endpoint editor, amended by `0038`), `0036` (resize), `0037` (add/rotate line), `0038`
(attach/retarget connector endpoints), `0039` (endpoint position/offset/standoff/reset), and `0040`
(Z-order controls). The quality gate in `CONTRIBUTING.md` is the only definition of green.

## Runtime composition

`src/main.tsx` renders `App` in `StrictMode`. `App.tsx` is the composition root: it owns the render
pipeline (measuring the viewport, computing the visible window, rendering through the session), the
frame scheduler, startup draft/`#d=` resolution, the central generation mutation gate, zoom/grid/
roadmap state, and wiring of the concrete adapters (the WASM session opener and a `fetch` wrapper)
into the hooks below. Presentational components in `src/workspace/` and `src/canvas/` receive only
props and callbacks. With no `#d=` link, the initial session opens the autosaved `localStorage`
draft (or the empty description when there is none or it cannot open); with a `#d=` link, the
initial session starts empty while the link decodes asynchronously and is adopted by replacement,
and an invalid link falls back to the draft by replacement.

```mermaid
flowchart LR
  User["User"] --> App["App.tsx<br/>composition root"]
  App --> Workspace["workspace/<br/>TopBar · Toolbar · PromptBar<br/>ConnectorEndpointEditor · RoadmapDrawer · StatusBar"]
  App --> Canvas["canvas/CanvasViewport<br/>probe · rulers · diagram pre"]
  App --> Storage["session/diagram-storage<br/>localStorage draft"]
  App --> Editing["editing/<br/>create-shape · resize-shape<br/>z-order · connector-commands<br/>connector-endpoint"]
  Editing -.-> Session["DiagramSession port"]
  App --> SessionHook["session/use-diagram-session<br/>session lifecycle"]
  App --> GenHook["generation/use-generation<br/>generation UI state"]
  SessionHook --> WasmAdapter["session/wasm-session"]
  WasmAdapter --> WasmPkg["monospace-wasm<br/>package"]
  GenHook --> Client["generation/client"]
  Client --> Validate["generation/validate"]
  Validate -.->|"DiagramSession port"| SessionHook
  Client -->|"POST /api/generate"| Worker["worker/index<br/>routing"]
  Worker --> Handler["worker/handler<br/>validate · profile · rate limit"]
  Handler --> AiClient["worker/ai-client<br/>one upstream fetch"]
  Handler --> WorkerConfig["worker/config<br/>profile table · AI_DEFAULT_PROFILE"]
  AiClient --> Upstream["AI provider"]
  Worker --> Assets["dist assets<br/>ASSETS binding"]
  Client -.-> Shared["shared/generate-contract"]
  Handler -.-> Shared
```

## Module dependencies

Arrows point from a module to what it imports. Dashed arrows are type-only edges. Two boundaries are
enforced by lint and tests: only `session/wasm-session.ts` may import the `MonospaceSession` value
(package types flow through the port re-exports in `session/diagram-session.ts`, including
`DescriptionLineShape` and `Delta`), and the pure modules listed in `PURE_MODULES`
(`eslint.config.ts` — `canvas/complete-text.ts`, `canvas/geometry.ts`, `canvas/rulers.ts`,
`canvas/selection.ts`, `editing/connector-commands.ts`, `editing/connector-endpoint.ts`,
`editing/create-shape.ts`, `editing/resize-shape.ts`, `editing/z-order.ts`,
`generation/auto-scroll.ts`, `generation/candidate.ts`, `generation/diagnostics.ts`,
`share/url-codec.ts`, `workspace/connector-endpoint-options.ts`) use no DOM, network, React or
session runtime — `candidate.ts` imports nothing and `diagnostics.ts` imports only `candidate.ts`.
No module under `src/generation/` imports the WASM adapter or the package; concrete defaults exist
only in `App.tsx`.

```mermaid
flowchart TD
  Main["src/main.tsx"] --> App["src/App.tsx"]
  Main --> IndexCss["src/index.css<br/>@import cascade"]

  subgraph ClientUI["Client UI"]
    App --> Config["src/config.ts"]
    App --> Workspace["src/workspace/*<br/>TopBar · Toolbar · PromptBar<br/>ConnectorEndpointEditor · RoadmapDrawer · StatusBar · tools"]
    App --> Ui["src/ui/*<br/>media · clipboard<br/>use-timed-feedback"]
    App --> CanvasViewport["src/canvas/CanvasViewport.tsx"]
    App --> Storage["src/session/diagram-storage.ts<br/>localStorage draft"]
    App --> CreateShape["src/editing/create-shape.ts<br/>box · centered line · connector · duplicate"]
    App --> ResizeShape["src/editing/resize-shape.ts<br/>eligibility · Shift+Arrow · resize cmd"]
    App --> ZOrder["src/editing/z-order.ts<br/>PageUp/PageDown/Home/End · Z-order cmd"]
    App --> ConnectorCommands["src/editing/connector-commands.ts<br/>single + detach/hang dispatcher"]
    CreateShape -.-> Port
    ResizeShape -.-> Port
    ZOrder -.-> Port
    ConnectorCommands --> ConnectorEndpoint["src/editing/connector-endpoint.ts<br/>endpoint domain · command builders"]
    App --> ConnectorEndpoint
    ConnectorOptions["src/workspace/connector-endpoint-options.ts<br/>labels · summaries · tip options"] --> ConnectorEndpoint
    ConnectorEditor["workspace/ConnectorEndpointEditor"] --> ConnectorOptions
    ConnectorEditor --> ConnectorEndpoint
    Workspace -.-> Config
    Workspace -.-> ConnectorEndpoint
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
    AutoScroll["auto-scroll.ts<br/>minimal target origin"]
    Apply["apply.ts<br/>undoable candidate import"]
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
    App --> AutoScroll
    App --> Apply
  end

  subgraph Session["Session port + adapter"]
    Port["session/diagram-session.ts<br/>DiagramSession · OpenSession · DescriptionLineShape · Delta"]
    Adapter["session/wasm-session.ts<br/>single value import"]
    SessionHook["session/use-diagram-session.ts<br/>latest-ref lifecycle"]
    Port -.-> WasmPkg["monospace-wasm package"]
    Adapter --> WasmPkg
    Adapter -.-> Port
    SessionHook --> Port
    Storage -.-> Port
    App --> SessionHook
    App --> Adapter
  end

  subgraph Worker["Worker (worker/)"]
    WorkerIndex["worker/index.ts<br/>routing"]
    Handler["worker/handler.ts"]
    AiClient["worker/ai-client.ts"]
    WorkerPrompt["worker/prompt.ts<br/>system prompt · messages"]
    WorkerConfig["worker/config.ts<br/>Env · profile table · AI_DEFAULT_PROFILE"]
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

| State                                           | Owner                                                 | Notes                                                                                            |
| ----------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Document, history, footprint                    | `DiagramSession` (WASM)                               | Single source of truth; React keeps only view mirrors derived from session results.              |
| Visible window and picture                      | `App` outcome state                                   | Derived by the render pipeline through the session hook's render callback.                       |
| Session lifecycle                               | `useDiagramSession`                                   | Latest-ref callbacks; render-before-assign, atomic replace, exactly one free.                    |
| Startup source (empty, draft, `#d=` link)       | `App` + `session/diagram-storage`                     | `#d=` link first; otherwise restore autosaved draft; otherwise start empty (0026/0027).          |
| Autosaved draft                                 | `session/diagram-storage` (`localStorage`)            | Written after recorded session changes; invalid drafts are removed silently.                     |
| Generation mutation lock                        | `App` ref + state                                     | Spec 0029 gate blocks same-tick events synchronously and drives native `disabled` props.         |
| Generation profile                              | `App` (`generationProfile`)                           | Prompt-bar selection captured at submit and reused for its repair round; not persisted.          |
| Generation UI (spinner, error, telemetry badge) | `useGeneration` reducer                               | Prompt text is ordinary form state beside the reducer.                                           |
| Prompt text                                     | `useGeneration` (`useState`)                          | Beside the reducer, not part of it.                                                              |
| Connector editor drafts                         | `ConnectorEndpointEditor` local state                 | Glyph draft resets per connector/terminal scope; no persistence across selections.               |
| Generation mode and starter reset               | `App` (`generationMode` + `starterReplacePendingRef`) | Starter chips switch a non-empty canvas to `Replace` once and reset back to `Modify` on success. |
| Active canvas pick modes                        | `App` (`addConnectorMode`, `endpointPick`)            | Mutually exclusive; cleared on Escape, selection/shape change, generation, or session replace.   |
| Zoom, grid, roadmap drawer                      | `App`                                                 | View state only.                                                                                 |
| Share/copy feedback ("copied" for 2 s)          | `ui/use-timed-feedback`                               | One timer-plus-reset pattern for all timed feedback.                                             |
| Styles                                          | `src/styles/*.css` via `src/index.css`                | Import order is the cascade order; future feature styles import before `responsive.css`.         |

## Startup, autosave and session lifecycle

With no `#d=` link, `App` passes the autosaved draft from `diagram-storage.ts` (spec 0027) as the
`initial` session to `useDiagramSession`, so it opens before the first paint; if the draft cannot be
opened or rendered it is removed silently and the empty description from spec 0026 opens as the
silent fallback. With a `#d=` link, the initial session is `EMPTY_DESCRIPTION` and the link decodes
asynchronously (spec 0024): a valid link is adopted by replacement without persisting, while an
invalid link reports an alert and then falls back to the valid saved draft by replacement (or stays
empty). There is no built-in startup drawing: `src/drawing.ts` remains only a test sample. Every
accepted recorded edit, generation adoption or New diagram updates the draft through
`writeDiagramDraft` (including New, which saves the new empty description so a reload does not
resurrect an older draft), so a reload restores the latest picture.

During generation, `App` owns the spec 0029 mutation lock: `useGeneration` calls a synchronous
`onFlightChange` callback, `mutationsLockedRef` rejects same-tick events before React renders, and
the `mutationsLocked` state sets native `disabled` on every mutating control, including the
connector editor. All editing commands pass through `runUserMutation`, which checks that ref first.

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
renders and adopts sessions. The prompt bar's **Profile** select stores one of the fixed keys
(`luna-medium` default, `luna-low`, `mini-low`) in `App`; the key is captured at submit, sent on the
initial and repair bodies, and never accompanied by a model id or effort. The Worker owns the
profile table in `worker/config.ts`, validates the key before rate limiting or any upstream call,
and resolves the model id and reasoning effort server-side (`reasoning_effort` only for the OpenAI
host; non-OpenAI hosts omit it). The success response telemetry carries the resolved `profile` and
`effort` beside upstream `model`, `latencyMs` and `tokensPerSec`; the client rejects malformed
telemetry through the existing invalid-response path. The adoption funnel inside the hook is
internal — when the replacement callback returns `false` it has already freed the candidate, so the
hook records no telemetry, keeps the previous badge and sets no generation error (the render failure
already surfaced through the render outcome). Unmounting during a flight frees a late successful
candidate exactly once and dispatches nothing afterwards, using only the injected `isMounted` guard
from the session hook. After a successful adoption, `App` picks the minimal auto-scroll target from
`generation/auto-scroll.ts` (spec 0031), resets `generationMode` back to `"modify"` when
`starterReplacePendingRef` marks a one-shot starter chip `Replace` (preserving manual `Replace`
selections), and persists the draft; recorded edits clear the telemetry badge and `#d=` hash.

```mermaid
sequenceDiagram
  actor User
  participant Bar as PromptBar
  participant Hook as useGeneration
  participant Client as generation/client
  participant Worker as Worker /api/generate
  participant Validate as generation/validate
  participant Session as DiagramSession (port)

  User ->> Bar: choose Profile, edit prompt, submit
  Bar ->> Hook: submit(event, {profile})
  alt empty or whitespace prompt
    Hook-->>Bar: failed(length error from shared contract)
  else in flight guard passes
    Hook->>App: onFlightChange(true) locks mutations (spec 0029)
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
      Hook->>App: applyCandidate via funnel; auto-scroll target (0031)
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
    Hook->>App: onFlightChange(false) unlocks mutations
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
lines. The endpoint domain lives in `editing/connector-endpoint.ts`: endpoint kind, attachable
target eligibility (`isAttachableTargetShape` for `box` and `line`), default attach anchors
(`defaultAttachAnchor`), attached offset/standoff/reset helpers (`endpointOffset`, `endpointOut`,
`canResetEndpoint`), single-grapheme validation (`Intl.Segmenter` with `Array.from` fallback) and
the exact command builders. `workspace/connector-endpoint-options.ts` imports that module and holds
only what the editor draws: anchor and exit options, the endpoint summary line and the tip options,
including the selected disabled fallback for an unknown symbol style. The direction is
`workspace -> editing`, never the reverse. Local state in the editor holds only the custom-glyph
draft, scoped by connector id and current terminal keys so selection and Undo/Redo resynchronize it
without an effect.

For free endpoints, the editor exposes an exit select, 4-way position buttons (`←`/`↑`/`→`/`↓`,
`moveEndpoint`), and an **Attach** button that enters canvas endpoint pick mode (`endpointPick` in
`App.tsx`, mutually exclusive with `addConnectorMode`). Clicking a `box` or `line` on the canvas
dispatches a single `hang` command using `defaultAttachAnchor`. For attached endpoints, the editor
exposes an anchor select, 4-way offset controls, `Out −`/`Out +` standoff controls, **Reset**
(`resetEndpoint` when offset or `out` is non-zero), **Make free point** (`detachEndpoint`), and
**Change target** (entering `"retarget"` pick mode when at least one other attachable target exists;
clicking another `box` or `line` runs the 2-step `runConnectorAnchorChange` with undo rollback on
`hang` failure).

Every connector mutation goes through `editing/connector-commands.ts` and the spec 0029 gate.
`runConnectorCommand` performs one command and settles through
`settleRecordedStep(session, touched, "keep")`; a `null` return is a silent snap-back, and a throw
shows the alert without changing state. `runConnectorAnchorChange` performs the compound
`detachEndpoint` then `hang` to the target shape id (two undo steps); if `hang` returns `null` or
throws it attempts `session.undo()` and calls `App`'s resync render so React mirrors the restored
session, including `canUndo()` / `canRedo()`, without clearing the badge or hash as a successful
edit would. Accepted edits preserve origin/scroll and selection, persist the draft, clear the
generation badge and `#d=` hash, and repaint Undo/Redo availability. Anchor/exit changes, free-point
moves, attached offset/standoff/reset commands, tip selects (arm, seven symbol styles, custom glyph)
and Swap ends (`invertTerminals`) all follow this path; mobile styles move the editor into the
horizontal tool rail.

## Editing helpers and keyboard shortcuts

Wave 3 completes toolbar and keyboard parity across `monospace-editing` commands:

- `src/editing/create-shape.ts` adds `buildCenteredLine` (length-5 vertical light line centered in
  the current window within signed 16-bit bounds) alongside `buildCenteredBox`, `buildAnchoredBox`
  (reading the live selected shape via `findShape(session, selectedShapeId)` in `App.tsx`),
  `buildAttachedConnector`, `canDuplicateShape`, and `buildDuplicateShape`.
- `src/editing/resize-shape.ts` provides `canResizeShape`, `lineResizeDelta`, `resizeDeltaForKey`,
  and `buildResizeCommand` backing contextual `W−`/`W+`/`H−`/`H+` (box) and `Len−`/`Len+` (line)
  controls in `Toolbar.tsx` plus `Shift+Arrow` shortcuts.
- `src/editing/z-order.ts` provides `ZOrderAction`, `zOrderActionForKey`, and `buildZOrderCommand`
  backing **Bring forward**, **Send backward**, **Bring to front**, and **Send to back** toolbar
  buttons and `PageUp`/`PageDown`/`Home`/`End` shortcuts.
- **Rotate line** (`Toolbar.tsx` + `R` shortcut in `src/shortcuts.ts` and `App.tsx`) dispatches
  `rotateLine` for a selected `line`.
- `handleGlobalKeyDown` in `App.tsx` enforces spec `0021`/`0029` guards (`isEditableTarget`,
  `runUserMutation()`, `roadmapBlocksCanvas`, `pickModeActive`, and `isInteractiveControlTarget` for
  `Enter`) and handles `Escape` in strict precedence: `newDiagramModalOpen` modal -> text edit
  dialog (`editingShapeId`) -> `addConnectorMode` -> `activeEndpointPick` -> `roadmapOpen` drawer ->
  `selectedShapeId` deselection.

```mermaid
flowchart TD
  Editor["ConnectorEndpointEditor<br/>anchors · exits · tips · glyph · swap"] --> Dispatcher["editing/connector-commands<br/>runConnectorCommand / runConnectorAnchorChange"]
  Dispatcher --> Gate{"runUserMutation<br/>(0029 gate)"}
  Gate -->|"locked"| Noop["no command"]
  Gate -->|"open"| Perform["DiagramSession.perform"]
  Perform -->|"null"| SnapBack["silent snap-back render"]
  Perform -->|"throw"| Alert["visible role=alert"]
  Perform -->|"recorded"| Settle["settleRecordedStep(..., \"keep\")<br/>render · persist · clear badge + hash"]
  Perform -->|"compound hang fails"| Rollback["session.undo() + resync actual state<br/>without clearing badge/hash"]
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

The structural baseline now records six over-budget functions and `App.tsx`'s fan-out and hook
counts, and no layer inversion: `collectDiagnostics` (15) and `handleGenerate` (16) left it after
their decomposition, and `editing/connector-endpoint.ts` removed the only inversion. Each later
refactor that removes one lowers the baseline in the same change; leaving it stale is a failure, not
a mercy. The CRAP baseline keeps the three `App.tsx` entries that remain above 30.

`CRAP` (`CC^2 * (1 - coverage)^3 + CC`) answers what complexity alone cannot: a complex function
whose tests pass but never enter its worst branches. `npm run check:crap` writes V8 coverage and
runs `tools/checks/crap.mjs`, whose ratchet lives in `tools/crap-baseline.json` with a ceiling of 30
and two points of hysteresis for platform noise. It is not a gate step, because coverage adds 3.7 s
to 8.2 s to the test step; `.github/workflows/crap.yml` runs it on every pull request.

Mutation sampling closes the last gap, between "this line ran" and "a test would notice it is
wrong". `stryker.config.mjs` mutates only quick pure modules by default (`editing/z-order.ts`,
`worker/config.ts`); `tools/checks/mutation-sample.mjs` narrows that to the lines a pull request
changed (`--base <ref>`) or to one `file:start-end` block such as a function in `App.tsx`, samples
them deterministically, and reports a Wilson 95% interval with a `GO` / `NO-GO` / `INCONCLUSIVE`
verdict. `.github/workflows/mutation.yml` runs it advisory against the pull request's base commit,
so it never blocks a merge while the floors are calibrated.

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
counts describes/frees, refuses every call after `free`). Shared generation fixtures live once in
`src/test/support/generation-fixtures.ts`. Connector dispatcher tests combine the real wasm session
for endpoint semantics and `FakeSession` for null/throw/rollback/lock cases; the mutation-guard
suite covers spec 0029; negative-coordinate and auto-scroll tests use `FakeSession` for controlled
footprints and windows. A boundary test in `src/session/` asserts that no non-test source file
imports the package outside the port/adapter pair, and ESLint enforces the same boundary plus the
pure-module rules.
