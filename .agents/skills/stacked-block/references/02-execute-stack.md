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
   - Dirty working tree on current branch → dispatch that branch (use strong tier if tests are
     broken or state is messy) to inspect `git diff --stat`, finish/clean, run the gate, and commit.
   - All boxes `[x]` on a branch → verify PR exists with the right base; if missing,
     `git push -u origin <branch>` and open the PR.
   - Do **not** rewrite earlier branches that already have open PRs unless a blocking failure forces
     it (if forced: use strong tier, `git rebase --update-refs`, `git push --force-with-lease`, and
     record a note in `04-plan-de-commits.md`).

## Step 2 — Subagent Orchestration Rules

Keep the coordinator lightweight — do **not** read large source files or run multi-turn edit/debug
loops in the coordinator thread.

1. **Sequential single-writer execution:** stacked branches share one working tree. **Never** run
   two write subagents in parallel. Parallel fan-out is allowed only for read-only research/audit
   subagents, capped at **3–5 simultaneous subagents**.
2. **One branch per fresh subagent:** use the subagent mechanism available in your harness, with a
   fresh self-contained subagent per branch that inherits the working tree.
3. **Provider-agnostic model tiering:**
   - **Fast/light tier:** mechanical or tightly bounded branches (branch 0 spec copy, simple docs
     catch-up, isolated single-command changes, read-only scans).
   - **Strong tier:** complex branches (prior test migrations, async/streams, state machines, API
     contracts, subtle type/toolchain friction, rebase conflict resolution, adjudication).
   - **Auto-escalation:** if a fast/light-tier subagent fails the full gate (`npm run check`, or the
     repository's equivalent) **2 consecutive times** on the same step, gets stuck on migrated
     tests, or hits ambiguity/rebase conflicts, dispatch a fresh strong-tier subagent to finish that
     branch without dumping raw logs into the coordinator.
4. **Self-contained per-branch brief:** pass only what that branch needs:
   - Exact branch name and base branch (`git checkout -b <branch> <base>`).
   - Spec path, if any, and the owning living-doc sections.
   - That branch's exact checklist items from `04-plan-de-commits.md`.
   - Applicable risk/gotcha notes from `02-dudas-abiertas.md`.
   - Exact issue links (`Closes #N`, `Refs #T` — never invent numbers).
   - Required compact handoff format (<=10 lines with the mandatory fields below).
5. **Single-agent fallback:** if subagent invocation is unavailable in your harness, execute the
   exact same sequential branch-by-branch loop directly, reading only the active branch's spec and
   touched files.

## Step 3 — Per-Branch Implementation & Commit Protocol

Every branch follows this exact discipline (substitute the repository's native `verify` / `check`
commands when not using npm):

1. **Branch 0 (when the block introduces new specs):**
   - Copy the repo-ready drafts from `<drafts-root>/.../specs/` into `specs/` with `status: draft`,
     using filenames from the repository's spec contract (only mechanical `verify` / formatter
     adjustments allowed). Stage new specs before verification if checks discover them via
     `git ls-files`.
   - Run `npm run verify` (and confirm `npm run check` is green), commit, push, open PR targeting
     `main` (or agreed base) with `Refs #<tracker>` and note that it is a draft base PR (do not
     merge standalone).
2. **Feature branches:**
   - Follow Kent Beck commit separation (Conventional Commits in the repository's language):
     - `prep:` refactor, pure helpers, or shared test fixtures with **no behavior change**. Split
       bulk test migrations cleanly by suite group.
     - `beh:` one small cohesive behavior + its tests; record evidence as the spec format requires.
       Never bundle multiple independent changes, separate layers, or bulk test migrations with new
       behavior.
     - `docs:` amend the owning living docs in the same PR and link the amended sections in the
       repo's `Docs slice` or `Model slice`. Preserve historical specs as records of their original
       changes.
     - For a spec served by this branch, complete evidence before marking it implemented and follow
       the lifecycle in `specs/README.md` or `CONTRIBUTING.md`. If the draft-to-implemented
       transition requires the current PR number, open the PR with `status: draft` and no
       placeholder PR fields. Once GitHub assigns `#<PR>`, record the implemented status and the
       required real PR fields in a final verified `docs(spec):` commit and push it before cutting
       the next branch. If the spec is already agreed, keep that status and its decision PR until
       recording the implementation.
   - **Windows/PowerShell commit hygiene:** never pass multiline commit messages or messages
     containing backticks inside double-quoted `-m "..."` in PowerShell (PowerShell expands
     `` `t ``/`` `f ``/`` `v ``/`` `n ``/`` `e `` into literal control characters). Always pass the
     message through a UTF-8 file (`git commit -F <file>`) or a single-quoted here-string
     (`@' ... '@ | git commit -F -`).
   - **Iterate fast, gate at every boundary:** use focused checks (such as
     `node tools/gate.mjs check <step...>`, typecheck, or targeted test files) while iterating; run
     `npm run verify` (runs `fix`, then `check`) at **every commit** and PR boundary. Keep
     `npm run check` as the single definition of green.
   - Update `04-plan-de-commits.md` checkboxes `[x]` locally (never `git add` it). If reality
     requires splitting or adjusting a planned commit, update the line and add a brief note under
     `## Notas de ejecución`.
   - Push (`git push -u origin <branch>`) and open a PR targeting the **previous branch** (or the
     agreed base for the first branch without Branch 0). Fill every section of
     `.github/pull_request_template.md`, mirroring `04-plan-de-commits.md` in `## Commit map`.
3. **Optional final docs branch (`docs/<wave>-catchup`, when planned):**
   - Update cross-cutting summaries such as the README or overview diagrams. Changes to rules belong
     in the feature PRs that introduce them.
   - Keep any repo-specific coupled doc/test invariants in one atomic commit.
   - Never fabricate merge hashes, live checks, user counts, or deploys.

## Step 4 — Special Policies & Hygiene

- **Spec/code conflict:** stop on that branch, record the exact discrepancy in the PR or handoff,
  and escalate to the maintainer rather than silently bending either side.
- **External/live verification cut policy:** if a planned live check (e.g., real API call) is
  blocked by missing credentials/network, never fake or substitute it. Record the concrete blocker
  as pending in the PR, `04-plan-de-commits.md`, and final report; continue independent downstream
  branches only if the block's cut policy allows it.
- **Local dev processes:** ignore/never commit local secret files; bound dev servers with timeouts
  and kill process trees cleanly on exit.

## Step 5 — Compact Handoff & Closing Report

Each branch subagent returns **<=10 lines** with these minimum fields:

- `status`: done / blocked / escalated (plus branch, `HEAD` SHA, PR number & URL, base branch)
- `tier/model`: functional tier and model used
- `attempts`: gate run / escalation count
- `gate`: exact command run (`npm run verify` / `npm run check`) and result
- `files`: touched paths summary
- `blockers`: none, or concrete blocker / deviation recorded in `04-plan-de-commits.md`

When the stack finishes, the coordinator outputs a concise summary table ordered **bottom-up** (from
the base PR targeting `main` or the agreed base up to the tip): `| PR | Branch | Base | Gate (`npm
run check`) | Notes / Deviations |` plus explicit confirmation that no PR was merged, no deploy ran,
no `--no-verify` was used, no dependencies were added, and `04-plan-de-commits.md` was not
committed. Close by pointing explicitly to `prompts-post-stack/ps1-revisor-pr.md` as the next step
once CI workflows finish on the opened PRs.
