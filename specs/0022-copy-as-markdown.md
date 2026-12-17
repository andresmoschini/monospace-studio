---
id: 0022
title: Copy diagram as Markdown fenced code block
status: implemented
---

# 0022 — Copy diagram as Markdown fenced code block

## Scope

Replace the Canvas toolbar's **Copy diagram as text** control (`src/workspace/Toolbar.tsx`) with
**Copy as Markdown**, copying the complete rendered diagram wrapped in a fenced `text` code block so
users can paste diagrams directly into GitHub pull requests, issues, READMEs, and documentation.

- **Control replacement**: **Copy as Markdown** replaces **Copy diagram as text** in the Canvas
  section of `Toolbar.tsx` (single copy button; avoids toolbar clutter).
- **Availability**: disabled when there is no active session or the diagram has no shapes
  (`!hasShapes` or `outcome.picture === null`).
- **Format**: wraps the output of `renderCompleteDiagramText(session)` (the full-footprint diagram,
  independent of viewport scroll, origin, or zoom — spec 0009) as:

  ````markdown
  ```text
  <complete diagram>
  ```
  ````

  Implemented via a pure helper in `src/canvas/complete-text.ts` (for example
  `formatDiagramAsMarkdown(text)`).

- **Feedback & errors**: keeps temporary 2-second copied confirmation feedback (`useTimedFeedback`),
  clears any prior copy error on success, and surfaces clipboard failures as a visible error alert.
- **Plain-text file export unchanged**: **Save diagram as text** (spec 0007) in the File section
  continues downloading raw `.txt` without Markdown fences.
- **Alignment with spec 0009**: updates existing tests that verified complete-diagram copying via
  "Copy diagram as text" to exercise **Copy as Markdown** while preserving the `0009` criteria
  citations.

Issue: #61 (tracker #70).

## Acceptance criteria

- A1: The Canvas toolbar renders **Copy as Markdown** (replacing "Copy diagram as text") and
  disables it when there is no active session or the diagram has no shapes.
- A2: Activating **Copy as Markdown** writes ` ```text\n<complete diagram>\n``` ` (rendered over the
  complete diagram footprint, independent of viewport scroll or zoom) to the clipboard and displays
  temporary copied confirmation feedback.
- A3: **Save diagram as text** continues exporting raw plain text without Markdown fences.
- A4: Clipboard write failures surface a visible error alert without crashing or showing copied
  confirmation.

## Out of scope

- Keeping a second separate "Copy as plain text" toolbar button or split dropdown.
- Configurable fence language or alternate export formats (SVG, PNG, HTML).
