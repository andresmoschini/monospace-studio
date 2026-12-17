---
id: 0016
title: Highlight the selected shape on the canvas
status: implemented
---

# 0016 — Highlight the selected shape on the canvas

## Scope

The selected shape from spec 0008 is shown today only as text in the left toolbar ("Selected shape:
N"). The canvas gains a visual selection indicator that highlights every visible cell owned by the
selected shape in the current render window (spec 0009). Nothing here reimplements domain logic or
changes `monospace-wasm`: the single source of truth is `owners[row][column]` from the current
`RenderedPicture`, the same ownership grid used to answer clicks in spec 0008 and the same rule used
by the `monospace` terminal editor ("a selected shape is not a second drawing").

Highlighting works automatically for every shape kind — filled boxes (border, interior, and text),
hollow boxes (border and text), lines, and routed multi-segment connectors — because `owners`
already records the front-most shape that decided each cell. Cells occluded by another shape in
front, or lying outside the current render window, are not owned by the selected shape in the
current window and are not highlighted.

Rendering uses inline `<mark className="diagram-selection">` runs inside
`<pre className="diagram-canvas" data-testid="diagram-output">` rather than a positioned overlay:

- A pure helper in `src/canvas/selection.ts` splits `(pictureText, owners, selectedShapeId)` per
  line by Unicode code point (`Array.from(line)`, keeping a 1:1 correspondence with `owners`
  columns) and merges contiguous cells on each row with the same selected state into runs, keeping
  newlines exact.
- When `selectedShapeId` is `null` (or when no cell in the current window is owned by
  `selectedShapeId`), `<pre data-testid="diagram-output">` renders plain text with zero `<mark>`
  elements.
- Because the highlighted text lives inside `<pre>`, character alignment stays exact at every zoom
  level (`75%`–`150%`) and scroll offset, `diagram-output.textContent` stays identical to the
  rendered picture text, plain-text copy stays clean, and clicking inside a `<mark>` still bubbles
  to `<pre onClick={handlePress}>` where `event.currentTarget` is `<pre>`.
- Visual treatment in `src/styles/canvas.css` uses the studio's existing sky accent as a soft tint:
  `background: rgba(56, 189, 248, 0.22)`, `color: #e0f2fe`, and `padding-block: 0.08em` (on inline
  elements, vertical padding closes the `line-height: 1.15` seam between rows without changing
  line-box height or glyph metrics). Metric-changing properties (`font-weight`, `padding-inline`,
  `border`, `letter-spacing`) are forbidden on `.diagram-selection`.

The highlight is presentation only and follows every selection transition defined by specs 0008 and
0012–0014: selecting, deselecting, moving, undo/redo follow, scroll/resize re-renders, Clear,
generation (replace or keep), and session replacement (such as opening a JSON file).

## Acceptance criteria

- A1: Selecting a shape highlights every cell in the current render window whose entry in
  `owners[row][column]` equals `selectedShapeId` using inline `.diagram-selection` elements inside
  `<pre data-testid="diagram-output">` without altering `diagram-output.textContent`; clicking an
  unowned cell clears the highlight.
- A2: Moving the selected shape or stepping through undo and redo updates the highlight to match the
  shape's newly owned cells, switches it when undo or redo follows a different shape, and clears it
  when selection clears.
- A3: Scrolling or resizing the viewport updates the highlight to the shape's visible owned cells in
  the new render window, renders no highlight elements while none of the shape's owned cells are in
  the window, and restores the highlight when the shape re-enters the window.
- A4: Clearing the canvas (spec 0012), generating into the canvas (specs 0013 and 0014), or
  replacing the session (such as opening a JSON file, spec 0007) clears the highlight together with
  the selection.
- A5: When no shape is selected, `<pre data-testid="diagram-output">` renders no highlight elements,
  and clicking a highlighted cell still resolves and dispatches the exact cell coordinates to
  `onCellPress`.

## Out of scope

- Off-screen selection indicators, bounding boxes, or resize/drag handles (issues #39 and #40).
- Multi-selection or hover preview highlighting of unselected shapes.
- Hover cursor changes over selectable cells (spec 0017).
- Changes to `monospace-wasm` or per-shape geometry APIs.
