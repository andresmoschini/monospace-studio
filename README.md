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
rulers and scrolling. Accepted generations auto-scroll minimally to reveal the new drawing. Use the
toolbar and keyboard shortcuts (`Arrow`, `Shift+Arrow`, `R`, `PageUp`/`PageDown`/`Home`/`End`,
`Enter`, `Delete`/`Backspace`, `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` / `Ctrl+Y`, `Escape`) to add boxes,
lines, and connectors; select, move, resize, rotate lines, reorder Z-layers, duplicate, edit box
text, change stroke, clear, and delete shapes; and edit connector endpoints (attach or retarget on
the canvas, pick anchors and exit directions, move free points, adjust offsets and standoffs, reset
endpoints, customize terminal tips/glyphs, and swap ends).

Prompt generation opens the AI modal from `File → New from AI` (Create / Replace) or the floating
`Ask AI` pill (Modify when shapes exist, Create / Replace when empty). It sends the written prompt
and the selected **Profile** key (`luna-medium`, `luna-low` or `mini-low`) to `POST /api/generate`.
The Worker enforces the profile table and never accepts a model id or effort from the client. While
a generation is in flight, every mutating control is locked; a successful generation closes the
modal and shows a `Generated with <profile> (<X.Xs>)` toast.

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

- Browser-native diagram rendering and editing via monospace-wasm, with empty-canvas startup,
  automatic local autosave, and draft recovery.
- Prompt-based diagram generation and iterative editing (Modify, Add, and Replace modes) with
  starter prompt chips, server-enforced profiles (Luna · medium, Luna · low, Mini · low), and
  telemetry.
- Full manual editing across the editing commands: add boxes, lines, and connectors; select,
  highlight, move, resize, rotate lines, duplicate, edit box text, change stroke, reorder Z-layers,
  clear, and delete — all with Undo/Redo.
- Connector endpoint editing: attach free ends or retarget attached ends on boxes and lines, pick
  anchors and exit directions, adjust endpoint positions, offsets, and standoffs, reset endpoints,
  customize terminal tips/glyphs, and swap ends.
- Keyboard shortcuts for editing and history (Arrow move, Shift+Arrow resize, R rotate line,
  PageUp/PageDown/Home/End layers, Enter edit text, Delete/Backspace, Ctrl/Cmd+Z undo,
  Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape).
- Negative-coordinate canvas rendering and scrolling with minimal auto-scroll after accepted
  generations.
- Copy diagrams as Markdown fenced code blocks, share compressed URL links (#d=), and open or save
  JSON and plain-text files.

### Next

Planned next, not yet available:

- Drag shapes to move them directly on the canvas (#39).
- Drag handles to resize boxes and lines (#40).
- Drag connector endpoints to attach, retarget, or adjust offsets on the canvas.
- Keyboard ergonomics and terminal parity (Tab/Shift+Tab selection cycling, single-key shortcuts for
  duplicate and swap, and an in-app shortcut cheat sheet).
- Canvas UX polish (pan by dragging and alignment helpers).

### Later

Longer-term goals:

- Multi-selection and batch actions (move, delete, align, and group shapes).
- Richer diagram primitives (box fills, standalone text labels, and custom connector waypoints —
  requires monospace core extensions).
- Export diagrams as SVG and PNG images.
- Generation latency measurement and Worker resilience improvements (#21).
- Cloud diagram library and real-time collaboration.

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
