# Ship Log (`SHIP-LOG.md`)

Public build history (may be summarized for Wrapped). Log every deployed version that real users can
try. Keep entries factual and concise. Never include raw PII, external links from peer feedback, or
private sponsor tech bugs (Linq, Fetch.ai/Agentverse/ASI:One, Nebius Token Factory, Shelled AI bugs
go only in private `sponsor_feedback`).

Correction (2026-12-15): the render-window dimensions quoted in the v1 entry below describe that
ship. The render window is not a fixed cell size: it covers the canvas space available on screen
(specs 0003, 0007, 0008 and 0009).

## v7 (2026-12-19) — Add box near selection and fresh starter prompts

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **What shipped:** Feedback-driven release on top of Wave 2 (Specs 0034, 0035; PR #94, merge
  `10b071c`):
  - **Add box** places the new `11×3` box one empty row below the selected box, aligned to its left
    edge, and flips above it near the lower coordinate bound; with no box selected it stays centered
    in the viewport (Spec 0034).
  - Clicking a starter prompt chip on a non-empty canvas selects **Replace** mode, so an example
    starts a fresh drawing instead of merging into the current one; on an empty canvas the next
    prompt returns to **Modify** (Spec 0035). The new empty start and **New diagram** action from
    Wave 2 remain available alongside it.
- **User or peer signal:** Feedback-driven release after Wave 2. A builder reported that Add box
  landed far below the drawing and suggested placing it near the selected shape. Another reported
  that a starter example merged into an existing canvas in Modify mode with tangled overlapping
  output and suggested starting clean.
- **Verification:** PR #94 checks green in CI (gate, conventional commits, Workers preview build);
  `npm run fix` and `npm run check` pass all 11 gate steps (437 tests, 19 gate tests, production
  build). After merge `10b071c`, production `GET /` returns HTTP 200 with the deployed bundle
  `/assets/index-CZ-_KkJA.js` and the `/u.js` tracking tag in `<head>`.
- **Telemetry check:** `/u.js` tracking tag verified in production `<head>` on 2026-12-19; 28 real
  users recorded by Merry Shipmas at ship time.
- **Journey note (optional, for Wrapped):** Both changes answer real builder notes: examples now
  start clean instead of merging into old work, and manual boxes appear next to the shape in focus.

## v6 (2026-12-19, pending merge and deploy) — Wave 2 confidence and connectors

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/` (unchanged; v6 is
  not deployed yet).
- **What shipped:** Wave 2 (Specs 0026–0033) is implemented on the stacked branches and pull
  requests, pending merge and production deploy by the maintainer:
  - Start a new empty diagram (Spec 0026) and autosave/recover drafts through browser storage (Spec
    0027).
  - Change the selected shape's stroke from the toolbar (Spec 0028).
  - Lock every mutating control while a generation is in flight (Spec 0029).
  - Render and scroll negative coordinates with signed rulers (Spec 0030), and auto-scroll minimally
    to accepted generations (Spec 0031).
  - Choose a server-enforced generation profile (`luna-medium`, `luna-low`, `mini-low`) with profile
    and effort telemetry; `AI_MODEL_ID` is retired in favor of the profile table and
    `AI_DEFAULT_PROFILE` (Spec 0032).
  - Edit a selected connector's endpoint anchors, exit directions, terminal tips, custom glyph and
    swapped ends (Spec 0033).
  - Viewport-window spec 0009 was promoted to `implemented` after the builder confirmed its manual
    checklist in the 2026-12-18 interview.
- **User or peer signal:** Pending merge and deploy; no new production users or peer feedback are
  claimed for v6.
- **Verification:** `npm run check` passed all 11 gate steps at each branch commit boundary (full
  Vitest suite, gate tests and production build). Real local `mini-low` verification observed on
  2026-12-19: with the ignored `.dev.vars` temporarily replacing `AI_MODEL_ID` with
  `AI_DEFAULT_PROFILE=luna-medium` (not committed), local `npm run dev:worker` answered
  `POST /api/generate` with `profile: "mini-low"` as HTTP 200 with strict-schema JSON output (three
  boxes, `next_id: 4`) and telemetry
  `{ "model": "gpt-5.4-mini-2026-03-17", "latencyMs": 4683, "tokensPerSec": 83.92, "profile": "mini-low", "effort": "low" }`.
  The local worker process was stopped after the check. No production deploy was performed.
- **Telemetry check:** Pending production deploy; `/u.js` was not rechecked for v6.
- **Merge, deploy and live verification remain pending for the maintainer:** the stacked pull
  requests are not merged, no merge hashes or smoke results are claimed here, and production live
  verification (including a deployed profile check) is still pending.
- **Journey note (optional, for Wrapped):** Wave 2 closes the confidence gaps around empty starts,
  drafts, mutation safety, large and negative diagrams, model choice, and connector endpoints.

## v5 (2026-12-17) — Interactive selection, file open/save, clear, and keep-drawing generation

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **What shipped:** Full interactive editing, file round-tripping, and undoable generation on top of
  `monospace-wasm` v0.1.11 (PRs #31, #32, #49–#54, #56, #57; up to `fbe230a`):
  - Select and move shapes one cell at a time with session undo/redo (Spec 0008), highlight the
    selected shape on the canvas (Spec 0016), and show a pointer cursor over clickable cells (Spec
    0017).
  - Open saved `.json` diagrams and save the current diagram as JSON or complete plain text (Spec
    0007).
  - Clear the canvas from the toolbar as one undoable step (Spec 0012), run prompt generation as
    undoable session steps with rollback on failure (Spec 0013), and optionally keep the current
    drawing while sending its occupied area to the model (Specs 0014 and 0015).
  - Updated the Roadmap drawer, `README.md`, and `PLAN.md` to reflect these capabilities in `Now`.
- **User or peer signal:** Fifth ship of build week (recorded as v5 in Merry Shipmas). Completes all
  `NEXT` tools from the v1 roadmap so a visitor can generate, edit, clear, and save diagrams in one
  session.
- **Verification:** `npm run check` passed all 11 gate steps (216 Vitest tests, 19 gate tests,
  production build) on `fbe230a`, and `https://monospace-studio.andresmoschini.workers.dev/`
  returned HTTP 200 with the `/u.js` tracking tag active in `<head>`.
- **Telemetry check:** `/u.js` tracking tag verified live in production `<head>`.
- **Journey note (optional, for Wrapped):** Turning prompt generation and canvas clear into undoable
  session commands lets builders iterate and combine drawings without losing prior work.

## v3 (2026-12-15) — Viewport-sized render window on scroll

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **What shipped:** Viewport-sized render window (PR #26, merge `d1b425b`; Spec 0009 stays in
  `draft` until the manual browser checklist passes):
  - The canvas renders only the cells visible on screen, with no off-screen margin, and re-renders
    when the scroll origin cell changes, coalesced to at most one render per animation frame.
  - Sticky rulers label absolute diagram coordinates at the scrolled window origin, the status bar
    reports the current window's origin and dimensions, and `owners` is sized to the window.
  - `Copy diagram as text` renders the complete diagram over its footprint tight box (empty string
    for an empty diagram), independent of scroll, viewport size, and zoom; candidate validation uses
    a bounded proof window. The scrollable canvas is keyboard-focusable, and render alerts stay
    outside the scrollable canvas.
- **User or peer signal:** Third ship of build week. The viewport window was the next milestone
  after v2 in `PLAN.md`, and the project counts 20 real users.
- **Verification:** PR #26 checks green in CI (gate, conventional commits, Workers preview build);
  `npm run fix` and `npm run check` pass all 11 gate steps (92 tests) before the merge, and CI on
  the `main` merge commit passes, including the Workers production build. Production `GET /` returns
  HTTP 200 on 2026-12-15. The interactive browser checklist (scroll, scrollbar drag, zoom, resize,
  mobile width) is still pending, so Spec 0009 remains in `draft`.
- **Telemetry check:** 20 real users recorded by Merry Shipmas at ship time.
- **Journey note (optional, for Wrapped):** Two parallel reviews caught a clipped partial edge cell
  and an unbounded validation render before the merge; both fixes shipped with this version.

## v2 (2026-12-14) — Generate a drawing from a prompt

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **What shipped:** Prompt-based diagram generation (PR #13, merge `66ae3ca`, Spec 0006
  implemented):
  - Prompt bar above the canvas: write what to draw, the current picture is replaced on success, and
    a telemetry badge shows model, latency, and tokens/s. Blank prompts never reach the API;
    failures leave the previous picture untouched.
  - `POST /api/generate` Worker endpoint: OpenAI-compatible chat completions with server-side
    `AI_API_KEY` (never in the client bundle), `gpt-5.4-mini`, 30-second timeout, bounded output,
    one repair round, and an IP rate limit (10/min).
  - Client-side candidate validation and repair (Spec 0006 criteria A1–A11): invalid candidates are
    refused with deterministic diagnostics and sent back once for repair instead of rendering broken
    output.
  - The `AI Prompt Generator` ghost tool is gone; the page roadmap now points at Open/Save as next.
- **User or peer signal:** Second ship of build week. Prompt generation was the first `Next` horizon
  shown since v1, and the project already counts 18 real users.
- **Verification:** PR #13 checks green in CI (gate, conventional commits, Workers preview build);
  `npm run fix` and `npm run check` pass all 11 gate steps on `main` after the merge. Live
  production check on 2026-12-14: `GET /` returns HTTP 200, an invalid `POST /api/generate` body
  returns 400, and a real prompt ("Three boxes in a row labeled Start, Process, End, connected with
  arrows") returned HTTP 200 with a valid candidate (`gpt-5.4-mini-2026-03-17`, 1645 ms, 153.8
  tokens/s).
- **Telemetry check:** 18 real users recorded by Merry Shipmas at ship time.
- **Journey note (optional, for Wrapped):** The browser refuses invalid model output and asks for
  one repair round, so a bad generation never replaces a good drawing.

## v1 (2026-12-13) — Editor UI Overhaul & Interactive Roadmap for Merry Shipmas

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **What shipped:** Transformed the initial viewer into a full-viewport (`100dvh`) drafting studio
  powered by `monospace-wasm` with zero login wall:
  - Top bar with `Monospace Studio` title, `Merry Shipmas '26` link badge, live `WASM Live` status
    pill, interactive `Roadmap · Next: AI Prompt` toggle, `Share studio`, `Docs`, and GitHub links
    with unified link styling.
  - Full-bleed drafting canvas anchored at `(0, 0)` with sticky top-left cell rulers (`0..98`
    columns, `0..29` rows), bidirectional scroll, `Copy diagram as text`, `Zoom` (`75%`–`150%`), and
    `Grid & Rulers` controls preserving exact monospaced `<pre>` spacing (`line-height: 1.15`,
    `white-space: pre`).
  - Slim left ghost toolbar previewing upcoming `NEXT` tools (`AI Prompt Generator`,
    `Open/Save JSON / TXT`, `Select & Move`, `Undo / Redo`) and `LATER` tools (`Draw Shape`,
    `Text Tool`), linked directly to the corresponding Roadmap horizons.
  - Expandable right-side Roadmap drawer showing all five monospace stages (`core` through
    `web app`) and `Now` / `Next` / `Later` horizon cards without claiming unimplemented features
    work yet.
  - Bottom status bar displaying tracked cell owners (`29 rows x 98 columns`), grid dimensions
    (`29 × 98`), `monospace-wasm` engine state, and repository link.
  - Mobile responsive layout (`< 768px`) with 2D touch panning, compact top bar, floating bottom
    tool rail, and full-height Roadmap modal sheet.
- **User or peer signal:** Initial launch milestone so outside users and judges experience a real
  developer drafting workspace in under 30 seconds while seeing the exact build roadmap.
- **Verification:** `npm run fix` and `npm run check` passing all 11 gate steps (22 Vitest tests
  including existing `0002` and `0004` acceptance criteria plus workspace interaction tests), plus
  visual verification on desktop and mobile screens.
- **Telemetry check:** Pending Rung 2 connection (`/u.js` in `<head>` via `/ms/build`).
- **Journey note (optional, for Wrapped):** Keeping exact `1ch` monospace rulers aligned with the
  WASM `<pre>` canvas across zoom levels gave the viewer a real drafting-tool feel with zero extra
  UI libraries.
