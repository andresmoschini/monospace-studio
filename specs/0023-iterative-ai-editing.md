---
id: 0023
title: Iterative AI editing — modify the current diagram from a prompt
status: implemented
---

# 0023 — Iterative AI editing — modify the current diagram from a prompt

## Scope

Extend prompt generation (specs 0006, 0013, 0014, 0015) so users can ask the AI to **modify the
current diagram** iteratively in natural language (for example, "add a Cache box between API and DB"
or "rename Auth to Identity"), rather than only generating from scratch or appending a separate
drawing below the occupied footprint.

- **3-mode selector in `PromptBar.tsx`** (replaces the **Keep current drawing** checkbox from spec
  0014):
  - **`modify` ("Modify")**: sends `currentDiagram` (`session.serialize()`) to `POST /api/generate`
    so the model edits the existing diagram; applies the validated candidate via
    `replaceWithCandidate` (`clear` + `import`, with `undo()` rollback if `import` throws, per spec
    0013).
  - **`add` ("Add")**: preserves specs 0014 and 0015 — sends `occupied` (`session.footprint()`) and
    applies via `importCandidate` (`import` only).
  - **`replace` ("Replace")**: generates from scratch — sends neither `currentDiagram` nor
    `occupied`, and applies via `replaceWithCandidate` (`clear` + `import`).
- **Smart default & empty-canvas behavior**:
  - Defaults to **`modify`** whenever the active diagram has shapes (`hasShapes === true`).
  - When the canvas is empty (`hasShapes === false`), `modify` and `add` are disabled (or resolve to
    `replace`) and the effective mode is **`replace`**.
  - The mode is captured at submit time (changing the selector while a request is in flight does not
    alter how the in-flight response is applied). Switching modes starts no request.
  - Component state only (no `localStorage` or URL persistence).
- **Wire contract (`shared/generate-contract.ts`)**:
  - Add optional `currentDiagram?: string` to `GenerateRequestBody`, plus
    `MAX_CURRENT_DIAGRAM_LENGTH = 20_000` (matching `MAX_REPAIR_CANDIDATE_LENGTH`).
- **Worker validation & prompt construction (`worker/handler.ts`, `worker/prompt.ts`)**:
  - Reject with HTTP `400` before calling the upstream provider if `currentDiagram` is present and:
    - not a non-empty string, or
    - longer than `MAX_CURRENT_DIAGRAM_LENGTH`, or
    - fails `JSON.parse` or does not parse to a plain object with an array `shapes` property, or
    - is combined with `occupied` in the same request (mutually exclusive modes).
  - Never log or store `currentDiagram` content (preserving spec 0006 privacy guarantees).
  - In `buildMessages`, when `currentDiagram` is valid, append an editing instruction block (for
    example `<current_diagram>` containing the JSON and instructing the model to return the full
    updated `Description`, preserving untouched shapes/connections unless asked to change them).
    Inherited automatically on the repair round. Messages without `currentDiagram` and without
    `occupied` remain identical to today's.
- **Client flow (`src/generation/client.ts`, `src/generation/use-generation.ts`, `src/App.tsx`)**:
  - In `modify` mode (when a live session with shapes exists), capture `session.serialize()` at
    submit time and pass it as `currentDiagram` on both the initial request and any repair request
    (omitting `occupied`).
  - In `add` mode, send `occupied` (omitting `currentDiagram`).
  - In `replace` mode (or when no live session exists), send neither.
  - Preserves spec 0013 rollback, empty-candidate (`shapes: []`), scroll-preservation, and telemetry
    rules.
- **Spec 0014 alignment**: supersedes the checkbox UI of spec 0014 with the 3-mode selector while
  retaining the `add` mode semantics; existing spec 0014/0015 tests are updated to select `add`, and
  spec 0013 replace-from-scratch tests select `replace` where they assert no `currentDiagram`.

Issue: #63 (tracker #70).

## Acceptance criteria

- A1: `PromptBar` renders a 3-mode selector (**Modify**, **Add**, **Replace**) replacing the Keep
  checkbox; **Modify** is active by default when the canvas has shapes, **Replace** is effective
  when the canvas is empty, changing mode triggers no request, and the selected mode is captured at
  submit time.
- A2: In **Modify** mode on a non-empty live session, the client sends `currentDiagram` (and omits
  `occupied`) on both initial and repair requests, and applies the validated candidate via `clear` +
  `import` (preserving viewport scroll, clearing selection, and rolling back `clear` on `import`
  throw).
- A3: In **Add** mode, the client sends `occupied` (and omits `currentDiagram`) and applies via
  `import` only; in **Replace** mode, it sends neither and applies via `clear` + `import`.
- A4: The Worker rejects invalid `currentDiagram` values (non-string, empty, > 20,000 chars, invalid
  JSON, non-object or missing `shapes` array) and rejects requests containing both `currentDiagram`
  and `occupied` with HTTP `400` before calling the upstream provider.
- A5: `buildMessages` injects the `<current_diagram>` editing block only when `currentDiagram` is
  present (preserving it on the repair round), while leaving messages without `currentDiagram`
  unchanged.

## Out of scope

- Partial JSON patch/diff protocols (the model returns a full valid `Description` matching the
  strict `json_schema`).
- Multi-turn chat history across generations.
- Concurrent canvas/file edit locking while `isGenerating === true` (issue #66).
- Persisting the selected mode across reloads.
