---
id: 0018
title: Prompt bar ergonomics and starter prompt examples
status: implemented
---

# 0018 — Prompt bar ergonomics and starter prompt examples

## Scope

Improve the prompt bar (spec 0006, `src/workspace/PromptBar.tsx`, `src/styles/prompt.css`,
`src/styles/responsive.css`) so the primary prompt workflow feels responsive on desktop and mobile
and first-time visitors can try representative diagram prompts in one click:

- **Telemetry layout**: move `.generation-telemetry` (`data-testid="generation-telemetry"`) out of
  `.prompt-bar-main` into its own row below `.prompt-bar-main` (alongside `.prompt-loading` and
  `.prompt-error`), so the prompt `<textarea>` keeps its width before and after a generation
  succeeds at both desktop and mobile widths. The badge text content
  (`model · latencyMs · tokens/s`) and clearing rules (specs 0008, 0012–0014) stay unchanged.
- **Enter to submit**: pressing `Enter` without `Shift` inside `#diagram-prompt` submits the form
  through the exact same submit path as clicking **Generate diagram** (reusing validation and the
  `isGenerating` guard against double submission). `Shift+Enter` keeps inserting a newline.
- **Generating spinner**: while `isGenerating` is `true`, render a CSS-only spinner
  (`aria-hidden="true"`, `data-testid="prompt-spinner"`) inside the existing `.prompt-loading`
  (`role="status"`) line. Under `@media (prefers-reduced-motion: reduce)`, disable the spinning
  animation. The spinner is absent once generation settles (success or error) and does not duplicate
  the accessible status announcement.
- **Starter prompt examples** (issue #60): render a compact row of 3–4 clickable example prompt
  chips below `.prompt-bar-main` covering distinct diagram patterns (for example: a service flow, a
  sequence diagram, and a tree/hierarchy). Clicking a chip **populates the prompt textarea and
  focuses it without auto-submitting**, allowing the visitor to inspect or tweak the prompt before
  pressing Enter or Generate. Chips are disabled while `isGenerating` is `true` and wrap cleanly on
  narrow screens.

Issues: #20, #60 (tracker #70).

## Acceptance criteria

- A1: `.generation-telemetry` renders outside `.prompt-bar-main` (as its own row under the main
  input row), preserving `data-testid="generation-telemetry"` and its `model · latencyMs · tokens/s`
  text content without shrinking the prompt textarea row.
- A2: Pressing `Enter` without `Shift` in `#diagram-prompt` submits the generation once through the
  same handler (including empty-prompt validation and the `isGenerating` guard); `Shift+Enter`
  inserts a newline without submitting.
- A3: A spinner (`data-testid="prompt-spinner"`, `aria-hidden="true"`) renders inside
  `.prompt-loading` only while `isGenerating` is `true`, disappears after success or error, and has
  a `prefers-reduced-motion: reduce` rule disabling rotation in CSS.
- A4: At least three clickable starter prompt chips render in the prompt bar; clicking a chip fills
  `#diagram-prompt` with that example's text and focuses the textarea **without** triggering a
  generation request.
- A5: Starter prompt chips are disabled while `isGenerating` is `true` and re-enabled once
  generation settles.

## Out of scope

- Auto-submitting when clicking an example chip.
- Growing textarea, character counter, elapsed-time indicator, or cancel button (belongs to latency
  work, issue #21).
- Changing the `/api/generate` wire contract or telemetry fields.
- Adding runtime dependencies.
