# Monospace Studio

[![Merry Shipmas '26](https://img.shields.io/badge/Merry_Shipmas-%2726-10b981?labelColor=b91c1c)](https://merryshipmas.com/)

Monospace Studio brings the [monospace](https://github.com/andresmoschini/monospace) project to the
browser: it is a Vite, React and TypeScript app that draws, edits, generates and shares plain-text
ASCII/Unicode diagrams on the page.

Rendering and editing run through the `monospace-wasm` WebAssembly renderer (installed from its
GitHub Release tarball, see spec 0002). Renovate cannot bump a Release tarball URL, so upgrading
that package is manual: run the install command in spec 0002 with the new version's tarball.

A fresh visit starts with an empty diagram. The workspace restores an autosaved draft from browser
`localStorage` after a reload, opens a shared `#d=v1.<payload>` diagram when that hash is present,
and otherwise starts empty. Edits autosave back to `localStorage`, so a reload or accidental tab
close recovers the last draft; `New diagram` starts a new empty document.

The canvas renders the visible window of the diagram, including negative coordinates with signed
rulers and scrolling. Accepted generations auto-scroll minimally to reveal the new drawing. Use the
toolbar to move, duplicate, edit or delete shapes, change a shape's stroke, and edit a selected
connector's endpoint anchors, exit directions, terminal tips, custom glyph and swapped ends.

Prompt generation sends the written prompt and the selected **Profile** key (`luna-medium`,
`luna-low` or `mini-low`) to `POST /api/generate`. The Worker enforces the profile table and never
accepts a model id or effort from the client. While a generation is in flight, every mutating
control is locked.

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

- Rendering and editing diagrams in the browser through monospace-wasm.
- Starting a new empty diagram with automatic browser autosave and draft recovery.
- Generating and iteratively editing diagrams from a written prompt through `POST /api/generate`
  with Modify, Add, and Replace modes, starter prompt chips, and Enter-to-submit.
- Choosing a server-enforced generation profile (Luna · medium, Luna · low, Mini · low) and showing
  profile and effort in telemetry.
- Undo and redo a generation or edit.
- Clear the canvas (undo restores it).
- Interactive editing: select, move, add boxes and connectors, duplicate, edit box text, and delete
  shapes, with undo and redo.
- Changing the selected shape's stroke from the toolbar.
- Editing a selected connector's endpoint anchors, exit directions, terminal tips, custom glyph and
  swapped ends.
- Essential keyboard shortcuts (Arrow move, Enter edit text, Delete/Backspace, Ctrl/Cmd+Z undo,
  Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape).
- Highlight the selection on the canvas.
- Negative-coordinate rendering and scrolling, with minimal auto-scroll after an accepted
  generation.
- Copy diagrams as Markdown fenced code blocks and share diagram links via compressed URL hashes.
- Opening and saving JSON and plain-text files.

### Next

Planned next, not yet available:

- Drag shapes to move them (#39).
- Drag shapes to resize them (#40).

### Later

Longer-term goals:

- Remaining editing commands (#41): z-order, rotate line, reset/move endpoint, and more.
- Keyboard parity with the terminal editor.
- Latency measurement improvements (#21).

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
| `AGENTS.md`       | Instructions for agents working in this repository                                                                                               |
| `CONTRIBUTING.md` | Setup, the gate's steps, dependency policy and the hooks                                                                                         |
