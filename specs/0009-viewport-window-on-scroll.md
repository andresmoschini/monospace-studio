---
id: 0009
title: Size the render window to the screen and re-render on scroll
status: implemented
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

The window origin comes from the scroll position in pixels relative to the content minimum: for
nonnegative content `floor(scrollLeft / characterWidth)` by `floor(scrollTop / lineHeight)`, clamped
so the window stays within the scrollable content; spec 0030 supersedes this for negative
coordinates. At scroll position zero the origin is the content minimum, which is `(0, 0)` for
nonnegative content, and the window is the first screen. For nonnegative content the scrollable
content, in cells from `(0, 0)`, covers at least the diagram's footprint anchored at `(0, 0)`, and
only grows beyond the viewport when that footprint extends past what fits completely on screen — so
the ceiling used to paint partial edge cells does not introduce spurious scrollbars on an empty or
small diagram; spec 0030 extends these bounds and scroll rules to negative coordinates. The
footprint is asked from the session itself — every stamped cell, connector routes included — through
the footprint surface `monospace-wasm` gains for this spec (andresmoschini/monospace#479), and the
pinned `monospace-wasm` release is bumped to one carrying it before this spec is implemented; no
client-side geometry estimates it. The footprint is re-asked whenever a picture is rendered from a
changed session, not only on session replacement. The rendered slice sits in the scrollable content
at its origin times the cell metrics (relative to the content minimum per spec 0030), and the sticky
rulers align with it and label absolute diagram coordinates, so a scrolled window's rulers are
offset relative to the content minimum (spec 0030 supersedes the ruler offset and signed row-ruler
sizing); row-ruler width is sized to the scrollable extent so scrolling across digit boundaries
(such as row 99 to 100) does not shift the available canvas width mid-scroll. The stored picture now
carries its window rectangle beside `text` and `owners`; `owners` stays indexed locally to the
window, and the status bar reports the current window's dimensions.

One entry point renders the current window: it computes the metrics, size, origin and extent through
a small pure helper (so component tests under jsdom can drive it with mocked measurements, the
precedent spec 0008 sets for its pointer helper), calls `session.render` once with that rectangle,
and stores the result. Every existing flow that renders — opening, session replacement, generation —
goes through it unchanged in behavior beyond the window it now asks for, and later specs' commands
(spec 0008's moves) render through it too. Replacing the session resets the origin to `(0, 0)` and
the scroll position to display it (spec 0030), as opening a file does in the terminal editor. The
entry point also runs when the canvas area changes size (browser resize, zoom, the roadmap drawer
opening or closing, the grid and rulers toggle — anything that changes the measured viewport); a
size or zoom change keeps the current origin cell, clamped to the new extent and window, and sets
the pixel scroll to that origin times the new cell metrics, rather than keeping the pixel scroll and
landing on another cell. When a session mutation shrinks the footprint and pulls the maximum
scrollable origin below the current origin, the entry point likewise clamps the origin and updates
the pixel scroll position to match. It runs, finally, when the scroll origin cell changes.
Scroll-triggered renders are coalesced to the animation frame: at most one `session.render` per
frame, none at all while scrolling stays within the same origin cell, and exactly one — of the
destination window — for a jump of any distance.

`Copy diagram as text` is not a copy of the displayed picture and does not pad to the current
viewport: it asks `session.footprint()`, returns the empty string `""` when the diagram is empty
(`null`), and otherwise renders the session over the footprint's tight bounding box (`min` through
`max`, matching the terminal editor's text export) so the copied text never clips to the visible
region and does not vary with browser window size or zoom. If a diagram's footprint span exceeds the
width or height `WindowRect` accepts (`u16::MAX` cells on an axis), `session.render` throws and the
error surfaces through spec 0003's alert lifecycle. Spec 0007's plain-text download reuses the same
complete-diagram render.

## Acceptance criteria

- A1: Given a measured viewport size, cell metrics, padding and ruler space, the window size helper
  answers `ceil(availableWidth / characterWidth)` by `ceil(availableHeight / lineHeight)` cells, and
  the answer changes when the zoom or the viewport size changes.
- A2: For nonnegative content, at scroll position zero the window origin is `(0, 0)` and its size is
  the first screen (spec 0030 supersedes this for negative coordinates); a scroll position part-way
  through a cell still names that cell's origin.
- A3: The rectangle passed to `session.render` is exactly the visible window of A1 at the origin of
  A2, with no additional margin rows or columns.
- A4: Scrolling that keeps the same origin cell triggers no render; scrolling into a new origin cell
  triggers one render, coalesced to at most one per animation frame however many scroll events fire,
  and a jump to a distant origin triggers exactly one render, of that destination window.
- A5: A change in the canvas area — viewport resize, zoom change, roadmap drawer toggle, or grid and
  rulers toggle — re-renders with the window size derived from the new measurements, preserving the
  current origin cell (clamped to the new extent and window) instead of the pixel scroll position.
- A6: For nonnegative content (spec 0030 extends bounds to negative coordinates), the scrollable
  content covers every stamped cell (connector route cells included) by combining the session's
  footprint with the first screen anchored at `(0, 0)`, while keeping the scrollable area within the
  viewport — with no spurious scrollbars — whenever the diagram is empty or fits completely on the
  first screen.
- A7: With the window scrolled away from `(0, 0)` (or, per spec 0030, from the content minimum), the
  rulers label the absolute diagram coordinates of the cells on screen, offset relative to the
  content minimum, without changing the row-ruler width during scrolling; spec 0030 supersedes the
  ruler offset and signed row-ruler sizing.
- A8: The stored state and the status bar report the current window's origin and dimensions, and
  `owners` is sized to the current window's height by width.
- A9: `Copy diagram as text` renders the session over its `footprint()` tight bounding box —
  independent of scroll position, viewport size and zoom — and copies `""` for an empty diagram.
- A10: Replacing the session (spec 0003) and every other existing render flow render into the
  current window through the same entry point, with the footprint re-asked from the new session;
  replacement also resets the origin to `(0, 0)` and the scroll position to display it (spec 0030).

## Out of scope

- Selection, moving shapes and undo/redo (spec 0008), which reuse this window; the display remains
  one monospace `<pre>` slice, and how a selection is presented is spec 0008's question.
- Opening and saving files (spec 0007), beyond the complete-diagram render that copy and download
  share.
- Any margin of off-screen cells around the visible window, and prefetching regions the user has not
  scrolled to.
- Reaching shapes at negative coordinates; spec 0030 extends the bounds and scroll behavior below
  and left of the origin.
- Estimating the extent from `describe()` or any other client-side geometry, and everything that
  estimate would miss (connector routes beyond declared shapes and endpoints). The extent is the
  session footprint, which needs the `monospace-wasm` surface and release of
  andresmoschini/monospace#479 before this spec can be implemented.
