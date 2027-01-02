---
name: build-change
description: >-
  Implement an agreed Monospace Studio One-Way Door on its building branch after the deciding PR
  merges. Use to deliver the agreed rules, their evidence, and the living-doc amendments.
---

# Building Stage: Implementation

Follow [AGENTS.md](../../../AGENTS.md), [CONTRIBUTING.md](../../../CONTRIBUTING.md), and
[specs/README.md](../../../specs/README.md).

1. Confirm the deciding PR merged and `specs/NNN-slug.md` is `agreed`. Create or resume
   `NNN-slug-building` from the agreed base. Read the spec and the relevant living docs:
   [architecture](../../../docs/architecture.md),
   [canvas and editing](../../../docs/canvas-and-editing.md),
   [workspace and I/O](../../../docs/workspace-and-io.md), and
   [AI generation](../../../docs/ai-generation.md). Stop and raise any disagreement with the code or
   living docs before implementing.
2. Implement the agreed rules in atomic commits, separating preparatory refactors from behavior
   changes with their tests. Amend the owning living sections in the building PR. Fill every section
   of the [PR template](../../../.github/pull_request_template.md), link the amended sections in
   `Docs slice`, and include `Closes #NNN`.
3. Before marking the spec implemented, complete `What proves it` for every numbered rule in both
   the spec and PR: name the actual test and file, or give manual steps, expected outcome, and
   observed result. Use `node tools/gate.mjs check spec` for focused feedback and `npm run verify`
   before each commit and before opening the PR. The full gate is `npm run check`, also run by CI
   and pre-commit.
4. Open the building PR with `gh pr create --body-file <utf8-file>`. Until GitHub assigns a number,
   keep `status: agreed` and omit `implemented`. Once evidence and the PR number are in hand, set
   `status: implemented`, preserve the original `decided`, and set `implemented` to the actual
   quoted building `#PR`. Verify, commit, and push the update in that PR before merge.
