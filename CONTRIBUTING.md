# Contributing to Monospace Studio

## Prerequisites

- Git.
- Node, at the version `.nvmrc` names. That file is the one place the version is pinned; CI reads it
  with `node-version-file`, and `npm run setup` says so when Node is missing.

The application is a TypeScript Vite and React app: `src/` and the Vite, Vitest and ESLint configs
are TypeScript, and the gate's `typecheck` step checks them all under `strict`. The gate itself
(`tools/`) stays plain JavaScript ESM — it is the program `npm run setup` runs before any tooling,
the compiler included, can be installed, so it cannot depend on a build step to exist. Its JSDoc
types are still checked, by the same step, under `checkJs` in `tsconfig.node.json`: verifying an
annotation needs no build output for the gate to run on, and an annotation nothing verifies is a
comment that can drift into a lie.

## Setup

```sh
npm run setup
```

This runs `npm ci`, installing exactly what `package-lock.json` describes, and records a copy of
that lockfile under `node_modules/`. Both `npm run check` and `npm run fix` compare the record by
content and refuse to start without it: a gate that ran half its steps would print a passing summary
for half a gate, which is worse than refusing. Re-run `setup` after changing dependencies or
switching to a lockfile that differs.

## Everyday commands

```sh
npm run dev       # the Vite dev server
npm run build     # the production build, on its own
npm run typecheck # the TypeScript checks, on their own
npm test          # the app tests, on their own
npm run test:coverage # the tests plus the V8 coverage report `check:crap` reads
npm run check:crap    # the CRAP score and its ratchet, outside the gate
npm run test:mutation # mutation sampling of the changed lines (advisory, slow)
npm run fix       # every fixer the gate has, in order
npm run check     # the whole gate; this is what CI runs and what you run before committing
npm run verify    # run fix, then check (local/agent shortcut; CI and pre-commit run check)
node tools/gate.mjs check <step...> # run a subset of gate steps in canonical order (local only)
```

## The quality gate

`tools/gate.mjs` is the single definition of green. `.github/workflows/ci.yml` runs `npm run check`
and nothing else, and the `pre-commit` hook runs the same command, so the two cannot disagree.
`.github/workflows/crap.yml` additionally runs coverage and the CRAP ratchet on every pull request
and push to `main`. It saves `coverage/crap.json`, writes coverage totals, changed-file coverage,
and CRAP scores to the job summary, posts or updates one sticky pull request comment (skipped for
fork pull requests and non-PR runs), and uploads the `coverage-report` artifact
(`coverage/index.html`, coverage JSONs, and `crap.json`, kept 30 days), even when a later check
fails, so the report is always available. Locally, `npm run verify` runs `fix` followed by `check`
(short-circuiting only on missing or stale Node tooling, so `check` still surfaces every remaining
failure after an unfixable lint error) and returns non-zero if either phase fails. Every step runs
even after a failure, and a step passes or fails on its exit code alone. Passing step names to
`check` (`node tools/gate.mjs check <step...>` or `npm run check -- <step...>`) runs only those
steps in their canonical `GATE` order, lists the skipped steps, and warns that a partial run does
not replace the full gate.

| Step           | What it runs                                                     | What it owns                                               |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------------------- |
| `git-state`    | `tools/lib/eol.mjs` and `tools/lib/hooks.mjs`, asking Git itself | Line endings per `.gitattributes`; hooks Git will run      |
| `prettier`     | `prettier --check --ignore-unknown .`                            | Everything prettier can parse, including Markdown width    |
| `markdownlint` | `markdownlint-cli2`, globs in `.markdownlint-cli2.jsonc`         | Markdown structure only                                    |
| `mermaid`      | `tools/checks/mermaid.mjs`                                       | Mermaid syntax, diagram references, and 1:1 module graph   |
| `editorconfig` | `editorconfig-checker`                                           | Files no formatter parses: endings, charset, final newline |
| `cspell`       | `cspell --no-progress --gitignore --cache **`                    | Spelling, in American English                              |
| `spec`         | `tools/lib/spec.mjs`                                             | Shape and unique numbers of tracked specs                  |
| `lint`         | `eslint .` under `eslint.config.ts`                              | TypeScript and JavaScript linting                          |
| `typecheck`    | `tsc -b`, the `typescript` package's `tsc` bin                   | Types under `strict`: app, Node configs and gate's JSDoc   |
| `architecture` | `tools/checks/architecture.mjs`                                  | Import layers, cycles and the structural ratchet           |
| `test`         | `vitest run`                                                     | The app tests in `src/`                                    |
| `gate-test`    | `node --test tools/**/*.test.mjs`                                | Tests for the gate, commitlint, and `tools/checks/`        |
| `build`        | `vite build`                                                     | The production bundle                                      |

Adding a step means, in the same commit: the tool as an exact-pinned devDependency, a `toolStep` in
`GATE`, a fixer in `FIX` only if `check` also runs it, and the step shown to fail when its tool is
made to fail. `tools/gate.test.mjs` enforces the shape — unique names, every fixer checked, every
tool a declared dependency, the test glob reaching every test file — so a step added carelessly
fails the gate it was meant to extend.

A check of this repository's own code that needs a devDependency lives in `tools/checks/`, not in
`tools/lib/`. It is spawned as `spawnStep(process.execPath, ["tools/checks/<name>.mjs"])` and
declares `needsNodeTooling: true`, so the lockfile guard still runs before a step that could not
work without `node_modules`. `architecture` (imports `typescript`) and `mermaid` (imports `mermaid`,
`jsdom`, and `typescript` via `ast-metrics.mjs`) both follow this pattern, so neither
`tools/gate.mjs` nor `tools/lib/` imports them. `gate-test` also declares `needsNodeTooling: true`
because its test glob runs `tools/checks/*.test.mjs` and `tools/lib/commitlint.test.mjs`.

`fix` runs the fixers in a fixed order because they mutate what the next step reads: prettier, then
ESLint, then markdownlint, then editorconfig-checker, then `git-state` last, since it writes the
index that `git add` reads last. `cspell`, `mermaid`, and `typecheck` have no fixer; a wrong word, a
broken or drifted diagram, or a wrong type is fixed by editing it.

`CRAP` is the one measurement deliberately outside the gate. `npm run check:crap` runs
`vitest run --coverage`, then `tools/checks/crap.mjs`, which crosses each function's complexity with
its statement coverage and applies the ratchet in `tools/crap-baseline.json`: over the ceiling of 30
needs an entry, above the entry is a regression, well under it is a stale entry. It stays out of
`npm run check` because V8 coverage added 3.7 s to 8.2 s to the test step (mean about 5.6 s over
three paired runs), and the pre-commit loop keeps a 5 s budget; `.github/workflows/crap.yml` runs it
on every pull request instead. `node tools/checks/crap.mjs --report` prints the scores, and
`--file <path>` narrows them to one file.

Mutation testing is the third measurement outside the gate, because it costs one test run per
mutant. `npm run test:mutation -- --mutate src/App.tsx:392-581` mutates one block; `--base <ref>`
samples the ranges a branch changed, splits merged diff ranges into 20-line windows, and bounds the
sample by `--max-ranges` and by a total line budget (`--max-lines`, default 60 in diff mode;
unbounded for explicit `--mutate` targets unless passed), deterministic for `--seed`.
`tools/checks/mutation-sample.mjs` reads Stryker's JSON report, counts killed and surviving mutants,
and reports a Wilson 95% interval with a `GO`, `NO-GO` or `INCONCLUSIVE` verdict (floors 0.75 and
0.80). `.github/workflows/mutation.yml` runs it on every pull request against the base commit. It
writes an expanded job summary (scope, counts, score, sampled ranges, surviving mutants, and a clear
note for every outcome, including no eligible ranges or no valid mutants), posts or updates one
sticky pull request comment (skipped for fork pull requests and `workflow_dispatch`), and uploads
the `mutation-report` artifact (`mutation.html` and `mutation.json`, kept 30 days) when produced. It
is advisory and never blocks a merge while the floors are calibrated; a workflow annotation still
shows the outcome on the Checks tab.

Full audit snapshots live in `docs/test-audits/<date>.md` with structured CSVs under
`docs/test-audits/<date>/` (`summary.csv` and `inventory.csv`, English headers). To produce the next
snapshot, run `npm run test:coverage`, then optionally run `node tools/checks/crap.mjs --json` and
save its output to `<dir>/evidence/suites/crap.json` for CRAP scores. Then use the reusable scripts
in `tools/audit/`: `build-manifest.mjs --out <dir>` discovers eligible files from `git ls-files` and
writes the manifest and coverage summary; `run-queue.mjs --manifest <dir>/manifest.json` runs
pending batches with resume, timeouts, and an injectable batch executor for tests; and
`consolidate.mjs --out <dir>` writes `summary.csv`, `mutants.csv`, and `consolidated-metrics.json`
and updates `inventory.csv`. All three accept `--help`. Large artifacts such as `mutants.csv` and
raw per-batch reports stay local or in CI and are never committed; only the report and the two CSVs
join the repository snapshot.

The orchestrator uses Node built-ins only (`tools/gate.mjs` and `tools/lib/`). Each tool is spawned
directly from its package `bin` entry via `tools/lib/npm-tool.mjs`, never through
`node_modules/.bin` or a shell: on Windows `.bin` shims are `.cmd` files that require a shell, and a
shell breaks checkouts under paths with spaces. `npm` itself is the only exception, for `setup`. The
`tools/checks/` scripts may import devDependencies; the orchestrator never imports them, and a step
that runs one says so with `needsNodeTooling: true`.

Each formatting concern has one owner so no invariant has two configurations: Prettier owns source,
JSON, YAML and Markdown line width; markdownlint checks structure only (`MD013` and `MD060` are off
in `.markdownlint-cli2.jsonc`); editorconfig-checker covers unparsed files with indent-size off; and
`.gitattributes` decides line endings.

Things outside the tree are deliberately outside the gate: commit messages
(`.github/workflows/commitlint.yml`), commit parentage (`.github/workflows/linear-history.yml`),
weekly dependency audits (`.github/workflows/audit.yml`, which needs the network), and links between
documents (currently unchecked).

One-Way Door specs live in `specs/` as `<issue>-<slug>.md`; see [`specs/README.md`](specs/README.md)
for the format and lifecycle. Stage a new spec before verification. The `spec` step checks unique
numbers and the shape of tracked specs, including the historical format for `0001`–`0053`. It does
not scan tests. At agreement, propose a check for each rule in `What proves it`. At implementation,
record the test file and name or manual steps with expected and observed results. Reviewers check
the evidence and preservation of historical records. When behavior evolves, update the affected
living documents in `docs/` in the same change.

## Dependency policy

Ask before adding one. A new dependency is a decision about what this repository runs, and the gate
exists to hold that line, so it is not a step an agent takes on its own. When one is agreed:

- Pin it exactly. No ranges: `package-lock.json` plus exact pins is a version two people can
  reproduce, and Renovate proposes the bump as its own reviewed change.
- Prefer a version at least 7 days published, so a bad release has had time to be noticed.
  `renovate.json` encodes the same rule and merges only patches automatically, and minors of
  dependencies at 1.0.0 or above.
- Gate tooling belongs in `devDependencies`; the gate runs each tool's declared `bin` entry point,
  so a tool that publishes none under its own name cannot be a gate step.

## The hooks

Tracked hooks live in `.githooks/`. They are installed by a local setting,
`git config --local core.hooksPath .githooks`, which is per-clone and never committed. Three
SessionStart arrangements set it when an agent session opens: `.claude/settings.json` (Claude Code),
`.agents/hooks.json` (Antigravity) and `.opencode/plugins/install-git-hooks.js` (OpenCode). Outside
an agent session nothing installs them, which is deliberate: CI is the enforcement boundary, and a
hook every contributor had to install by hand would be a rule nobody checked. OpenCode keeps one
plugin file per concern so a plugin that throws only takes its own behavior down.

- `pre-commit` rejects in-progress merge commits on working branches (Git skips `pre-merge-commit`
  when a merge stops for conflict resolution) and runs `npm run check`. Known limitation: the gate
  checks the working tree, not the staged snapshot, so unstaged edits are verified as if they were
  being committed. The `spec` step uses the index only to discover which paths to check.
- `commit-msg` first stamps a session trailer, then validates the message with commitlint. Claude
  Code exports `CLAUDE_CODE_SESSION_ID` (a UUID) and stamps `Claude-Resume:`; Antigravity exports
  `ANTIGRAVITY_CONVERSATION_ID` (a UUID) and stamps `Antigravity-Conversation:`; OpenCode exports
  nothing, so `.opencode/plugins/session-trailer.js` injects `MONOSPACE_STUDIO_SESSION_ID` (an id
  beginning `ses_`) and stamps `OpenCode-Session:`. Three keys because no client's id resumes
  another's conversation. A missing or malformed id stamps nothing and never blocks a commit;
  `--if-exists doNothing` keeps `--amend` from being re-stamped.
- `pre-merge-commit` refuses a merge commit on any branch but `main`; rebase instead. It only runs
  where the hooks are installed, so `.github/workflows/linear-history.yml` fails a pull request that
  contains merge commits, measured against its base branch.
- The gate's `git-state` step verifies, from the index, that every tracked hook is mode `100755`
  with a `#!/bin/sh` first line — on Windows `git add` otherwise records `100644` and Git silently
  skips the hook. `npm run fix` sets the bit.
- commitlint is not a gate step, because messages are not in the tree. It runs in this hook and in
  `.github/workflows/commitlint.yml`, the same split the gate itself uses for everything else: one
  definition, enforced where it can be seen.

## Commits

Conventional Commits (`feat:`, `fix:`, `chore:`, …), enforced by commitlint in the hook and in CI.
`commitlint.config.mjs` also rejects ASCII control characters other than line feed and carriage
return — the bytes a PowerShell double-quoted backtick escape leaves behind. Never commit with
`--no-verify`: if the gate or the message check fails, fix what it named. If a message in shared
history fails CI, rebase rather than amend.

In PowerShell, pass any message with backticks through a UTF-8 file (`git commit -F <file>`) or a
single-quoted here-string (`@' ... '@`), never a double-quoted string.

Commits are atomic and history is linear; the rules, and how to keep a stack of branches in order,
are in `AGENTS.md`, under Commits and stacks.

## Pull requests and reviews

### Where to record decisions

- **Module-local reasoning:** Put the reason for a design choice local to one module in its header
  JSDoc or TSDoc under `Design notes`, where readers can find it alongside the implementation.
- **Current behavior or architecture:** Update the affected living document in `docs/` in the same
  change. Use the navigation table in [`AGENTS.md`](AGENTS.md) to find it and cite the affected
  sections in the pull request's `Docs slice`.
- **Reasoning for the change:** Record the trade-offs for a reversible change in the pull request's
  `The decision`. For a One-Way Door, record the agreement in a spec as described in
  [`specs/README.md`](specs/README.md).

### Review depth

Match review depth to the risk and reversibility of the change. A small reversible edit may only
need a focused review; an agreement that is hard to reverse warrants closer review of the trade-offs
and evidence. Six review passes and the review taxonomy are optional references.

Fill every section of `.github/pull_request_template.md`; write `None.` rather than deleting a
section. Any GitHub review or review reply published by an agent begins with
`_Review by: <tool> (<model>)_` on its first line so human reviewers can tell which tool and model
authored each pass.

In PowerShell, pass a pull request or review body that contains backticks through a UTF-8 file
(`gh ... --body-file <file>`, `gh api --input <file.json>`) or a single-quoted here-string; a
double-quoted string turns each backtick into an escape.
