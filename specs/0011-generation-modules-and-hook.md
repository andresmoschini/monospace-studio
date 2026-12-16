---
id: 0011
title: Generation modules and hook without behavior change
status: implemented
---

# 0011 — Generation modules and hook without behavior change

## Scope

Split the prompt-to-diagram generation code into small modules under `src/generation/` — pure
candidate cleanup and diagnostics, validation over the `DiagramSession` port, a client that owns the
fetch and the single repair round, and a `useGeneration` hook that owns the generation UI state as a
small reducer — replacing the single `src/generate.ts` file. Dependencies are explicit at the
composition root: validation and the client receive the session opener and the fetch function as
required parameters and contain no defaults pointing at concrete adapters or globals. `App.tsx`
keeps owning session adoption rendering and passes the hook the session opener, the mount guard from
the session lifecycle hook, and the replacement callback; the prompt text stays ordinary form state
beside the reducer. There is no observable behavior change: same endpoint and payloads, same
validation rules and proof window, same single repair round, same error strings, same telemetry
badge rules, same preservation of the current picture on any failure. The structure described here
lives only in this spec; the behavior specs for generation (0006) and viewport (0009) are not
amended to inventory source files.

## Acceptance criteria

- A1: `candidate.ts` and `diagnostics.ts` are pure: `candidate.ts` imports nothing, `diagnostics.ts`
  imports only candidate helpers, neither touches DOM, network, React or sessions, and both are
  listed in the lint guard for pure modules in the same commit that creates them.
- A2: Validation preserves its flow and refusals: unparseable candidates are refused raw; cleaned
  candidates are refused with the serialized form exactly when cleaning changed the reference;
  diagnostics are joined with `"; "`; the proof render uses a bounded window (at most 65535 cells
  per axis and 4096 cells total, refusing larger footprints) and frees the trial session on refusal
  or throw while handing ownership to the caller on success.
- A3: `validateCandidate` and `generateFromPrompt` receive `openSession` (and the client also
  `fetchFn`) as required dependencies; no module under `src/generation/` imports
  `src/session/wasm-session.ts` or the `monospace-wasm` package, and the concrete defaults live only
  at the composition root in `App.tsx`.
- A4: The client preserves the wire behavior: POST to `/api/generate` with `{ prompt }`, exactly one
  repair round carrying `{ prompt, repair }`, telemetry taken from the response that produced the
  accepted candidate, and the existing error strings for unreachable service, non-OK status, invalid
  response, over-limit finish and empty candidate.
- A5: The generation reducer preserves the badge rules: `started` keeps the previous telemetry and
  clears the error; `succeeded` is dispatched only after a successful session adoption and sets
  telemetry while stopping the spinner; `failed` sets the error, stops the spinner and keeps the
  previous telemetry; `cleared` runs only inside the adoption funnel after a successful adoption and
  resets error and telemetry.
- A6: An empty or whitespace-only prompt emits no request and sets the length error built from
  `MAX_PROMPT_LENGTH`; submitting while a request is in flight emits no second request.
- A7: Unmounting during an in-flight generation frees a successful candidate session exactly once,
  never calls the replacement callback, and dispatches nothing afterwards, using the mount guard
  injected from the session lifecycle hook as the single guard.
- A8: The replacement callback contract is explicit: when it returns `false` it has already freed
  the candidate session, the hook records no telemetry, keeps the previous badge, and sets no
  generation error (an adoption render failure surfaces through the render outcome error channel).
- A9: The generation test suite is split by module with every pre-existing assertion and spec
  citation preserved, shared fixtures defined once under `src/test/support/`, and the hook tests
  citing the generation criteria they exercise.

## Out of scope

- Cabling replace/mutate funnels for future file-open or editing flows; the generation adoption
  funnel stays internal to the hook until a second caller exists.
- Amending specs 0006 or 0009 with implementation structure; behavior there is unchanged and remains
  the reference.
- Changing validation rules, the proof-window bounds, error strings, telemetry computation, or the
  single-repair-round policy.
- Extracting the render pipeline or scheduler from `App.tsx`; the adoption render callback passed
  through the session hook is unchanged.
