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
2. Inspect the monospace diagram with sticky top-left cell rulers, copy the diagram as plain text,
   adjust zoom or grid/rulers, and toggle the interactive Roadmap drawer to preview upcoming tools
   (`NEXT` and `LATER`).
3. Type what to draw in the prompt bar ("Three boxes in a row: Start, Process, End") and the studio
   replaces the picture with a generated diagram. Upcoming next: a viewport-sized render window with
   scrolling, select/move shapes with undo/redo, and open/save `.json` or `.txt` files.

## Completed Editor Shell

- [x] Full-viewport (`100dvh`) web app workspace with sticky top-left cell rulers for the rendered
      window (currently fixed; viewport sizing and scrolling are tracked in Spec 0009), drafting dot
      grid, `Copy diagram as text`, `Zoom`, and `Grid & Rulers` controls
- [x] Ghost toolbar framework previewing upcoming `NEXT` (`AI Prompt Generator`,
      `Open/Save JSON / TXT`, `Select & Move`, `Undo / Redo`) and `LATER` (`Draw Shape`,
      `Text Tool`) capabilities
- [x] Interactive expandable Roadmap drawer (desktop side drawer and mobile full-height sheet) with
      all five monospace stages and `Now` / `Next` / `Later` horizons
- [x] Bottom status bar with tracked cell owners for the currently rendered window, `monospace-wasm`
      engine state, and repository links, plus mobile responsive layout (`< 768px`)
- [x] Generate a diagram from a prompt (Spec 0006, PR #13): prompt bar, `POST /api/generate` Worker
      endpoint with server-side provider key, client validation with one repair round, telemetry
      badge; live in production since 2026-12-14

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

1. **Viewport Window & Scroll (Spec 0009):** After landing `andresmoschini/monospace#479` (with
   `#464` in the same `monospace-wasm` release bump), size the render window to the cells that fit
   the canvas on screen (exactly the visible region, no margin, as in the terminal editor) and
   re-render it as the scroll origin moves, before selection work builds on that window.
2. **Interactive Canvas Selection & Undo/Redo (Spec 0008):** Build on the stateful `monospace-wasm`
   session (Spec 0003) and viewport window (Spec 0009) to enable `Select & Move` directly on the
   grid with full `Undo / Redo` history.
3. **JSON / TXT File Serialization (Spec 0007):** Wire `Open/Save JSON / TXT` so builders can import
   existing `monospace` `.json` drawings and export clean plain-text ASCII/Unicode diagrams over the
   session footprint for Markdown and PRs.

## Next 1 Milestone

- **Goal:** Give the 2 required peer feedback notes on the web, share the live v2 link with real
  target users, and land `andresmoschini/monospace#479` (plus `#464` in the same `monospace-wasm`
  release) to ship Viewport Window & Scroll (Spec 0009) next, followed by Select & Move with
  Undo/Redo (Spec 0008).
- **User signal behind it:** v2 (prompt generation) is live and verified in production with 18 real
  users already recorded; peer feedback now gates the next rung.
- **Done when:** 2 peer notes are given (>=45 seconds of use each), the feedback inbox is answered,
  and v3 ships answering that feedback before submissions close (`Sun 20 Dec 04:59` local).
