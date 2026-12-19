---
id: 0030
title: Scroll the canvas below and left of the origin (negative coordinates)
status: implemented
---

# 0030 — Scroll the canvas below and left of the origin (negative coordinates)

## Scope

Shape coordinates are signed (`i16`): a box, line or connector endpoint can sit at negative X/Y
after opening a saved description, moving a shape left/up, or generating one. The viewport currently
anchors scrollable content at `(0, 0)` and clamps origins at `>= 0`, so those cells can never be
viewed. This spec gives the scrollable content a virtual top-left equal to the diagram footprint's
minimum, while preserving the current behavior whenever every footprint coordinate is nonnegative.

This spec supersedes the zero-anchor and scroll-zero-origin wording in spec 0009: the Scope
sentences that anchor content at `(0, 0)` and put the origin at `(0, 0)` when scroll is zero, A2's
scroll-zero origin statement, A6's nonnegative-coordinate first sentence, A7's ruler offset, A10's
replacement scroll reset, and the Out of scope bullet "Reaching shapes at negative coordinates".
Reword those passages in `specs/0009-viewport-window-on-scroll.md` to defer to this spec for
negative content while preserving every `0009-A<n>` criterion ID and keeping existing citations
valid for nonnegative behavior.

### Content bounds and scroll math

The footprint remains the only geometry source (`session.footprint()`); never estimate bounds from
`describe()`. Treat footprint coordinates as inclusive stamped cells and derive per axis:

- `contentMin = Math.min(0, footprint === null ? 0 : footprint.min.x)` (and Y likewise): the virtual
  top-left cell of the scrollable content. It is never positive, so origin `(0, 0)` stays reachable
  and existing nonnegative diagrams keep `contentMin = 0`.
- `far = Math.max(windowSize.width, footprint === null ? 0 : footprint.max.x + 1)` (and Y likewise;
  the window size term keeps at least one full screen anchored at `(0, 0)`).
- `extentCells = far - contentMin` on each axis. The allowed window origin is
  `[contentMin, contentMin + extentCells - windowSize]` per axis; the upper bound is
  `far - windowSize`.
- `originForScroll` becomes `contentMin + floor(scrollOffset / cellMetric)` clamped to that range,
  so pixel scroll `0` shows the footprint's most negative cell instead of `(0, 0)`. The pixel scroll
  for a chosen origin is `(origin - contentMin) * cellMetric`; this is the single conversion used
  for both real browser positions and programmatic scroll writes.
- Keep the no-spurious-scrollbar rule: an axis stays non-scrollable when the footprint is null or
  has no negative minimum on that axis and `footprint.max + 1 <= fitCells` (`fitCells` is the number
  of whole cells that fit in the viewport minus sticky ruler space). Then the scrollable box stays
  exactly the viewport minus sticky ruler space, as today. Any negative footprint minimum on an
  axis, or `footprint.max + 1 > fitCells`, makes that axis scrollable with
  `extentCells * cellMetric + padding` pixels. Thus a negative-only footprint still has a scrollbar
  because the content spans from its negative cells through the first screen at `(0, 0)`.
- Size the row ruler from the whole signed coordinate range `[contentMin.y, far.y - 1]`, not from
  `extentCells.height`: digit count is
  `Math.max(2, String(contentMin.y).length, String(far.y - 1).length)` (preserving the current
  two-digit minimum). Feed that digit count (or `contentMin.y` and `far.y` directly) to
  `rulerYWidthFor` so the width stays stable while scrolling through negative/positive values and
  across zero.

### Rendering and interaction

- Everything positioned inside the scrollable surface is offset by the cell position relative to
  `contentMin`: the `<pre>` canvas uses `left = (origin.x - contentMin.x) * charWidth` and
  `top = (origin.y - contentMin.y) * lineHeight`; `.ruler-x-slice` and `.ruler-y-slice` use the same
  relative pixel offsets. Do not multiply a negative absolute origin directly, or the canvas and
  rulers shift left/up out of the surface.
- The sticky `.ruler-corner` reads `"{contentMin.x},{contentMin.y}"` (still `0,0` for nonnegative
  diagrams), and the column/row rulers continue to label absolute coordinates for the visible
  window, including negative values. `buildColumnRuler`/`buildRowRuler` must remain correct for
  negative origins: check `Math.ceil` label stepping and decimal-minus-one zero crossing, and
  normalize `-0` to `0` in `buildColumnRuler` (for example before formatting the label or tick at
  the first column) so values never carry a negative zero.
- Cell hit-testing (`cellAtPoint`), selection, pointer cursor and status-bar window reporting
  already add the signed window origin; they must work unchanged for negative rows/columns.
- Session replacement and New reset the window origin to `(0, 0)` and set the pixel scroll to
  `(0 - contentMin) * cellMetric` for the new content. Scroll, resize, zoom, grid/rulers toggle and
  recorded mutations keep their existing contracts: preserve the origin cell where possible, clamp
  it to the new origin range, and synchronize the pixel scroll to the relative offset after React
  commits the new scrollable size. The existing programmatic-scroll suppression and coalescing stay
  intact.
- All render paths (initial, replacement, scroll, resize, zoom, mutation, generation) still go
  through the single `renderCurrentWindow` entry point; no parallel geometry implementation is
  added.

Issue: #67.

## Acceptance criteria

- A1: Content bounds use `contentMin = min(0, footprint.min)` per axis and cover the union of the
  footprint with a full first screen at `(0, 0)`; negative coordinates are never dropped. Empty and
  nonnegative footprints that fit the first screen keep exactly the viewport-sized scrollable box
  with no scrollbars, while any negative minimum or oversized footprint makes that axis scrollable
  with padding included. Existing `0009-A6` cases remain cited where unchanged.
- A2: Pixel scroll and window origin convert through the content minimum
  (`origin = contentMin + floor(scroll / metric)`, clamped to `[contentMin, far - window]`), and the
  pixel scroll for an origin is `(origin - contentMin) * metric`. Scroll position zero renders the
  content minimum, and a nonnegative diagram at origin zero still starts at `(0, 0)`.
- A3: A session with negative footprint cells renders and positions its canvas and both ruler slices
  at offsets relative to `contentMin`; the rulers label the absolute negative/positive coordinates
  actually on screen (with `-0` normalized to `0` in the column ruler) and the corner shows the
  content minimum (or `0,0` for nonnegative content). The row ruler is sized for the widest signed
  label in `[contentMin.y, far.y - 1]` with the two-digit minimum, keeping its width stable during
  scroll. Selection/hover hit-testing resolves the correct negative absolute cells.
- A4: Initial/replacement renders reset the origin cell to `(0, 0)` and synchronize the pixel scroll
  to display it; scroll, resize, zoom, ruler toggle and recorded mutations preserve/clamp the origin
  cell and update scroll using the new bounds, including when a footprint shrinks or moves from
  negative back to nonnegative coordinates. No spurious scroll-triggered re-render is introduced.

## Out of scope

- Changing the footprint contract or geometry commands in `monospace-wasm`.
- Panning by dragging the canvas, scroll-to-shape UI, minimap, or non-integer cell scrolling.
- New keyboard navigation for scrolling.
- Auto-scrolling after generation (spec 0031), which consumes these bounds.
