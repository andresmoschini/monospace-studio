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
   full-screen drafting studio opens immediately with the initial diagram rendered via
   `monospace-wasm`.
2. Inspect the monospace diagram with sticky top-left cell rulers, scroll to off-screen cells, copy
   the diagram as a Markdown fenced code block (`Copy as Markdown`), share a `#d=v1.<payload>`
   diagram link (`Share`), adjust zoom or grid/rulers, and toggle the interactive Roadmap drawer to
   preview upcoming tools (`NEXT` and `LATER`).
3. Click a starter prompt chip or type what to draw in the prompt bar (press `Enter` to submit,
   `Shift+Enter` for a newline) using **Modify** (default when shapes exist), **Add**, or
   **Replace** mode, and undo or redo any generation or edit. Click a shape on the canvas to select
   and highlight it (pointer cursor over clickable cells), move it with toolbar buttons or Arrow
   keys, double-click a box (or click **Edit text**) to edit its label, **Duplicate** or **Delete**
   (`Delete`/`Backspace`), or use **Add box** and **Add connector** to build manually; use `Clear`
   (undo restores it), open a saved `.json` diagram, or save as JSON or plain text. Upcoming next:
   `New diagram` and `Change stroke`.

## Completed Editor Shell

- [x] Full-viewport (`100dvh`) web app workspace with sticky top-left cell rulers for the rendered
      window, drafting dot grid, `Copy as Markdown`, `Share`, `Zoom`, and `Grid & Rulers` controls
- [x] Ghost toolbar framework previewing upcoming capabilities (`New diagram` and `Change stroke` in
      `NEXT`; `Text Tool` in `LATER`) alongside live editing tools (`Add box`, `Add connector`,
      `Duplicate`, `Edit text`, `Delete`, `Move`, `Undo / Redo`, `Clear`)
- [x] Interactive expandable Roadmap drawer (desktop side drawer and mobile full-height sheet) with
      all five monospace stages and `Now` / `Next` / `Later` horizons
- [x] Bottom status bar with tracked cell owners for the currently rendered window, `monospace-wasm`
      engine state, and repository links, plus mobile responsive layout (`< 768px`)
- [x] Generate a diagram from a prompt (Spec 0006, PR #13): prompt bar, `POST /api/generate` Worker
      endpoint with server-side provider key, client validation with one repair round, telemetry
      badge; live in production since 2026-12-14
- [x] Viewport-sized render window with scroll re-rendering, absolute cell rulers, and
      complete-diagram text copy (Spec 0009; wrapped as Markdown in Spec 0022)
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
- [x] Essential canvas and history keyboard shortcuts (Arrow move, `Delete`/`Backspace`,
      `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` / `Ctrl+Y`, layered `Escape`) (Spec 0021)
- [x] `Copy as Markdown` fenced text block (` ```text `) while keeping raw `.txt` download via
      `Save diagram as text` (Spec 0022)
- [x] Iterative AI editing with `Modify`, `Add`, and `Replace` generation modes, sending
      `<current_diagram>` in `Modify` mode (Spec 0023)
- [x] Shareable diagram URLs via compressed `#d=v1.<payload>` URL hashes (`Share` button and startup
      decoding) (Spec 0024)
- [x] Basic manual shape creation: `Add box`, 2-click `Add connector`, and `Duplicate` (Spec 0025)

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
- [ ] **Rung 6 (Submit + Graduation):** Submitted before close (`Sat 19 Dec 23:59 PT` /
      `Sun 20 Dec 07:59 UTC`) and filled in `NEXT-30-DAYS.md`

## Upcoming Merry Shipmas Milestones

Prompt ergonomics, shape deletion, box text editing, essential keyboard shortcuts, Copy as Markdown,
iterative AI editing (`Modify` / `Add` / `Replace`), shareable diagram URLs, and basic manual
creation (`Add box`, `Add connector`, `Duplicate`) (Specs 0018–0025) have landed. Remaining editing
and workspace commands (`New diagram`, `Change stroke`, resize, connector endpoints, direct text
tool, and full keyboard parity) await future specs.

## Next 1 Milestone

- **Goal:** Merge and deploy the Wave 1 & core editing stack (Specs 0018–0025), give the 2 required
  peer feedback notes on the web, share the live link with real target users, and ship the next
  feedback-driven version building on `v5` (Specs 0007, 0008, and 0012–0017).
- **User signal behind it:** `v5` (interactive selection with highlight and pointer cursor,
  open/save files, clear, and keep-drawing undoable generation) is live in production while Specs
  0018–0025 await merge/deploy; peer feedback now gates the next rung.
- **Done when:** Specs 0018–0025 are merged and deployed, 2 peer notes are given (>=45 seconds of
  use each), the feedback inbox is answered, and a later version ships answering that feedback
  before submissions close (`Sun 20 Dec 04:59` local).
