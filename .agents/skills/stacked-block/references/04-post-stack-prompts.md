# Post-Stack Prompt Blueprints (`prompts-post-stack/ps1`..`ps5`)

Load this reference during **Phase 1 Step 1C** when creating the external dossier. Every block —
whether a multi-PR stack or a single-PR dossier — **must** generate all five files under
`<dossier>/prompts-post-stack/`, customized to the block's repository, worktree, branch order,
closed decisions (`D1..Dn`), PR-specific audit axes, and native CI signals.

Operational rules for executing each stage live in
[03-review-and-restack.md](./03-review-and-restack.md). This document defines the exact structure
each generated prompt must contain.

## Shared Rules (Include in Every Generated Prompt)

1. **Provider-agnostic attribution:** never hardcode a specific vendor, CLI, or model name as a
   requirement. Every prompt that publishes to GitHub must mandate the first line:
   `_Review by: <tool> (<model>)_`. Reference functional tiers (**fast/light** vs. **strong**)
   instead of concrete model names.
2. **Language boundary:** write the prompt instructions naturally in the session/dossier language
   (do not force a fixed prompt language), while **explicitly requiring American English** for every
   artifact published to GitHub or committed to the repository (review bodies, inline comments,
   thread replies, `GO`/`NO-GO` verdicts, commit messages, and PR bodies).
3. **PowerShell UTF-8 hygiene:** instruct agents to pass JSON payloads via
   `gh api ... --input <file.json>`, Markdown bodies via `--body-file <file.md>`, and multiline or
   backtick commit messages via `git commit -F <file>` or a single-quoted here-string (`@' ... '@`).
4. **Worktree isolation & anti-parallel-stack filter:** state the target repository/worktree and the
   exact list of branches belonging to this block so parallel waves are never inspected or mutated.
   Inside linked worktrees, forbid `git checkout main` (always use `origin/main`).
5. **Zero-noise & closed decisions:** bind reviewers and fixers to `01-decisiones.md` (`D1..Dn` are
   closed and must not be reopened). Require file + line evidence and exact fixes tagged
   `[Blocker]`, `[Important]`, or `[Nit]`.
6. **Self-PR `REQUEST_CHANGES` fallback:** whenever a review tries `"event": "REQUEST_CHANGES"` on a
   PR authored by the authenticated `gh` user and GitHub rejects it, retry with `"event": "COMMENT"`
   and include `[Action required]` right below the attribution header.
7. **Block customization (never generic boilerplate):** populate every prompt with the exact dossier
   path, branch list in bottom-up order, PR-specific audit axes extracted from `00`–`02`, and the
   repository-native signals from the final section below.

## The Five Required Prompt Files

Generate all five files inside `<dossier>/prompts-post-stack/` with these exact filenames:

### 1. `ps1-revisor-pr.md` — Independent Read-Only PR Reviewer

- **Header:** role (independent reviewer, fresh session distinct from implementer), when it runs
  (after Phase 2 opens PRs and CI completes), and output (inline + summary reviews on GitHub in
  American English).
- **Read-only guardrail:** forbid editing files, committing, pushing, rebasing, or merging.
- **Reading list:** repo `AGENTS.md` and `CONTRIBUTING.md`, plus dossier `00`–`02` and `04`.
- **Procedure:**
  1. Discover only the block's open PRs via
     `gh pr list -R <owner>/<repo> --state open --json number,title,headRefName,baseRefName,url` and
     walk them **bottom-up** (`branch_0` → `branch_N`).
  2. Inspect `gh pr diff <N>` and `gh pr view <N> --json commits,body,statusCheckRollup,comments`
     plus the repository-native CI signals and sticky comments (downloading artifacts to `$env:TEMP`
     if needed).
  3. Audit **universal axes** (compliance with `D1..Dn`, living-doc/spec alignment, edge cases and
     tests, isolation/guardrails, commit/PR template hygiene, zero noise) **plus** concrete
     PR-specific axes tailored to each branch of the block.
  4. Publish one review per PR via
     `gh api repos/<owner>/<repo>/pulls/<N>/reviews --method POST --input <review.json>` in American
     English with `_Review by: <tool> (<model>)_`, `[Blocker]`/`[Important]`/`[Nit]` tags,
     `REQUEST_CHANGES` + self-PR `COMMENT`/`[Action required]` fallback, or a clean-PR comment when
     zero actionable findings exist.
- **Closing report:** per-PR table
  `| PR | Branch | CI | Findings (Blocker / Important / Nit) | Published Comments |`, priority
  bullet list for `PS2`, and confirmation of zero Git mutations.

### 2. `ps2-fixer-comentarios-pr.md` — Bottom-Up Review Comment Fixer

- **Header:** role, when it runs (after `PS1` publishes findings), and the golden rule: fix on
  original branches with normal fast-forward pushes (**no intermediate rebase**, except the
  documented base-coupling exception in `03-review-and-restack.md`).
- **Guardrails:** no merge, no deploy, no `--no-verify`, no unapproved dependencies, no edits
  outside scope, full gate (`verify` + `check` green) before every fix commit, American English for
  repo/GitHub text, UTF-8 files for PowerShell.
- **Procedure:**
  1. Verify clean `git status -s`, run `git fetch origin --prune`, filter to block PRs bottom-up,
     and snapshot `OLD_SHA = git rev-parse <branch>` for `origin/main` and every stack branch.
  2. Fetch unresolved inline threads via GraphQL `reviewThreads(first: 100)` (`id`, `isResolved`,
     `path`, `line`, `comments(first: 20) { nodes { databaseId author { login } body } }`) and
     general reviews/comments via `gh pr view <N> --json reviews,comments`.
  3. Bottom-up per PR with actionable items: checkout `<branch>`, apply atomic fix commits (updating
     owning living docs / spec evidence when a rule changes), run full `verify`, and push with
     normal `git push origin <branch>`.
  4. Reply in American English to every handled inline thread via
     `gh api repos/<owner>/<repo>/pulls/<N>/comments/<COMMENT_DB_ID>/replies --method POST --input <reply.json>`
     starting with `_Review by: <tool> (<model>)_` and citing
     `Fixed in <short-sha> (<commit subject>): ...` or the technical decline rationale; resolve each
     handled thread with GraphQL `resolveReviewThread`; post one general summary comment via
     `gh pr comment <N> --body-file <summary.md>` when general review comments had action items.
  5. Run an optional fresh **Subagent B** (strong-tier independent reviewer, or an explicit second
     verification pass) over `git log <OLD_SHA>..HEAD`, `git diff <OLD_SHA>..HEAD`, and all threads.
- **Closing report:** mandatory `OLD_SHA` → `NEW_SHA` handoff table for `PS3`, declined-items list,
  and guardrail confirmation.

### 3. `ps3-rebase-pila.md` — Worktree-Safe Linear Re-stack & SHA Reconciliation

- **Header:** role (linear rebase specialist), when it runs (after `PS2`, or for a 1-PR block when
  `origin/main` moved).
- **Guardrails:** worktree-safe (never `git checkout main`; always `origin/main`), strictly linear
  history (no `git merge`), `git push --force-with-lease origin <branch>` only, full gate per
  rebased branch, no PR merges, no `--no-verify`.
- **Procedure:**
  1. `git fetch origin --prune`, verify clean tree, record `PRE_REBASE_SHA` for each branch, and
     check whether `origin/main` advanced past `branch_0`.
  2. Rebase `branch_0` onto `origin/main` if needed; rebase upper branches `1..N` bottom-up via
     `git rebase --onto <branch_{i-1}> <OLD_SHA_of_branch_{i-1}> <branch_i>`, resolving conflicts
     without dropping lower-branch fixes, running full `verify`, and force-pushing with lease.
  3. **SHA reconciliation:** on any rebased branch where `PS2` cited pre-rebase SHAs in threads,
     post or update a concise English PR comment (`_Review by: <tool> (<model>)_`) mapping
     `pre-rebase SHA → final SHA` with commit subjects, and refresh `## Commit map` in the PR body
     if it lists SHAs.
  4. Audit genealogy (`git log --oneline --decorate --graph -n 30`) and GitHub PR state
     (`gh pr view <N> --json baseRefName,mergeable,statusCheckRollup`).
- **Closing report:** table (`PR`, `Branch`, `Base`, `PRE_REBASE_SHA`, `Final HEAD`, `Conflicts`,
  `Gate`, `Force-push`) and confirmation that the stack is ready for `PS4`.

### 4. `ps4-auditoria-final-go-nogo.md` — Final Audit & `GO` / `NO-GO` Gate

- **Header:** role (strong-tier final technical gatekeeper), when it runs (after `PS3` and green CI
  on all updated PRs), and binding output (`VERDICT: GO` or `VERDICT: NO-GO` published in English).
- **Guardrails & surgical-fix threshold:** no merges, no deploys, no `--no-verify`, no new
  dependencies. Permit **only** minimal surgical fixes (atomic commit + full `verify` + push + green
  CI; if a surgical fix touches a non-tip branch `branch_k`, linearly re-stack
  `branch_{k+1}..branch_N` with `git rebase --onto`, re-verify each branch, and wait for green CI
  across the stack before issuing `VERDICT: GO`, or emit `NO-GO`). Any structural defect, broad
  drift from `D1..Dn`, or multi-commit rework triggers an immediate **`NO-GO`**.
- **Procedure:** verify linear genealogy, green CI/sticky signals, `0` unresolved threads, full
  diffs against bases, living-doc/spec integrity, and full local gate (`check`) at `HEAD`. Publish
  an English review (`"event": "COMMENT"`, `_Review by: <tool> (<model>)_`) on every PR stating
  **`VERDICT: GO`** or **`VERDICT: NO-GO`** with verified evidence.
- **Closing report:** global `GO`/`NO-GO` verdict plus per-PR audit table.

### 5. `ps5-merge-pila.md` — Explicitly Authorized Bottom-Up Commit-Merge

- **Hard authorization barrier (mandatory in header AND prompt body):** explicitly state that
  generating this file during Phase 1 does **not** authorize merging. `PS5` runs **only** when:
  1. `PS4` published `VERDICT: GO` on the current `HEAD` SHA of every PR in the stack,
  2. all required CI checks are green (`SUCCESS`) with `0` unresolved review threads, and
  3. **the maintainer explicitly authorizes and pastes this prompt** in a dedicated session.
- **Merge policy:** `gh pr merge <N> --merge --delete-branch` bottom-up (`branch_0` → `branch_N`).
  Forbid `--squash`, `--admin`, `--no-verify`, and deploys.
- **Procedure:** for each PR bottom-up, first check
  `gh pr view <N> --json baseRefName,headRefOid,mergeable,mergeStateStatus,reviews` plus GraphQL
  `reviewThreads` to verify `PS4` `VERDICT: GO` on `headRefOid` and `0` unresolved threads (stop
  immediately if missing, stale, or unresolved). Next, if `baseRefName !== "main"`, retarget with
  `gh pr edit <N> --base main`; if `origin/main` diverged (`mergeable !== "MERGEABLE"` or
  `origin/main` is not an ancestor), rebase linearly onto `origin/main`, run full `verify`, and push
  with `--force-with-lease`. Then wait for and verify all required CI checks are green via
  `gh pr checks <N> --watch` and confirm `baseRefName === "main"` and `mergeable === "MERGEABLE"`
  (stop on any failure), run `gh pr merge <N> --merge --delete-branch`, and run
  `git fetch origin --prune`. After the last PR merges, record `git rev-parse --short origin/main`
  and run the full gate on detached `origin/main` (`git checkout --detach origin/main`).
- **Closing report:** merge table (`PR`, `Branch`, `Pre-merge Rebase`, `Merge Commit SHA`,
  `origin/main Gate`, `Status`) plus any post-merge handoff notes.

## Repository-Native Signals (Adapt in Synced Copies)

> **Canonical configuration (`monospace-studio`):** synced copies in other repositories must replace
> this entire block with their own native gate commands, CI workflows, sticky comments (if any),
> baselines, living documents, and spec/PR contracts, leaving zero references to Studio-only tools.

- **Gate & local quality commands:** `npm run verify` (runs `fix`, then `check`), `npm run check`
  (single definition of green), `npm run check:crap` (V8 coverage + CRAP ratchet), and
  `npm run test:mutation` (advisory diff mutation sampling).
- **CI workflows & sticky PR comments to inspect in `PS1` and `PS4`:**
  - `CI` (`npm run check`), `Commit messages` (`Conventional Commits`), and `Linear history`.
  - `Coverage and CRAP` sticky comment (`<!-- monospace-studio:coverage-crap -->`) and
    `coverage-report` artifact.
  - `Mutation sampling` sticky comment (`<!-- monospace-studio:mutation-sampling -->`, advisory) and
    `mutation-report` artifact.
- **Baselines & structural ratchets:** confirm the ratchet entries — `complexity`, `fanOut`, `hooks`
  (`{}`), and `layerViolations` (`[]`) in `tools/architecture-baseline.json`, and `functions` (`{}`)
  in `tools/crap-baseline.json` — remain empty unless a justified exception was explicitly agreed.
- **Living docs & specs:** `docs/architecture.md`, `docs/canvas-and-editing.md`,
  `docs/workspace-and-io.md`, `docs/ai-generation.md`, `specs/README.md`, and `Docs slice` plus all
  required sections of `.github/pull_request_template.md`.
