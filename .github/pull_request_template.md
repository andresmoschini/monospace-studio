<!-- markdownlint-configure-file { "MD041": false } -->
<!-- A pull request body is not a document: its title is the pull request's, and a top-level heading
     here renders oversized on GitHub. Every other rule still applies. -->

<!--
  Before opening: `npm run fix`, then `npm run check`. A red gate costs a rewrite; `fix` is cheap.

  Every section stays. A section with nothing to say says "None." — a missing section reads as an
  oversight and costs the reviewer a question, where "None." is an answer.
  Strip these HTML comments before submitting so future readers do not pay for them.
-->

## Spec

<!-- The specification this serves, as `specs/NNNN-slug.md`, or "None — <reason>": a change with no
     spec says so in so many words rather than leaving it to be inferred. When the spec carries
     acceptance criteria, they are the checklist the Verified section answers to. -->

## What changes

<!-- One or two lines. What is different after this merges, in behavior a person can see. -->

## Why now

<!-- What forced it. A bug report, a decision that had to be made, a dependency that stopped doing
     its job: name the forcing reason so it can be argued with. -->

## Commit map

<!-- Each commit, marked preparatory (refactor, no behavior change) or behavior, with the spec
     criterion and the test that covers it when serving a spec. A single behavior commit is expected
     when no refactor is needed. A criterion with no commit, or a behavior commit with no test, is
     the gap this list exists to show. -->

## Verified

<!-- What was run, and what was observed — not what is expected to happen. Say whether the gate was
     green, and for a new gate step, the run where it was made to fail on purpose and the run where
     it was restored. -->

## Blast radius

<!-- What breaks for someone who pulls this: a dependency that moved, a command that was renamed, a
     configuration file whose meaning changed. "Nothing; it is additive." is common and is worth
     stating rather than leaving to be inferred. -->
