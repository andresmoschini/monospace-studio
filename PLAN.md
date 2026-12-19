# Project Plan (`PLAN.md`)

Keep this file short and current. Your coding agent reads it before every change.

## Identity

- **Project name:** Monospace Studio
- **One-line pitch:** Web studio for anyone who needs plain-text ASCII/Unicode diagrams (powered by
  `monospace-wasm`, the web stage of [monospace](https://github.com/andresmoschini/monospace)) that
  diff cleanly in Git, paste into Markdown and PRs, and read anywhere without a special viewer.
- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **Public GitHub repo:** `https://github.com/andresmoschini/monospace-studio`
- **Team (1 to 2 builders):** Team of 2 (`andresmoschini` + `rocio`)
- **Main Challenge:** Open build (`fill-the-room`)
- **Optional Power-Up (0 to 2, 1 recommended):** Build with Shelled (`shelled-sweat`), Run it on
  open models (`nebius-open`)

## 30-Second First-Time Test

Describe the exact path a first-time visitor or judge takes with zero login wall:

1. Open `https://monospace-studio.andresmoschini.workers.dev/` with zero login wall — the
   full-screen drafting studio opens immediately with an empty diagram (no built-in startup
   drawing); sticky top-left rulers, grid and the Roadmap drawer are ready.
2. Click a starter prompt chip or type what to draw in the prompt bar (press `Enter` to submit,
   `Shift+Enter` for a newline), pick a **Profile** (`Luna · medium`, `Luna · low`, or
   `Mini · low`), and generate with **Modify** (default when shapes exist), **Add**, or **Replace**
   mode; the view auto-scrolls minimally to the accepted drawing and shows telemetry with model,
   latency, tokens/s, profile and effort. Mutating controls lock while the request is in flight;
   undo or redo any generation or edit.
3. Click a shape to select and highlight it; move it with toolbar buttons or `Arrow` keys, resize
   boxes or lines (`W−`/`W+`/`H−`/`H+`, `Len−`/`Len+`, or `Shift+Arrow`), rotate lines
   (`Rotate line` or `R`), reorder Z-layers
   (`Bring forward`/`Send backward`/`Bring to front`/`Send to back` or
   `PageUp`/`PageDown`/`Home`/`End`), or change **Stroke**. Select a connector to attach free ends
   or retarget attached ends on boxes and lines, edit anchors and exit directions, adjust free-point
   positions, offsets, and standoffs, **Reset** endpoints, customize terminal tips/glyphs, and
   **Swap ends**. Use **Add box**, **Add line**, **Add connector**, **Duplicate**, **Edit text**
   (`Enter`), **Delete** (`Delete`/`Backspace`), or **Clear**; open/save JSON or plain text, copy as
   Markdown, share a `#d=v1.<payload>` link, scroll negative coordinates, and adjust zoom or
   grid/rulers. Edits autosave to browser storage and recover after reload; **New diagram** starts a
   fresh empty document. Upcoming next: drag move (`#39`), drag resize (`#40`), drag connector
   endpoints, keyboard ergonomics/terminal parity, and canvas UX polish.

## Completed Editor Shell

- [x] Full-viewport (`100dvh`) web app workspace with sticky top-left cell rulers for the rendered
      window, drafting dot grid, `Copy as Markdown`, `Share`, `Zoom`, and `Grid & Rulers` controls
- [x] Ghost toolbar framework previewing upcoming capabilities (`Text Tool` in `LATER`) alongside
      live editing tools (`New diagram`, `Stroke`, `Add box`, `Add line`, `Add connector`,
      `Duplicate`, `Edit text`, `Rotate line`, `Resize`, `Bring forward` / `Send backward` /
      `Bring to front` / `Send to back`, `Delete`, `Move`, `Undo / Redo`, `Clear`)
- [x] Interactive expandable Roadmap drawer (desktop side drawer and mobile full-height sheet) with
      all five monospace stages and `Now` / `Next` / `Later` horizons
- [x] Bottom status bar with tracked cell owners for the currently rendered window, `monospace-wasm`
      engine state, and repository links, plus mobile responsive layout (`< 768px`)
- [x] Generate a diagram from a prompt (Spec 0006, PR #13; amended by Spec 0032): prompt bar,
      `POST /api/generate` Worker endpoint with server-side provider key, client validation with one
      repair round, telemetry badge with profile and effort, and a server-enforced **Profile**
      selector (`luna-medium`, `luna-low`, `mini-low`); live in production since 2026-12-14
- [x] Viewport-sized render window with scroll re-rendering, absolute cell rulers,
      negative-coordinate bounds and signed rulers, minimal auto-scroll after accepted generation,
      and complete-diagram text copy (Spec 0009, implemented after the 2026-12-18 manual checklist
      confirmation; extended by Specs 0030 and 0031; wrapped as Markdown in Spec 0022)
- [x] Interactive canvas selection with one-cell moves and session undo/redo (Spec 0008)
- [x] Open saved `.json` diagrams and save the current diagram as JSON or complete plain text
      (Spec 0007)
- [x] Clear the canvas as one undoable step from the toolbar (Spec 0012)
- [x] Generate into the live session as undoable steps, with rollback on import failure (Spec 0013)
- [x] Keep current drawing option when generating without clearing (Spec 0014; prompt bar UI
      superseded by Spec 0023's `Modify` / `Add` / `Replace` modes)
- [x] Occupied-area hint sent to the model in keep/add mode (Spec 0015)
- [x] Highlight the selected shape on the canvas (Spec 0016)
- [x] Pointer cursor affordance over selectable canvas cells (Spec 0017)
- [x] Prompt bar ergonomics: `Enter` to submit, `Shift+Enter` newline, loading spinner, dedicated
      telemetry row, and clickable starter prompt chips (Spec 0018)
- [x] Delete the selected shape from the toolbar (`Delete`) as one undoable step (Spec 0019)
- [x] Edit the selected box's multiline text via modal dialog (`Edit text` button or canvas
      double-click) with undo/redo (Spec 0020)
- [x] Essential canvas and history keyboard shortcuts (Arrow move, `Shift+Arrow` resize, `R` rotate
      line, `PageUp`/`PageDown`/`Home`/`End` Z-order, `Delete`/`Backspace`, `Ctrl/Cmd+Z` /
      `Ctrl/Cmd+Shift+Z` / `Ctrl+Y`, layered `Escape`) (Spec 0021; amended by Specs 0036, 0037,
      and 0040)
- [x] `Copy as Markdown` fenced text block (` ```text `) while keeping raw `.txt` download via
      `Save diagram as text` (Spec 0022)
- [x] Iterative AI editing with `Modify`, `Add`, and `Replace` generation modes, sending
      `<current_diagram>` in `Modify` mode (Spec 0023)
- [x] Shareable diagram URLs via compressed `#d=v1.<payload>` URL hashes (`Share` button and startup
      decoding) (Spec 0024)
- [x] Basic manual shape creation: `Add box`, 2-click `Add connector`, and `Duplicate` (Spec 0025)
- [x] Wave 2 confidence and connectors (Specs 0026–0033, merged and live in production on
      2026-12-19):
  - [x] Start a new empty diagram and autosave/recover drafts in browser storage (Specs 0026, 0027)
  - [x] Change the selected shape's stroke (Spec 0028)
  - [x] Lock every mutating control while a generation is in flight (Spec 0029)
  - [x] Render and scroll negative coordinates and auto-scroll to accepted generations (Specs
        0030, 0031)
  - [x] Choose a server-enforced generation profile and report profile/effort telemetry (Spec 0032)
  - [x] Edit a selected connector's endpoint anchors, exits, terminal tips, custom glyph and swapped
        ends (Spec 0033)
- [x] Feedback-driven v7 (PR #94, merge `10b071c`; review follow-ups in `#95`): **Add box** anchors
      near the selected box reading the live session shape (Spec 0034), starter prompt chips select
      **Replace** on a non-empty canvas and reset back to **Modify** after that one-shot generation
      succeeds (Spec 0035), and `buildAnchoredBox` signed-16-bit bounds fallback is covered by unit
      tests
- [x] Wave 3 editing parity (`#41`, Specs 0036–0040 — implemented on stacked branches; merge and
      deploy pending):
  - [x] Resize selected boxes and lines via contextual toolbar controls and `Shift+Arrow`
        (Spec 0036)
  - [x] Add centered vertical lines (`Add line`) and rotate lines via toolbar button or `R`
        (Spec 0037)
  - [x] Attach free connector endpoints or retarget attached endpoints to boxes and lines via canvas
        pick mode (Spec 0038)
  - [x] Move free connector endpoints and edit attached endpoint offsets, `Out` standoff, and
        **Reset** (Spec 0039)
  - [x] Reorder shape Z-layers via toolbar buttons (`Bring forward`, `Send backward`,
        `Bring to     front`, `Send to back`) and `PageUp`/`PageDown`/`Home`/`End` shortcuts
        (Spec 0040)

## Unified Journey Progress

- [x] **Rung 1 (Day 1):** Working public `v1` live (HTTP 200, zero forced login wall)
- [x] **Rung 2 (Tracking):** Outside-user counter connected via `/ms/build` -> **Connect your app**
      (`/u.js` in `<head>`, or server-side hashed `/api/v1/public/users`) and confirmed **Connected
      · live**
- [ ] **Rung 3 (Outside Users):** Shared with 5 real target users outside the team
- [ ] **Rung 4 (2/2/1 Feedback):** Gave 2 peer notes, received 2 peer notes, shipped `v2` driven by
      feedback
- [ ] **Rung 5 (First Dollar, optional):** Live checkout or payment proof from a real paying user
      (gold badge on `/ms/leaderboard`)
- [ ] **Rung 6 (Submit + Graduation):** Submitted on the web before close (`Mon 21 Dec 04:59` local
      / `2026-12-21T07:59:00Z`) with the `learned` answer filled in, then `NEXT-30-DAYS.md`

## Upcoming Merry Shipmas Milestones

Specs 0018–0035 are merged and live in production: Wave 2 (Specs 0026–0033: empty start and
autosave, stroke, generation mutation lock, negative-coordinate scrolling, auto-scroll after
generation, server-enforced profiles, and the connector endpoint editor) landed on 2026-12-19, and
v7 (Specs 0034–0035) ships the first feedback-driven follow-up. Wave 3 (`#41`, Specs 0036–0040, plus
`#95` review follow-ups) completes manual UI coverage across the 19 interactive `monospace-editing`
commands (alongside generation-only `import`, covering all 20) on stacked branches pending merge and
deploy. Post-hackathon next milestones focus on direct mouse editing and UX polish: drag move
(`#39`), drag resize (`#40`), drag connector endpoints, keyboard ergonomics/terminal parity, and
canvas UX polish; latency measurement (`#21`) stays in Later and is not prioritized.

## Next 1 Milestone

- **Goal:** Merge and deploy Wave 3 (`#95` + `#41`, Specs 0036–0040), submit Monospace Studio on the
  Merry Shipmas web page before the deadline filling in the `learned` answer from testing feedback,
  and then start post-hackathon direct mouse editing (`#39`, `#40`).
- **User signal behind it:** `v7` is live in production answering two fresh builder notes (Add box
  placement and clean starter examples), and Wave 3 closes `#41` with full manual editing parity
  across boxes, lines, connectors, and Z-order; only merging/deploying Wave 3 and the human-only
  final submission remain for the hackathon.
- **Done when:** Wave 3 is merged and verified, the `learned` submission answer is saved on the web,
  the final Submit button is pressed by the builder before `Mon 21 Dec 04:59` local
  (`2026-12-21T07:59:00Z`), and `NEXT-30-DAYS.md` is filled in. Post-hackathon follow-ups `#39`,
  `#40`, and UX polish come next; `#21` stays in Later.
