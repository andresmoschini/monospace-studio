---
name: decide-spec
description: >-
  Draft and agree on a Monospace Studio specification before implementing a One-Way Door. Use when
  starting or continuing the deciding stage of a change that needs design agreement before code.
---

# Deciding Stage: Specification

Follow [AGENTS.md](../../../AGENTS.md), [CONTRIBUTING.md](../../../CONTRIBUTING.md), and the format
and lifecycle in [specs/README.md](../../../specs/README.md).

1. Find the GitHub issue, or create it if missing before adding a spec to the repository. Use its
   number and title slug for `specs/NNN-slug.md` and the `NNN-slug-deciding` branch.
2. Read the relevant living docs: [architecture](../../../docs/architecture.md),
   [canvas and editing](../../../docs/canvas-and-editing.md),
   [workspace and I/O](../../../docs/workspace-and-io.md), and
   [AI generation](../../../docs/ai-generation.md). Draft the spec with `status: draft`, a `date`,
   and no PR fields. Use the standard sections to record decisions and rejected alternatives,
   identify the owning sections in `Docs slice`, and plan a check for each numbered behavior in
   `What proves it`. Agree on the decisions with the maintainer.
3. Stage the new spec so the gate can discover it. Use `node tools/gate.mjs check spec` while
   iterating and `npm run verify` before committing or opening the PR. The latter runs fix and
   `npm run check`, the full gate also used by CI and pre-commit.
4. Fill every section of the [PR template](../../../.github/pull_request_template.md), include
   `Refs #NNN`, and open the deciding PR with `gh pr create --body-file <utf8-file>`. After
   agreement and once GitHub assigns the PR number, change the spec to `status: agreed` and set
   `decided` to that actual quoted `#PR` in the same PR before merge. Resolve all `_pending_`
   decisions, leave `implemented` absent, and verify, commit, and push the update.
5. If abandoning the spec, set `status: abandoned` and record why in `The decision`. Omit both PR
   fields when abandoning from `draft`; preserve the original `decided` when abandoning from
   `agreed`, with `implemented` still absent.
