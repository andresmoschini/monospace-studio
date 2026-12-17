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
   the diagram as plain text, adjust zoom or grid/rulers, and toggle the interactive Roadmap drawer
   to preview upcoming tools (`NEXT` and `LATER`).
3. Type what to draw in the prompt bar ("Three boxes in a row: Start, Process, End") and the studio
   generates a diagram that can be undone or redone; use `Clear` (undo restores it) or check **Keep
   current drawing** to add the generated diagram without clearing. Click a shape on the canvas to
   select and highlight it, move it one cell at a time, and undo or redo the edit; the pointer turns
   into a hand over clickable cells. Open a saved `.json` diagram, or save the current one as JSON
   or plain text. Upcoming next: more editing commands.

## Completed Editor Shell

- [x] Full-viewport (`100dvh`) web app workspace with sticky top-left cell rulers for the rendered
      window, drafting dot grid, `Copy diagram as text`, `Zoom`, and `Grid & Rulers` controls
- [x] Ghost toolbar framework previewing upcoming capabilities; every `NEXT` tool has landed
      (`AI Prompt Generator`, `Open/Save JSON / TXT`, `Select & Move`, `Undo / Redo`) and only
      `LATER` (`Draw Shape`, `Text Tool`) tools remain ghost previews
- [x] Interactive expandable Roadmap drawer (desktop side drawer and mobile full-height sheet) with
      all five monospace stages and `Now` / `Next` / `Later` horizons
- [x] Bottom status bar with tracked cell owners for the currently rendered window, `monospace-wasm`
      engine state, and repository links, plus mobile responsive layout (`< 768px`)
- [x] Generate a diagram from a prompt (Spec 0006, PR #13): prompt bar, `POST /api/generate` Worker
      endpoint with server-side provider key, client validation with one repair round, telemetry
      badge; live in production since 2026-12-14
- [x] Viewport-sized render window with scroll re-rendering, absolute cell rulers, and
      complete-diagram text copy (Spec 0009)
- [x] Interactive canvas selection with one-cell moves and session undo/redo (Spec 0008)
- [x] Open saved `.json` diagrams and save the current diagram as JSON or complete plain text
      (Spec 0007)
- [x] Clear the canvas as one undoable step from the toolbar (Spec 0012)
- [x] Generate into the live session as undoable steps, with rollback on import failure (Spec 0013)
- [x] Keep current drawing option when generating without clearing (Spec 0014)
- [x] Occupied-area hint sent to the model in keep mode (Spec 0015)
- [x] Highlight the selected shape on the canvas (Spec 0016)
- [x] Pointer cursor affordance over selectable canvas cells (Spec 0017)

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

Clear, undoable generation, Keep current drawing, the occupied-area hint, selection highlighting and
the pointer cursor (Specs 0012–0017) have landed. Further editing commands (resize, text, stroke,
connector endpoints) await a new spec.

## Next 1 Milestone

- **Goal:** Give the 2 required peer feedback notes on the web, share the live link with real target
  users, and ship the next feedback-driven version now that Clear, undoable generation with Keep
  current drawing, selection highlighting and the pointer cursor (Specs 0012–0017) are implemented.
- **User signal behind it:** v3 (viewport-sized render window) is live in production with 20 real
  users already recorded; peer feedback now gates the next rung.
- **Done when:** 2 peer notes are given (>=45 seconds of use each), the feedback inbox is answered,
  and a later version ships answering that feedback before submissions close (`Sun 20 Dec 04:59`
  local).
