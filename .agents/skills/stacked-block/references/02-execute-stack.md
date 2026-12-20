# Phase 2 — Unattended Execution & Mid-Stack Continuation

Use this phase to execute a planned block end-to-end or resume cleanly after a context limit,
interruption, or partial run.

## Step 1 — Precondition & State Reconciliation (Coordinator, Read-Only)

Before dispatching any write work, inspect actual git/GitHub state:

```sh
git status -s
git branch -vv
git log -n 15 --oneline
gh pr list --state open --json number,title,headRefName,baseRefName,url
```

1. **Fresh start:** verify working tree is clean, base branch (`main` or agreed base) is synced with
   `origin`, and required prior PRs/tooling exist. If not, stop and report.
2. **Mid-stack resume:** read `04-plan-de-commits.md`, find the first `[ ]`, and reconcile against
   git/GitHub:
   - Commit already in `git log` while box is `[ ]` → mark `[x]` locally.
   - Dirty working tree on current branch → dispatch that branch (use strong model if tests are
     broken or state is messy) to inspect `git diff --stat`, finish/clean, run the gate, and commit.
   - All boxes `[x]` on a branch → verify PR exists with the right base; if missing,
     `git push -u origin <branch>` and open the PR.
   - Do **not** rewrite earlier branches that already have open PRs unless a blocking failure forces
     it (if forced: use strong model, `git rebase --update-refs`, `git push --force-with-lease`, and
     record a note in `04-plan-de-commits.md`).

## Step 2 — Subagent Orchestration Rules

Keep the coordinator lightweight — do **not** read large source files or run multi-turn edit/debug
loops in the coordinator thread.

1. **Sequential write execution:** stacked branches share one working tree. **Never** run two write
   subagents in parallel. (Parallel read-only research/explore subagents are fine.)
2. **One branch per fresh subagent:** use the subagent mechanism available in your harness, with a
   fresh self-contained subagent per branch that inherits the working tree. _Gemini harness example:
   `invoke_subagent` with `TypeName: "self"`, `Workspace: "inherit"`._
3. **Model tiering:** pick the fast/cheap and strong tiers available in your current harness.
   - **Light/fast tier** (Gemini harness: `flash` / Helium): mechanical or tightly bounded branches
     (branch 0 spec copy, docs catch-up, isolated single-command UI controls).
   - **Strong tier** (Gemini harness: `pro` / Neon): complex branches (prior test migrations, async
     / streams, global keyboard / Escape precedence, state machines, Worker / API contracts, WASM
     type friction, rebase conflict resolution).
   - **Auto-escalation:** if a fast-tier subagent fails the full gate (`npm run check`) **2
     consecutive times** on the same step, gets stuck on migrated tests, or hits ambiguity/rebase
     conflicts, dispatch a fresh strong-tier subagent to finish that branch without dumping raw logs
     into the coordinator.
4. **Self-contained per-branch brief:** pass only what that branch needs:
   - Exact branch name and base branch (`git checkout -b <branch> <base>`).
   - Spec path (`specs/NNNN-*.md`) and any existing specs that must be amended.
   - That branch's exact checklist items from `04-plan-de-commits.md`.
   - Applicable risk/gotcha notes from `02-dudas-abiertas.md`.
   - Exact issue links (`Closes #N`, `Refs #T` — never invent numbers).
   - Required compact handoff format (≤10 lines).
5. **Single-agent fallback:** if subagent invocation is unavailable in your harness (for Gemini,
   when `invoke_subagent` is unavailable), execute the exact same sequential branch-by-branch loop
   directly, reading only the active branch's spec and touched files.

## Step 3 — Per-Branch Implementation & Commit Protocol

Every branch follows this exact discipline:

1. **Branch 0 (`docs/specs-XXXX-YYYY`):**
   - Copy `specs/NNNN-*.md` from `<drafts-root>/.../specs/` into `specs/` with `status: draft` (only
     mechanical `npm run fix` adjustments allowed).
   - Run `npm run fix && npm run check`, commit, push, open PR targeting `main` (or agreed base)
     with `Refs #<tracker>` and note that it is a draft base PR (do not merge standalone).
2. **Feature branches (`1..N-1`):**
   - Follow Kent Beck commit separation (Conventional Commits in repo language):
     - `prep:` refactor, pure helpers, or shared test fixtures (`src/test/support/`) with **no
       behavior change**. Split bulk test migrations cleanly by suite group.
     - `beh:` one small cohesive behavior + its tests citing `NNNN-A<n>`. Never bundle multiple
       independent controls, UI + Worker + docs, or bulk test migrations with new behavior.
     - `docs:` final commit flips `status: draft` → `status: implemented` (and amends any affected
       prior specs while preserving all existing `NNNN-A<n>` citations).
   - **Iterate fast, gate at every boundary:** use focused checks (`npm run typecheck`,
     `npx vitest run <file>`, `npx eslint <files>`) while iterating; run `npm run fix` then
     `npm run check` before **every commit** and before pushing/opening the PR.
   - Update `04-plan-de-commits.md` checkboxes `[x]` locally (never `git add` it). If reality
     requires splitting or adjusting a planned commit, update the line and add a brief note under
     `## Notas de ejecución`.
   - Push (`git push -u origin <branch>`) and open PR targeting the **previous branch** using
     `.github/pull_request_template.md` verbatim plus `## Commit map` mirroring
     `04-plan-de-commits.md`.
3. **Final docs branch (`docs/<wave>-catchup`):**
   - Sync documentation, architecture, and plan files.
   - **Monospace Studio atomic invariant:** `README.md` (Roadmap section),
     `src/workspace/RoadmapDrawer.tsx`, and `src/App.roadmap.test.tsx` **must** land in the **same
     commit** so roadmap alignment tests (`0004-A3`/`0004-A5`) stay green. Keep unrelated
     `README.md` edits in a separate commit.
   - Only edit `SHIP-LOG.md` if explicitly authorized by the block's decisions; never fabricate
     merge hashes, live checks, user counts, or deploys.

## Step 4 — Special Policies & Hygiene

- **Spec/code conflict:** stop on that branch, record the exact discrepancy in the PR or handoff,
  and escalate to the maintainer rather than silently bending either side.
- **External/live verification cut policy:** if a planned live check (e.g., real API call) is
  blocked by missing credentials/network, never fake or substitute it. Record the concrete blocker
  as pending in the PR, `04-plan-de-commits.md`, and final report; continue independent downstream
  branches only if the block's cut policy allows it.
- **Local dev processes:** ignore/never commit `.dev.vars`; bound dev servers with timeouts and kill
  process trees cleanly on Windows (`taskkill /PID <pid> /T /F`).

## Step 5 — Compact Handoff & Closing Report

Each branch subagent returns **≤10 lines**:

- Branch, `HEAD` SHA, PR number & URL, base branch
- Confirmation of `npm run fix` + `npm run check` green
- Any deviation recorded in `04-plan-de-commits.md`

When the stack finishes, the coordinator outputs a concise summary table:
`| PR | Branch | Base | Gate (`npm run check`) | Notes / Deviations |` plus explicit confirmation
that no PR was merged, no deploy ran, no `--no-verify` was used, no dependencies were added, and
`04-plan-de-commits.md` was not committed.
