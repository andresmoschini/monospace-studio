# Project Plan (`PLAN.md`)

Keep this file short and current. Your coding agent reads it before every change.

## Identity

- **Project name:** Monospace Studio
- **One-line pitch:** Web studio for anyone who needs plain-text ASCII/Unicode diagrams (powered by
  `monospace-wasm`, the web stage of [monospace](https://github.com/andresmoschini/monospace)) that
  diff cleanly in Git, paste into Markdown and PRs, and read anywhere without a special viewer.
- **Working public URL:** [Pending — deploy v1 public URL]
- **Public GitHub repo:** `https://github.com/andresmoschini/monospace-studio`
- **Team (1 to 2 builders):** Team of 2 (`andresmoschini` + `rocio`)
- **Main Challenge:** Open build (`fill-the-room`)
- **Optional Power-Up (0 to 2, 1 recommended):** Build with Shelled (`shelled-sweat`), Run it on
  open models (`nebius-open`)

## 30-Second First-Time Test

Describe the exact path a first-time visitor or judge takes with zero login wall:

1. Open the working public URL with zero login wall — an initial diagram renders immediately via
   `monospace-wasm`.
2. Generate a diagram from a short prompt (or select and move a shape, or open a `.json` diagram
   from `monospace`).
3. See the updated plain-text diagram in under 30 seconds and download it as plain text (ready for
   Markdown and `git diff`) or `.json`.

## Unified Journey Progress

- [ ] **Rung 1 (Day 1):** Working public `v1` live (HTTP 200, zero forced login wall)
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

## Next 1 Milestone

- **Goal:** Deploy a working public `v1` URL (HTTP 200, zero forced login wall) and save both the
  public URL and public GitHub repo URL on the Merry Shipmas project.
- **User signal behind it:** Initial launch slice so outside users and judges can try Monospace
  Studio in under 30 seconds.
- **Done when:** Opening the deployed public URL in an incognito browser returns HTTP 200 and
  completes the core flow without signing in.
