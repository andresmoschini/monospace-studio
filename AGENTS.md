# Monospace Studio — instructions for agents

Follow the rules below in every session. Rules live only in `AGENTS.md` and `CONTRIBUTING.md` (if
they disagree, flag it in the first paragraph and ask; `CONTRIBUTING.md` governs meanwhile). Read
other docs and skills only when your task touches their area:

| When working on                                                                   | Read                                    |
| --------------------------------------------------------------------------------- | --------------------------------------- |
| Gate steps, `tools/`, formatters, dependencies, `.githooks/`, or decision records | `CONTRIBUTING.md`                       |
| Consolidated architecture and runtime state                                       | `docs/architecture.md`                  |
| Canvas, camera, editing tools, or shortcuts                                       | `docs/canvas-and-editing.md`            |
| Workspace, About, file I/O, sharing, or manual verification                       | `docs/workspace-and-io.md`              |
| AI generation, profiles, telemetry, or the Worker API                             | `docs/ai-generation.md`                 |
| One-Way Door specs, their lifecycle, or historical specs                          | `specs/README.md`                       |
| Multi-PR feature blocks (plan, execute, review)                                   | `.agents/skills/stacked-block/SKILL.md` |
| Pull request body                                                                 | `.github/pull_request_template.md`      |

## Gate and verification

- `npm run check` (`tools/gate.mjs`) is the single definition of green (pre-commit, CI, terminal).
  Never add a check outside it, and never commit with `--no-verify`.
- After changing dependencies or the lockfile, run `npm run setup`.
- Iterate with focused runs: `node tools/gate.mjs check <step...>` (subset in canonical order, never
  a substitute for the full gate), `npm run typecheck`, `npx vitest run <file>`, `npm test`,
  `npx eslint <files>`, `node --test tools/gate.test.mjs`, `npm run build`.
- At commit and PR boundaries, run `npm run verify` (runs `fix`, then `check`); CI and `pre-commit`
  still run pure `npm run check`.
- Report what actually ran: "the gate is green" applies only to `npm run check` (or a passing
  `npm run verify`), never to a focused run.
- Ask before adding any dependency (see `CONTRIBUTING.md` for pinning and release-age rules).

## Session hygiene

Context cost scales quadratically with session length.

- **Read the part, not the file.** Use line ranges or grep with context; name files instead of
  copying their contents or config values into prose.
- **Delegate cross-file discovery** to a read-only research sub-agent when available so broad
  exploration stays out of the primary context.
- **Scope git output.** Prefer `git status -s`, `git diff --stat`, and path-scoped diffs over
  unbounded `git diff` or `git log -p`.
- **Do not poll background tasks.** When a long command yields to the background, stop tool calls
  and wait for the completion notification.
- **Flag disagreements first.** If code and a doc or spec disagree, say so in the first paragraph
  and ask which one is right rather than reconciling silently.
- **Keep sessions scoped.** One session, one unit of work. Run `/compact` or `/new` when history
  grows large or scope shifts.

## Commits and stacks

- **Change flow.** Default to one stage (`NNN-slug`, `Closes #NNN`) for _Two-Way Doors_ (reversible
  fixes, refactors, incremental features). Use two stages (`NNN-slug-deciding` with `Refs #NNN` →
  `NNN-slug-building` with `Closes #NNN`) only for _One-Way Doors_ (hard-to-reverse contracts or
  upfront consensus), and `stacked-block` for planned multi-PR blocks.
- **Atomic commits.** Conventional Commits, one unit of behavior per commit, each passing
  `npm run check` on its own so any commit can be bisected.
- **Separate refactors from behavior.** Follow Kent Beck's order: _preparatory_ commits refactor
  with no behavior change; _behavior_ commits are small and carry their tests. When implementing a
  spec, record evidence per rule in `What proves it`; new test names do not carry spec IDs. A single
  behavior commit is expected when no refactor is needed. If a message needs "and", split it;
  formatting and cleanup never ride along.
- **Plan before coding.** Map commits upfront so the PR's Commit map exposes missing criteria or
  tests early.
- **Linear history.** On working branches, never `git merge` or plain `git pull`; rebase instead.
- **Stacks.** When a lower branch changes, run `git rebase --update-refs` from the top branch (Git
  refuses to move a branch checked out in another worktree) and `git push --force-with-lease` each
  updated branch. Once a lower branch merges, run `git rebase --onto main <old-base> <branch>`
  before deleting `<old-base>`, point the PR at `main`, and force-push with lease.
