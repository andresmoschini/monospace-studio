---
id: 0000
title: Template spec
status: draft
---

# 0000 — Template spec

Copy this file to a new `NNNN-a-short-slug.md`, renumber the `id` to match the filename, and rewrite
every section. The `spec` gate step checks the shape described here, so a copy that is renumbered
but not renamed in the frontmatter fails the gate until the two agree.

## Scope

One specification per change, kept in `specs/` beside the code it describes. The frontmatter carries
only `id`, `status` and `title`; the body carries `## Scope`, `## Acceptance criteria` and
`## Out of scope` — those three headings, spelled that way, are what the gate looks for.

## Acceptance criteria

- A1: Replace this example criterion with the first verifiable outcome of the real spec.

Criteria are numbered `A1`, `A2`, … in order, one per line, and each one is a single verifiable
statement. While the status is `draft` nothing else is owed. Once the spec is `accepted` or
`implemented`, every criterion must be cited by a test as `NNNN-A1` — in the test's name is the
natural place — and a test may only cite criteria that exist. The gate's `spec` step enforces both
directions; whether the criteria are the right ones remains a reviewer's question.

Status moves in one direction: `draft`, then `accepted`, then `implemented`. `superseded` closes a
spec that a newer one replaces, and owes no citations — it is history.

## Out of scope

- Tasks, estimates and design alternatives: a spec here says what will be true and what will not,
  not in what order the work happens or how it was decided.
