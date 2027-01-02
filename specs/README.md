# Specifications

One file per One-Way Door change: `specs/NNN-slug.md`, where `NNN` is the number of the GitHub issue
the change implements and `slug` is that issue's title in kebab-case (up to forty characters).
Create the issue before adding the spec to the repository if one does not exist yet.

**A spec is written when a change has a decision to agree before the code, and not otherwise.** A
reversible change (Two-Way Door) is a single-stage branch and pull request: update any changed rules
in `docs/` in the same increment, and record the reasoning in the pull request's `## The decision`
section. See [`CONTRIBUTING.md`](../CONTRIBUTING.md) for Studio's rules and
[Monospace's workflow guide](https://github.com/andresmoschini/monospace/blob/main/docs/workflow.md)
for the shared philosophy.

## What a spec is not

- **Not a living specification.** Current behavior and architecture live in four living documents:
  - [`docs/architecture.md`](../docs/architecture.md) — runtime composition, module layers, state
    ownership, `monospace-wasm` boundary, quality guardrails, and testing seams.
  - [`docs/canvas-and-editing.md`](../docs/canvas-and-editing.md) — free camera, viewport, rulers,
    pointer manipulation, creation tools, connector editor, and keyboard shortcuts.
  - [`docs/workspace-and-io.md`](../docs/workspace-and-io.md) — workspace chrome, About panel,
    startup/autosave, file I/O, `#d=` URL sharing, SEO/pre-render, and manual verification.
  - [`docs/ai-generation.md`](../docs/ai-generation.md) — AI modal, generation modes and profiles,
    mutation guard, telemetry, and Cloudflare Worker `/api/*` contract.
  - Underlying diagram and editing semantics belong to the parent `monospace` repository
    (`docs/model.md`, `docs/diagram-model.md`, `docs/editing-model.md`) and are never restated here.
- **Not a substitute for amending living docs.** If a change needs a rule the living docs lack (or
  changes an existing rule), **amend the living doc in the same increment** and list the touched
  sections in `## Docs slice`. Do not leave a rule where only this change's author will read it: the
  next change reads `docs/`, not old specs.
- **Not a decision record for module internals.** Decisions local to one module outlive the change
  in that module's header JSDoc/TSDoc (`Design notes`), not in `specs/` or numbered ADRs.
- **Not a task list.** It describes the agreed end state, not implementation steps or checkboxes.

## Frontmatter

Use `date` (`YYYY-MM-DD`) in every state. Quote PR references with matching double or single quotes:
YAML treats an unquoted `#220` after a space as a comment. Use actual PR numbers.

### Draft

```yaml
---
status: draft
date: 2027-01-05
---
```

### Agreed

Once the deciding PR has a number, record it in that PR before merge.

```yaml
---
status: agreed
date: 2027-01-05
decided: "#220"
---
```

### Implemented

Complete the evidence and record the building PR before merge. If one PR carries both the agreement
and implementation, use its number for both fields.

```yaml
---
status: implemented
date: 2027-01-05
decided: "#220"
implemented: "#221"
---
```

### Abandoned

Record the reason in `The decision`. From `draft`, omit both PR fields:

```yaml
---
status: abandoned
date: 2027-01-05
---
```

From `agreed`, preserve the original decision PR:

```yaml
---
status: abandoned
date: 2027-01-05
decided: "#220"
---
```

| Status        | `decided`                 | `implemented` |
| ------------- | ------------------------- | ------------- |
| `draft`       | forbidden                 | forbidden     |
| `agreed`      | required                  | forbidden     |
| `implemented` | required                  | required      |
| `abandoned`   | only if previously agreed | forbidden     |

`npm run check`'s `spec` step enforces this table on tracked specs (`git ls-files`) and refuses any
spec containing literal `_pending_` once its status is `agreed` or `implemented`. Reviewers check
history, including whether an abandoned spec retained its decision PR.

## The sections, and the question each answers

| Section             | Question                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `## Why now`        | What does this unlock, and why this cut before others?                                                |
| `## Scope`          | `In` (what exists when done) and `Out` (what is deliberately excluded and where it lives instead).    |
| `## The decision`   | What was decided, and why not the rejected alternative?                                               |
| `## Docs slice`     | Which sections of which living doc in `docs/` this change amends in the same increment.               |
| `## Public surface` | Observable surface: UI controls, shortcuts, `/api/*`, `localStorage`, `#d=`, env vars, or TS exports. |
| `## Behavior`       | Numbered rules, each testable on its own.                                                             |
| `## Examples`       | Concrete inputs or interactions and expected outcomes. These guide the tests.                         |
| `## What proves it` | Which Vitest, Worker, or gate tests hold each rule (populated when implemented).                      |
| `## Open questions` | Questions that surfaced and remain outside this change.                                               |

Where examples have not yet been executed against live code, state so explicitly: _"None of it has
been observed: it is what the acceptance suite checks, not the record of a run."_

## Evidence for each rule

In `What proves it`, describe the planned check for each numbered behavior at agreement. Before
marking the spec implemented, identify the actual test by file and name or record a manual check
with steps, expected outcome and observed result. Illustrative example:

| Behavior | Evidence                                                                              |
| -------- | ------------------------------------------------------------------------------------- |
| B1       | `example.test.ts` — “restores a valid draft”                                          |
| B2       | Manual: save, reload offline. Expected: drawing restored. Observed: drawing restored. |

Reviewers check completeness and relevance. Keep evidence as a record of that PR. Later test renames
do not require updating old specs or embedding IDs in test names.

## Writing the decision

Write each decision as a bolded question on its own line followed by one paragraph:

```markdown
**D1 — Keep the About panel mounted with `inert` when closed.**

**Answer:** Keep `<aside id="about-drawer">` mounted with the HTML `inert` attribute and
visually-hidden styling instead of unmounting it. **Why not** conditional unmounting: unmounting
removes semantic content from the DOM for crawlers and screen-reader landmarks, and breaks focus
anchor stability.
```

- **`Why not` is mandatory.** Without a rejected alternative, it is a rule in `## Behavior`, not a
  decision.
- **Unanswered decisions read `_pending_` literally.** The `spec` gate step rejects `_pending_`
  whenever `status` is `agreed` or `implemented`.
- **More than seven decisions** is a cue to consider splitting the change.

## The 300-line signal

Three hundred lines (excluding fenced diagrams and code snippets) is a signal to ask: **would
splitting this produce two independently defensible changes?** If yes, split it. If no, keep it
together and add one or two sentences in `## Why now` or `## Scope` explaining why. Never compress
readable prose just to hit a line count.

## A spec is never deleted or amended as a living doc

An implemented spec is **history**. Extending or replacing what it describes happens in the living
docs (`docs/*.md`) — and, if the new change is a One-Way Door, in a **new spec**. Never flip a new
implemented spec to `superseded` or rewrite its behavior in place. Fixing a typo or a broken link in
place is fine.

## Legacy archive (`0001`–`0053`) and numbering

Specs `0001` through `0053` were written under Studio's earlier sequential format (`id`/`title`/
`status`, `Scope`/`Acceptance criteria`/`Out of scope`, and `superseded` statuses). They are
preserved verbatim as a frozen historical archive and are **not** rewritten to the newer schema.

New specs use the GitHub issue number (`NNN-slug.md`), so gaps in numbering are normal and expected.
The `spec` gate step rejects two specs claiming the same number (normalizing leading zeros, so `54-`
and `0054-` collide) and leaves gaps alone.
