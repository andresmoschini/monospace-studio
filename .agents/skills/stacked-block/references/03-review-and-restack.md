# Phase 3 — Post-Stack Review, Fixes, Re-stack, Final Audit & Merge (`PS1`–`PS5`)

Use this phase after Phase 2 opens a PR (or PR stack) to run the full post-stack lifecycle cleanly:
independent read-only review (`PS1`), fixes without mid-loop rebase thrash (`PS2`), worktree-safe
linear re-stack with SHA reconciliation (`PS3`), final `GO`/`NO-GO` audit (`PS4`), and explicitly
authorized bottom-up commit-merge (`PS5`).

## Shared Protocol Rules (`PS1`–`PS5`)

- **Attribution header (`CONTRIBUTING.md`):** every GitHub review, inline comment, thread reply, or
  summary comment published via `gh` **must** begin on its first line with:

  ```markdown
  _Review by: <tool> (<model>)_
  ```

- **Language:** every review body, inline comment, thread reply, commit message, and PR body
  published to GitHub or the repository **must** be written in American English.
- **PowerShell UTF-8 hygiene:** never pass multiline Markdown or backticks in double-quoted
  PowerShell arguments. Always send JSON payloads via UTF-8 files
  (`gh api ... --input <file.json>`), Markdown bodies via `--body-file <file.md>`, and commit
  messages via `git commit -F <file>` or a single-quoted here-string (`@' ... '@`).
- **Stack isolation:** filter open PRs strictly to the branches listed in the active dossier; never
  inspect, comment on, modify, or rebase PRs belonging to parallel waves.
- **Single-writer discipline:** never run two write subagents in parallel. Parallel fan-out is
  allowed only for read-only inspection/audit subagents, capped at **3–5 simultaneous subagents**.

## Stage 0 (`PS1`) — Independent Read-Only PR Review

Run `PS1` in a fresh session (distinct from the implementer) once CI finishes on the open PRs.

- **Strictly read-only in Git:** do **not** edit repository files, commit, push, rebase, or merge.
- **Bottom-up order:** inspect PRs from the base PR (`branch_0`) up to the tip (`branch_N`).
- **Audit inputs per PR:**
  - `gh pr diff <N>` and `gh pr view <N> --json commits,body,statusCheckRollup,comments`.
  - CI checks and repository-native sticky comments — in `monospace-studio`, inspect `CI`,
    `Coverage and CRAP` (`<!-- monospace-studio:coverage-crap -->`), `Mutation sampling`
    (`<!-- monospace-studio:mutation-sampling -->`), `Commit messages` (`Conventional Commits`), and
    `Linear history` (download CI artifacts to a temporary directory such as `$env:TEMP` when deeper
    inspection is needed; substitute the target repository's native checks in synced copies).
  - Block dossier axes from `00-contexto-y-hallazgos.md`, `01-decisiones.md`,
    `02-dudas-abiertas.md`, and `04-plan-de-commits.md`.
- **Zero-noise rule:** do **not** reopen closed decisions (`D1..Dn`) or request cosmetic churn.
  Every finding must state **what fails**, **exact evidence (file and line)**, and **the expected
  fix**, tagged with `[Blocker]`, `[Important]`, or `[Nit]`.
- **Publishing reviews on GitHub:** write the JSON review payload to a UTF-8 file and post it via:

  ```sh
  gh api repos/<owner>/<repo>/pulls/<N>/reviews --method POST --input <review.json>
  ```

  - Use `"event": "REQUEST_CHANGES"` whenever at least one `[Blocker]` or `[Important]` finding is
    present.
  - **Self-PR auto-review fallback:** if GitHub rejects `REQUEST_CHANGES` because the authenticated
    `gh` user authored the PR, retry with `"event": "COMMENT"` and include `[Action required]` in
    the review heading right below `_Review by: <tool> (<model>)_`.
  - When there are zero actionable findings, publish `"event": "COMMENT"` stating:
    `No blocking findings — contracts, diffs, and CI checks verified.`

## Stage 1 (`PS2` Prep) — Inventory & `OLD_SHA` Snapshot

Run in coordinator (read-only) before any `PS2` edits:

```sh
git status -s          # Must be clean
git fetch origin --prune
gh pr list --state open --json number,title,headRefName,baseRefName,url
```

1. Filter strictly to the active stack and order **bottom-up** from the PR targeting `main` (or the
   agreed base, `branch_0`) up to the tip (`branch_N`).
2. Record `OLD_SHA = git rev-parse <branch>` for `origin/main` (or agreed base) and **every** stack
   branch before making any commit. Preserve this snapshot table for Stage 3 (`git rebase --onto`).
3. For each stack PR, collect unresolved inline review threads and general comments (parallel
   read-only audit subagents may be used, capped at **3–5 simultaneous subagents**):
   - GraphQL
     `repository(owner:"<owner>", name:"<repo>").pullRequest(number: <N>).reviewThreads(first: 100)`:
     collect `id`, `isResolved`, `path`, `line`, and
     `comments(first: 20) { nodes { databaseId author { login } body } }`.
   - General reviews and comments: `gh pr view <N> --json reviews,comments`.
4. Mark PRs with zero actionable unresolved feedback as **skipped in Stage 2** (they will still be
   re-stacked in Stage 3 if any lower branch changes).

## Stage 2 (`PS2`) — Bottom-Up Per-PR Fixes (No Intermediate Rebase)

For each PR with actionable feedback, going bottom-up from `branch_0` to `branch_N`, fix comments on
the original branch with normal fast-forward pushes so inline diff anchors on upper PRs remain
valid.

**Documented base-coupling exception:** do **not** rebase mid-loop unless a lower PR fixes shared
tooling, AST checks, formatters, or gate contracts that upper branches strictly require to pass the
gate. If forced, rebase that dependency first and document the exception in the handoff report.

### Subagent A — Implementer

If a review fix changes a rule, amend the owning living doc in that PR and update the repository's
`Docs slice` or `Model slice`. Keep per-rule evidence for the active spec current under the
repository's spec contract.

- **Model tier:** use the **fast/light** tier for docs/copy/mechanical tweaks and the **strong**
  tier for architecture, state, async, toolchain, or migrated tests. Auto-escalate fast → strong
  after **2 consecutive gate failures** or ambiguity.
- **Rules:**
  1. `git checkout <branch>` — **do NOT rebase** onto lower branches in Stage 2.
  2. Evaluate every unresolved thread against `01-decisiones.md`, specs/living docs, `AGENTS.md`,
     and code:
     - **Valid fix:** make **one small atomic commit per distinct fix** + tests, running
       `npm run verify` (or the repo's equivalent `verify` verb) and confirming `npm run check` is
       green before committing.
     - **Declined** (contradicts `D1..Dn`, out of scope, false positive, unnecessary complexity, or
       already fixed in a later PR): do not force changes; draft a clear technical rationale with
       evidence.
  3. Push with normal `git push origin <branch>` (fast-forward; no force push in Stage 2).
  4. Reply in American English to **every** handled inline thread using the root comment's
     `databaseId`:

     ```sh
     gh api repos/<owner>/<repo>/pulls/<N>/comments/<COMMENT_DB_ID>/replies --method POST --input <reply.json>
     ```

     Start the reply with `_Review by: <tool> (<model>)_` and cite
     `Fixed in <short-sha> (<commit subject>): ...` (always include both short SHA and commit
     subject so the fix remains traceable after Stage 3 rewrites upper-branch SHAs) or the technical
     rationale when declined.

  5. Resolve **every** handled thread via GraphQL:

     ```sh
     gh api graphql -f query='mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}){ thread { isResolved } } }' -f id=<THREAD_NODE_ID>
     ```

  6. If general review comments raised actionable items outside inline threads, post one concise
     summary comment in English (`gh pr comment <N> --body-file <summary.md>`) starting with
     `_Review by: <tool> (<model>)_`.
  7. Return a **<=10-line handoff** containing: `status` (branch, PR#, `OLD_SHA`/`NEW_SHA`, fixed
     vs. declined/resolved counts), `tier/model`, `attempts`, `gate`, `files`, and `blockers`.

### Subagent B — Independent Reviewer (Optional, Recommended for Non-Trivial PRs)

When the harness supports subagents and the PR contains non-trivial fixes, dispatch a **fresh,
separate subagent** (never the implementer; **strong** tier by default, fast/light only for trivial
docs-only PRs) before moving to the next PR:

- Inspect `git log <OLD_SHA>..HEAD`, `git diff <OLD_SHA>..HEAD`, and **all** threads on the PR (both
  newly resolved and any still open).
- Audit 5 mandatory checks:
  1. No actionable thread was left unanswered or unresolved.
  2. Every fix solves the root cause cleanly with no regressions or missed edge cases.
  3. Commits are atomic and unmixed.
  4. Every declined comment has a solid, non-lazy technical justification.
  5. `npm run check` (the repository's full quality gate) passes cleanly.
- If anything is missed, fix it in separate small commits, run `npm run verify`,
  `git push origin <branch>`, and publish thread replies/reviews in English via `gh` starting with
  `_Review by: <tool> (<model>)_`.
- Return a **<=10-line handoff** with `status` (approved clean vs. closing commits added),
  `tier/model`, `attempts`, `gate`, `files`, and `blockers`.

_(Single-agent fallback: explicitly run a separate verification pass re-reading
`git log <OLD_SHA>..HEAD`, `git diff <OLD_SHA>..HEAD`, and all GitHub threads before moving to the
next PR.)_

### Mandatory `PS2` → `PS3` Handoff Table

Always end `PS2` with an explicit table mapping every stack branch from `OLD_SHA` to `NEW_SHA`:

`| PR | Branch | Base | OLD_SHA | NEW_SHA | Added Commits | Resolved / Declined | Gate |`

## Stage 3 (`PS3`) — Worktree-Safe Bottom-Up Re-stack & SHA Reconciliation

Run Stage 3 only after **every** PR with feedback finishes Stage 2 (or in a 1-PR block when
`origin/main` moved while the PR was open).

- **Worktree safety:** inside a linked worktree, **never** run `git checkout main` (Git refuses when
  `main` is checked out in the primary clone). Always `git fetch origin --prune` and rebase against
  `origin/main` (or the agreed `origin/<base>`).
- **`branch_0` (targeting `main`):** needs no rebase unless `origin/main` advanced; if it did,
  record `PRE_REBASE_SHA`, run `git checkout <branch_0>` and `git rebase origin/main`, verify the
  full gate, and push with `git push --force-with-lease origin <branch_0>`.
- **Upper branches (`i = 1..N`, bottom-up):** delegate to a fresh **strong-tier** subagent (one
  subagent per branch if conflicts are non-trivial):
  1. Record `PRE_REBASE_SHA = git rev-parse <branch_i>`.
  2. `git checkout <branch_i>`
  3. `git rebase --onto <branch_{i-1}> <OLD_SHA_of_branch_{i-1}> <branch_i>`
  4. Resolve any conflicts preserving both consolidated lower-branch fixes and `<branch_i>`'s
     changes and fixes.
  5. Run `npm run verify` (and confirm `npm run check` is green) before advancing.
  6. `git push --force-with-lease origin <branch_i>`
- **Post-rebase SHA reconciliation:** whenever rebasing rewrites commits on a branch where `PS2`
  cited pre-rebase SHAs in review threads:
  - Post or update a short English PR comment (`gh pr comment <N> --body-file <sha-map.md>`,
    starting with `_Review by: <tool> (<model>)_`) containing the `pre-rebase SHA → final SHA`
    mapping paired with each commit subject.
  - Refresh `## Commit map` in the PR body if the repository records commit SHAs there.
- **Genealogy & GitHub verification:**
  - Run `git log --oneline --decorate --graph -n 30` to confirm strictly linear genealogy with zero
    merge commits or duplicate commits.
  - Check every stack PR with `gh pr view <N> --json baseRefName,mergeable,statusCheckRollup` to
    confirm expected base branches and conflict-free status.

## Stage 4 (`PS4`) — Final Audit & `GO` / `NO-GO` Gate

Run Stage 4 in a fresh **strong-tier** session after `PS3` completes and CI finishes on all updated
PRs.

- **Scope of audit:** inspect end-to-end diffs against each PR's base, CI rollups and sticky
  comments, linear genealogy, thread state (`0` unresolved actionable threads), closed dossier
  decisions (`D1..Dn`), living-doc/spec integrity, and full local gate (`npm run check` or repo
  equivalent) at `HEAD`.
- **Strict surgical-fix threshold:** only minimal, self-contained fixes are permitted in `PS4`
  (e.g., a broken link, minor formatting/spelling slip, or single missed edge detail). Commit any
  surgical fix atomically, run full `verify`, push, and wait for CI green. If a surgical fix touches
  a non-tip branch (`branch_k`, `k < N`), re-stack `branch_{k+1}..branch_N` linearly with
  `git rebase --onto`, re-verify each branch, push with `--force-with-lease`, and wait for green CI
  across the stack before issuing `VERDICT: GO` (otherwise emit `NO-GO`). If any structural defect,
  broad decision violation, or multi-commit rework is found, **stop and emit `NO-GO`** with exact
  blocking diagnostics.
- **Publishing the verdict:** post a review on **each** PR in American English via
  `gh api repos/<owner>/<repo>/pulls/<N>/reviews --method POST --input <verdict.json>` with
  `"event": "COMMENT"`, starting with `_Review by: <tool> (<model>)_` and stating explicitly
  **`VERDICT: GO`** or **`VERDICT: NO-GO`** plus a brief verified summary.

## Stage 5 (`PS5`) — Explicitly Authorized Bottom-Up Commit-Merge

- **Hard authorization barrier:** `PS5` may run **only** when all three conditions hold:
  1. `PS4` published **`VERDICT: GO`** on the current `HEAD` SHA of every PR in the stack.
  2. All required CI checks are green (`SUCCESS`) and zero review threads remain unresolved.
  3. **The maintainer explicitly authorizes and invokes `PS5`** in a dedicated session. Never merge
     implicitly, never use `--squash`, `--admin`, or `--no-verify`, and never deploy.
- **Bottom-up commit-merge loop (`branch_0` → `branch_N`):**
  1. Check `gh pr view <N> --json baseRefName,headRefOid,mergeable,mergeStateStatus,reviews` plus
     GraphQL `reviewThreads` to verify `PS4` `VERDICT: GO` on `headRefOid` and `0` unresolved review
     threads; stop immediately without merging if `VERDICT: GO` is missing or stale or if any thread
     is unresolved.
  2. If `baseRefName !== "main"` (GitHub did not auto-retarget after the prior PR merged), retarget
     it with `gh pr edit <N> --base main`.
  3. If `origin/main` advanced or diverged from the branch (`mergeable !== "MERGEABLE"` or
     `origin/main` is not an ancestor of `<branch>`): rebase linearly onto `origin/main`
     (worktree-safe, using `git rebase --onto origin/main <OLD_BASE_SHA> <branch>` or
     `git rebase origin/main`), run full `verify`, and push with
     `git push --force-with-lease origin <branch>`.
  4. Wait for and verify all required CI checks are green (`gh pr checks <N> --watch`, covering
     checks triggered by retargeting or rebasing) and confirm `baseRefName === "main"` and
     `mergeable === "MERGEABLE"`; stop immediately if any check fails.
  5. Merge with commit-merge and refresh refs before proceeding to the next PR:

     ```sh
     gh pr merge <N> --merge --delete-branch
     git fetch origin --prune
     ```

- **Post-merge verification:** record the final merge commit SHA
  (`git rev-parse --short origin/main`) and verify the full gate on detached `origin/main`
  (`git checkout --detach origin/main` followed by `npm run check` or the repository's equivalent).

## Closing Report (Stage-Scoped)

End each stage run with:

1. A concise per-PR status table covering the stage's outputs (for `PS2`, include the mandatory
   `OLD_SHA`/`NEW_SHA` table; for `PS3`, pre-rebase vs. final SHAs and SHA reconciliation status;
   for `PS4`, per-PR and global `GO`/`NO-GO` verdict; for `PS5`, merge commit SHAs on `origin/main`
   and post-merge gate result).
2. A one-line-per-item list of **declined** comments (`PS2`) or **blocking items** (`PS4` `NO-GO`)
   so the maintainer can spot-check them quickly.
3. Explicit guardrail confirmation matching the stage (no unauthorized merges, no deploys, no
   `--no-verify`, no added dependencies, and no external dossier files committed).
