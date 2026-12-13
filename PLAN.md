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
3. Upcoming next: generate a diagram from a short prompt, open/save `.json` or `.txt` files, and
   select/move shapes with undo/redo.

## Completed Editor Shell

- [x] Full-viewport (`100dvh`) web app workspace with sticky top-left cell rulers (`0..98` cols,
      `0..29` rows), drafting dot grid, `Copy diagram as text`, `Zoom`, and `Grid & Rulers` controls
- [x] Ghost toolbar framework previewing upcoming `NEXT` (`AI Prompt Generator`,
      `Open/Save JSON / TXT`, `Select & Move`, `Undo / Redo`) and `LATER` (`Draw Shape`,
      `Text Tool`) capabilities
- [x] Interactive expandable Roadmap drawer (desktop side drawer and mobile full-height sheet) with
      all five monospace stages and `Now` / `Next` / `Later` horizons
- [x] Bottom status bar with tracked cell owners (`29 × 98`), `monospace-wasm` engine state, and
      repository links, plus mobile responsive layout (`< 768px`)

## Unified Journey Progress

- [x] **Rung 1 (Day 1):** Working public `v1` live (HTTP 200, zero forced login wall)
- [ ] **Rung 2 (Tracking):** Outside-user counter connected via `/ms/build` -> **Connect your app**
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

1. **AI Prompt Engine Integration (Spec 0006):** Connect the `AI Prompt Generator` flow to generate
   typed `monospace` diagrams from plain-English descriptions using open models.
2. **JSON / TXT File Serialization (Spec 0007):** Wire `Open/Save JSON / TXT` so builders can import
   existing `monospace` `.json` drawings and export clean plain-text ASCII/Unicode diagrams for
   Markdown and PRs.
3. **Interactive Canvas Selection & Undo/Redo (Spec 0008):** Adopt the stateful `monospace-wasm`
   session (Spec 0003) to enable `Select & Move` directly on the grid with full `Undo / Redo`
   history.

## Next 1 Milestone

- **Goal:** Ship the redesigned editor shell to
  `https://monospace-studio.andresmoschini.workers.dev/`, connect outside-user tracking (`/u.js`),
  and start implementing prompt-based diagram generation.
- **User signal behind it:** Visitors and judges should immediately feel the crafted drafting studio
  in under 30 seconds and understand both what works today (`monospace-wasm`) and what ships next.
- **Done when:** PR #9 is updated and merged, the live URL returns HTTP 200 with the redesigned
  workspace in an incognito browser, and outside-user tracking reports connected.
