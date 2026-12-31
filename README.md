# Monospace Studio

Monospace Studio brings the [monospace](https://github.com/andresmoschini/monospace) project to the
browser: it is a Vite, React and TypeScript app that draws, edits, generates and shares plain-text
ASCII/Unicode diagrams on the page.

Rendering and editing run through the `monospace-wasm` WebAssembly renderer (installed from its
GitHub Release tarball, see spec 0002). Renovate cannot bump a Release tarball URL, so upgrading
that package is manual: run the install command in spec 0002 with the new version's tarball.

A fresh visit starts with an empty diagram. The workspace restores an autosaved draft from browser
`localStorage` after a reload, opens a shared `#d=v1.<payload>` diagram when that hash is present,
and otherwise starts empty. Edits autosave back to `localStorage`, so a reload or accidental tab
close recovers the last draft; `New` clears the canvas in one undoable step and shows a
`Canvas cleared` toast.

The canvas renders the visible window of the diagram, including negative coordinates with signed
rulers. Pan with the wheel, `Space` + drag, or middle-button drag. The camera adjusts to reveal
accepted generations.

Use the Box, Line, and Connector tools to draw directly on the canvas. In Select, hover over a shape
to see its outline, or select it to see a floating summary. Drag a box by its border or interior to
move it. A selected box has four corner resize handles, plus side handles on sides at least 48
pixels long on screen. Drag a line endpoint to resize or reorient it. Connector terminals are
labeled **From** and **To**. Drag a terminal to attach it or change its target; nearby anchors and
the snapped shape are highlighted, and invalid drops explain what went wrong. The connector editor
also lets you adjust offsets, standoffs, exit directions, and tips.

With the canvas focused, `Tab` and `Shift+Tab` cycle through shapes. Use `Esc` to dismiss each
active layer, then leave canvas focus and resume normal Tab navigation. Other shortcuts include:

- **Edit:** `V`/`B`/`L`/`C` switch tools, arrows move, `Shift` + arrows resize, `R` rotates a line,
  and `Delete`/`Backspace` deletes. `Enter` edits selected box text or places a default shape with
  the Box or Line tool. `Ctrl/Cmd+D` duplicates and `X` swaps the ends of a selected connector.
- **Layers and history:** `]`/`[` move a shape forward/backward, and adding `Shift` sends it to the
  front/back (`PageUp`/`PageDown`/`Home`/`End` also work). `Ctrl/Cmd+Z` undoes and
  `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` redoes.
- **View and workspace:** `+`/`-` zoom, `0` resets zoom to 100%, `F` centers the view, `G` toggles
  Grid & Rulers, `Ctrl/Cmd+J` opens the AI prompt, and `Ctrl/Cmd+Shift+M` copies as Markdown.

Prompt generation opens the AI modal from `File → New from AI` (Create / Replace) or the floating
`Ask AI` pill (Modify when shapes exist, Create / Replace when empty). It sends the written prompt
and the selected **Profile** key (`luna-medium`, `luna-low` or `mini-low`) to `POST /api/generate`.
The Worker enforces the profile table and never accepts a model id or effort from the client. While
a generation is in flight, every mutating control is locked; a successful generation closes the
modal and shows a `Generated with <profile> (<X.Xs>)` toast. The left sidebar keeps `File` in four
compact rows and `Tools` in a 2x2 grid; the brand links to the parent **Monospace** project, and
About & Roadmap leads with the Monospace repository and a single `View on GitHub` button.

## Live URLs

Deployed automatically from `main` on Cloudflare Workers (with branch previews for pull requests via
`wrangler preview`):

| URL / Path                                                                                                                         | Method | Response                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------- |
| [`https://monospace-studio.andresmoschini.workers.dev/`](https://monospace-studio.andresmoschini.workers.dev/)                     | `GET`  | The built web app (`dist/`)                                      |
| [`https://monospace-studio.andresmoschini.workers.dev/api/health`](https://monospace-studio.andresmoschini.workers.dev/api/health) | `GET`  | Health check (`200` `{"ok": true}`; other methods return `405`)  |
| `/api`, `/api/*` (unknown routes)                                                                                                  | Any    | JSON `404` `{"error": "Not found"}` instead of client HTML       |
| `/api/generate`                                                                                                                    | `POST` | Generates a diagram candidate from a prompt; see specs 0006/0032 |

## Roadmap

Monospace Studio belongs to the monospace project, whose stages run in order:

1. core — the foundation that every later stage builds on
2. CLI — the command-line tools
3. terminal editor — editing in a terminal
4. WebAssembly — the renderer compiled for the browser
5. web app — Monospace Studio is the beginning of this stage

Follow the project in the
[monospace repository on GitHub](https://github.com/andresmoschini/monospace).

### Now

- Browser-native diagram rendering and direct editing via monospace-wasm: empty-canvas startup,
  autosave, free pan and cursor-centered zoom, synchronized rulers and grid, and direct drag create,
  move, resize, and connect with anchor hover preview and auto-orienting lines, all with Undo/Redo.
- AI generation and editing: unified Ask AI and New from AI modal with Create, Replace, Modify, and
  Add below modes, contextual examples, and server-enforced profiles.
- Fine controls and styling: compact sidebar, stroke selection, box text editing, Z-order controls,
  connector endpoint tuning with tabs and swap, duplicate, and delete.
- Export, share, and shortcuts: Copy as Markdown, compressed #d= URLs, JSON and plain-text
  import/export, and keyboard shortcuts.

### Next

Planned next, not yet available:

- Direct-canvas and keyboard polish: 8 box resize handles with semantic cursors, richer connector
  snap and offset feedback, Tab cycling, and shortcut parity.
- Multi-selection and alignment helpers: select, move, delete, and align multiple shapes.
- Text labels on connectors (requires monospace core support).
- Export diagrams as SVG and PNG images.

### Later

Longer-term goals:

- Freehand and direct keyboard-cursor ASCII drawing mode (Professional Write style).
- Multi-language interface (i18n).
- Richer diagram primitives (box fills, standalone text labels, and custom connector waypoints —
  requires monospace core extensions).
- Cloud diagram library, real-time collaboration, and generation latency and resilience
  improvements.

## Run it

Prerequisite: Node, at the version `.nvmrc` names.

```sh
npm run setup      # install the tooling exactly as package-lock.json describes it
npm run dev        # the Vite dev server
npm run dev:worker # the Worker on port 8787; Vite proxies /api to it
```

The Worker serves the built client from `./dist` (see `wrangler.jsonc`), so run `npm run build` once
before `npm run dev:worker` on a clean clone to generate `./dist` for the first time. To enable
`POST /api/generate` locally, copy `.env.example` to `.dev.vars` (gitignored) and supply
`AI_API_KEY`. `AI_DEFAULT_PROFILE` selects the server-side default profile (`luna-medium` by
default; set `mini-low` to roll back default traffic to the previous model/effort), and
`AI_BASE_URL` points at an OpenAI-compatible upstream when it is not OpenAI.

Other commands:

```sh
npm run build   # the production build
npm run typecheck # the TypeScript checks
npm test        # the app tests
npm run fix     # auto-fix what the gate can fix
npm run check   # the whole quality gate; this is what CI runs
```

## Layout

| Path              | What it is                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.html`      | The page shell; loads `src/main.tsx`                                                                                                             |
| `src/`            | React app, workspace components, canvas, generation, editing, session and tests; `src/drawing.ts` is a sample diagram used by tests, not startup |
| `shared/`         | Shared generation contract types between client and Worker                                                                                       |
| `worker/`         | The Cloudflare Worker: routing, generation handler, profile table, AI client and prompt                                                          |
| `wrangler.jsonc`  | Wrangler configuration wiring `dist/` assets to the Worker                                                                                       |
| `specs/`          | Feature specifications and their acceptance criteria                                                                                             |
| `tools/gate.mjs`  | The quality gate: the single definition of green                                                                                                 |
| `tools/lib/`      | Gate helpers (tool resolution, line endings, hooks, tooling state)                                                                               |
| `tools/checks/`   | Checks that need installed tooling: architecture radar, CRAP score and mutation sampling, with their baselines in `tools/*.json`                 |
| `AGENTS.md`       | Instructions for agents working in this repository                                                                                               |
| `CONTRIBUTING.md` | Setup, the gate's steps, dependency policy and the hooks                                                                                         |
