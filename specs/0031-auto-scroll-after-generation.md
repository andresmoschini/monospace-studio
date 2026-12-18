---
id: 0031
title: Auto-scroll by the minimum needed to reveal generated shapes
status: implemented
---

# 0031 — Auto-scroll by the minimum needed to reveal generated shapes

## Scope

After a generation candidate is accepted, the user should see the result even when it landed outside
the current viewport or nearly outside it. The rule is deliberately narrow: scroll only when the
accepted candidate's footprint block is effectively not visible, defined as **0 visible columns or 0
or 1 visible rows of that block**, and then move by the **minimum** cells needed to reveal the
block, never by jumping to its top-left unconditionally. The candidate block drives the trigger and
the target even when the existing diagram is visible; the full resulting footprint only bounds the
clamp. Builds on spec 0030 for negative coordinates and on the existing generation application path.

### Trigger

Use the accepted candidate's footprint block, captured before the candidate is consumed by the
import/replace path, for the trigger and the minimal target. The candidate bounding box is
inclusive: `[fminX..fmaxX] × [fminY..fmaxY]`. The currently visible window is
`[originX..originX + width - 1] × [originY..originY + height - 1]`.

- `visibleCols = max(0, min(fmaxX, originX + width - 1) - max(fminX, originX) + 1)`
- `visibleRows = max(0, min(fmaxY, originY + height - 1) - max(fminY, originY) + 1)`
- If the candidate block is `null` (empty diagram), do nothing.
- Scroll **only** when `visibleCols === 0 || visibleRows <= 1`.
- If at least 1 column and at least 2 rows of the candidate block are already visible, do not move
  at all, even when existing shapes or other parts of the result are off-screen.

### Minimal target per axis

Compute each axis independently in one pure helper (`n` = visible window cells on the axis,
`[fmin, fmax]` = candidate block cells on that axis, `o` = current origin, inclusive last visible
cell `end = o + n - 1`):

1. If the block is larger than the window (`fmax - fmin + 1 > n`):
   - if `fmin <= o && fmax >= end`: `target = o` (the block already spans the window);
   - else if `fmin > o`: `target = fmin` (the block starts after the origin; align its start edge
     with the window start);
   - else if `fmax < end`: `target = fmax - n + 1` (the block ends before the window's end; align
     its end edge with the window end);
   - else: `target = o` (no change).
2. If the block fits in the window:
   - if `fmax < o` (entirely before the window): `target = fmin` (align the block's start edge with
     the window start; the whole block is shown);
   - else if `fmin > end` (entirely after the window): `target = fmax - n + 1` (the block's end
     touches the window's end; the whole block is shown);
   - else if `fmin < o`: `target = fmin` (clipped at the start, move only the missing start into
     view);
   - else if `fmax > end`: `target = fmax - n + 1` (clipped at the end, move only the missing end
     into view);
   - else: `target = o` (already fully visible).

This is the minimum whole-cell shift that reveals the candidate block, never a blind jump to
`(fminX, fminY)`. Clamp the resulting origin to the content origin range of the full resulting
session footprint (spec 0030), and set the pixel scroll to the relative origin offset after the new
scrollable size commits (the existing layout-effect scroll synchronization pattern).

Examples (nonnegative content, 10-column × 5-row window at origin `(0, 0)` showing columns `0..9`,
rows `0..4`):

- Box at columns `4..8`, rows `3..7`: `visibleCols = 5`, `visibleRows = 2` (rows 3–4), so no scroll
  at all even though rows 5–7 are off-screen.
- Box at columns `4..8`, rows `4..6`: `visibleCols = 5`, `visibleRows = 1`, so scroll. X is already
  fully visible and stays `0`; Y target is `6 - 5 + 1 = 2`, showing rows `2..6` rather than jumping
  to the top row 4.
- Box at columns `20..25`, rows `8..10`: 0 visible rows/columns. X target is `25 - 10 + 1 = 16` and
  Y target is `10 - 5 + 1 = 6`, showing the block with its end edge at the viewport's end.
- Box at columns `-8..-2`, rows `1..3` (negative content, origin `0`): 0 visible columns. The block
  is 7 wide (< 10) and entirely before the window, so X target is `fmin = -8`, showing columns
  `-8..1` with the block's start edge at the window start; the block is fully visible on X while Y
  stays `0` because rows 1–3 are already covered.
- Box at columns `2..5`, rows `-6..-4` (negative content, origin `0`): 0 visible rows. The block is
  3 tall (< 5) and entirely before the window, so Y target is `fmin = -6`, showing rows `-6..-2`
  with the block's start edge at the window start; X stays `0` because columns 2–5 are already
  covered.
- Existing diagram at rows `0..3` and an Add candidate at columns `2..6`, rows `8..10` (origin `0`):
  rows `0..3` of the old diagram are visible, but the candidate block has 0 visible rows, so Y
  target is `10 - 5 + 1 = 6`, showing rows `6..10`; X stays `0` because columns 2–6 are covered.

### When it runs

- Run once per accepted generation after the candidate has been applied to the live session
  (`modify`/`replace`/`add` import path) or adopted as a new session when none existed, and after
  that application/rendering succeeded. The final render should use the target origin so the
  accepted diagram appears directly at the revealed position; do not scroll first and then settle
  through a second unrelated scroll event.
- When there is no live session and a generated candidate is adopted as a new session, compute the
  target origin from the candidate's footprint and the current viewport/window before replacing the
  session, and render/adopt it directly at that target. There must be no intermediate render at
  `(0, 0)` followed by a second auto-scroll render; session replacement's normal
  history/selection/hash cleanup still applies.
- Do not run when generation fails validation, throws, is refused by rendering, has an empty
  candidate footprint, or when no candidate was accepted.
- Do not auto-scroll on opening a file, restoring a draft, opening a shared link, New, manual edits
  (move/add/delete/text/stroke/connector edits), Undo/Redo, selection, zoom, resize, ruler toggle,
  or plain user scrolling. Undo/Redo after a generation keep the normal "preserve current
  origin/scroll" behavior; the auto-scroll move is not itself an undoable diagram step.
- The existing adoption cleanup still clears selection, closes the text editor/connector pick mode,
  clears the diagram hash and updates telemetry normally. Auto-scroll does not change those side
  effects.
- Auto-scroll supersedes the sentence in spec 0015's Out of scope ("scrolling to the generated
  shapes") without changing `0015` acceptance criteria; reword that out-of-scope line to point to
  this spec.

Issue: #62.

## Acceptance criteria

- A1: After a successful generation, auto-scroll runs exactly when the accepted candidate block has
  0 visible columns or 0 or 1 visible rows (including the 0-rows case) against the current window. A
  candidate block with at least 1 visible column and at least 2 visible rows leaves origin and pixel
  scroll untouched, even when existing shapes or other parts of the result extend off-screen (for
  example an Add candidate below a visible existing diagram triggers because the candidate block
  itself has no visible rows). A null/empty candidate footprint or absent session render moves
  nothing.
- A2: The target origin is the minimal whole-cell reveal on each axis of the accepted candidate
  block: a fitting, partly visible block moves only the clipped side into view; a narrow block
  wholly before/after the window aligns its nearest edge (not an arbitrary top-left jump); a block
  larger than the window leaves the origin unchanged when it spans the viewport, otherwise aligns
  its start edge when it starts after the origin or its end edge when it ends before the window's
  end. The origin is clamped to the content bounds of the full resulting session footprint, and the
  pixel scroll lands on the relative offset after the new content size commits.
- A3: Auto-scroll runs only after an accepted generation candidate is applied/adopted. Failed,
  refused or empty generations do not move the viewport, and opening, drafts, links, New, manual
  edits, Undo/Redo, selection, zoom, resize, ruler toggle and user scrolling never auto-scroll.
  Existing generation success side effects (selection, editor/connector mode, hash, telemetry) still
  occur, and Undo/Redo after generation keeps their normal preserved-origin behavior.
- A4: Auto-scroll works with negative and mixed-sign footprints through spec 0030's bounds and
  scroll synchronization; the rendered window after completion shows the target origin with no stale
  scroll/origin mismatch, and a refresh/resize after it keeps the new origin cell. When no live
  session exists, the adopted candidate's first render already uses the computed target origin
  rather than rendering once at `(0, 0)` and then scrolling.

## Out of scope

- Auto-scrolling on manual edits, file open, draft restore, or shared-link decode.
- Centering a generated diagram, zooming to fit, animating the scroll, or adding a "follow
  selection" mode.
- Changing candidate generation, validation, placement, or how the candidate or session footprint is
  computed.
- Re-scrolling on Undo/Redo or scrolling a single row into view when two or more rows are already
  visible.
