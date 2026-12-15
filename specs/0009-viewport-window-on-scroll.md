---
id: 0009
title: Size the render window to the screen and re-render on scroll
status: draft
---

# 0009 — Size the render window to the screen and re-render on scroll

## Scope

Building on spec 0003's session contracts, the page stops rendering into a fixed cell count. The
render window is the region of the diagram that fits the canvas space available on screen, rendered
exactly — no margin of off-screen cells around it. This is the terminal editor's model: the window
is the size of the interior on screen, its origin is the scroll origin, and the picture is rebuilt
whenever the origin moves. Spec 0008 (selection) builds on the window this spec defines, so it lands
first.

Window size is derived from measured inputs, never hard-coded: the canvas viewport's pixel size, the
current zoom's cell metrics (character width and line height measured from the rendered monospace
text itself, since the font stack resolves to a system font that varies by machine), the diagram's
padding, and the space the rulers take when they are shown. The window is
`ceil(availableWidth / characterWidth)` by `ceil(availableHeight / lineHeight)` cells: the visible
cells, plus the partial cell the ceiling covers at the far edge. That is the whole window — there is
no overscan beyond the visible region, so a scroll jump of any size costs the same single render of
the destination window as a one-cell step.

The window origin comes from the scroll position in pixels: `floor(scrollLeft / characterWidth)` by
`floor(scrollTop / lineHeight)`, clamped so the window stays within the scrollable content. At
scroll position zero the origin is `(0, 0)` and the window is the first screen. The scrollable
content, in cells from `(0, 0)`, extends at least to the first screen and at least to the diagram
extent estimated from `session.describe()`: each box's `at` plus `size`, each line's `at` plus its
length along its orientation, connector point endpoints at their coordinates, and reference
endpoints against the referenced shape expanded by their offset and standoff. The extent is
re-derived whenever a picture is rendered from a changed session, not only on session replacement.
The rendered slice sits in the scrollable content at its origin times the cell metrics, and the
sticky rulers align with it and label absolute diagram coordinates, so a scrolled window's rulers
are offset by the origin. The stored picture now carries its window rectangle beside `text` and
`owners`; `owners` stays indexed locally to the window, and the status bar reports the current
window's dimensions.

One entry point renders the current window: it computes the metrics, size, origin and extent through
a small pure helper (so component tests under jsdom can drive it with mocked measurements, the
precedent spec 0008 sets for its pointer helper), calls `session.render` once with that rectangle,
and stores the result. Every existing flow that renders — opening, session replacement, generation —
goes through it unchanged in behavior beyond the window it now asks for, and later specs' commands
(spec 0008's moves) render through it too. It runs when the session changes, when the canvas area
changes size (browser resize, zoom, the roadmap drawer opening or closing, the grid and rulers
toggle — anything that changes the measured viewport), and when the scroll origin cell changes.
Scroll-triggered renders are coalesced to the animation frame: at most one `session.render` per
frame, none at all while scrolling stays within the same origin cell, and exactly one — of the
destination window — for a jump of any distance.

`Copy diagram as text` is not a copy of the displayed picture: it renders the session over the
scrollable extent from `(0, 0)` and copies that, so it never silently clips to the visible region.
Spec 0007's plain-text download reuses the same complete-diagram render.

## Acceptance criteria

- A1: Given a measured viewport size, cell metrics, padding and ruler space, the window size helper
  answers `ceil(availableWidth / characterWidth)` by `ceil(availableHeight / lineHeight)` cells, and
  the answer changes when the zoom or the viewport size changes.
- A2: At scroll position zero the window origin is `(0, 0)` and its size is the first screen; a
  scroll position part-way through a cell still names that cell's origin.
- A3: The rectangle passed to `session.render` is exactly the visible window of A1 at the origin of
  A2, with no additional margin rows or columns.
- A4: Scrolling that keeps the same origin cell triggers no render; scrolling into a new origin cell
  triggers one render, coalesced to at most one per animation frame however many scroll events fire,
  and a jump to a distant origin triggers exactly one render, of that destination window.
- A5: A change in the canvas area — viewport resize, zoom change, roadmap drawer toggle, or grid and
  rulers toggle — re-renders with the window size derived from the new measurements.
- A6: The scrollable extent covers at least the first screen and at least the extent estimated from
  `describe()`, so a shape placed beyond the first screen is reachable by scrolling and an empty or
  small diagram opens on the first screen with nothing further to scroll to.
- A7: With the window scrolled away from `(0, 0)`, the rulers label the absolute diagram coordinates
  of the cells on screen, offset by the window origin.
- A8: The stored state and the status bar report the current window's origin and dimensions, and
  `owners` is sized to the current window's height by width.
- A9: `Copy diagram as text` copies a render over the full scrollable extent from `(0, 0)`, not the
  visible slice, including when the window is scrolled.
- A10: Replacing the session (spec 0003) and every other existing render flow render into the
  current window through the same entry point, with the extent re-derived from the new session.

## Out of scope

- Selection, moving shapes and undo/redo (spec 0008), which reuse this window; the display remains
  one monospace `<pre>` slice, and how a selection is highlighted on it is spec 0008's question.
- Opening and saving files (spec 0007), beyond the complete-diagram render that copy and download
  share.
- Any margin of off-screen cells around the visible window, and prefetching regions the user has not
  scrolled to.
- Reaching shapes at negative coordinates: the content still anchors at `(0, 0)` with the first
  screen there, as today.
- Guaranteeing that the estimated extent covers cells a connector route draws beyond every shape's
  and endpoint's declared extent; the estimate bounds how far the scrollbars travel, never what a
  rendered window shows inside them, and covering routes exactly needs the footprint the terminal
  editor measures internally, which `monospace-wasm` does not yet expose.
