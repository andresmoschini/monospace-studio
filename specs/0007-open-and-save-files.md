---
id: 0007
title: Open and save drawing files
status: implemented
---

# 0007 — Open and save drawing files

## Scope

The page gains browser-side file input and file download controls, all labeled in English. Choosing
a `.json` file reads its text in the browser and opens it with `MonospaceSession.open(text)`, so the
saved-description format of the monospace project opens in the studio exactly as it opens in the
terminal application. A successful open replaces the active session through spec 0003's single
session-replacement path — freeing the previous session, clearing any active alert, selection and
generation telemetry badge — and starts the new session with empty undo/redo history. An empty
diagram (`{"next_id": 1, "shapes": []}`) is a valid file and renders an empty canvas in the current
render window, which is sized to the available canvas space, not a fixed cell count (spec 0009).

When the selected file is not valid JSON or is a description the session refuses, the page shows the
thrown message as a visible alert (`role="alert"`) and leaves the previous session and picture
unchanged.

The current session can also be saved from the page: downloading as JSON writes
`session.serialize()` (preserving the complete diagram), and downloading as plain text writes the
complete diagram rendered as text over its `footprint()` tight bounding box — every shape in the
session, never clipped to the visible region and independent of viewport size or zoom, writing an
empty file (`""`) when the diagram is empty. That text reuses spec 0009's complete-diagram render
helper instead of the displayed picture, whose window only covers the region on screen. All file
reading and writing happens entirely in the browser; nothing is uploaded anywhere.

## Acceptance criteria

- A1: The page offers a file picker accepting `.json` files, and choosing a valid description file
  opens it with `MonospaceSession.open(text)` and replaces the current session via spec 0003's
  replacement path.
- A2: A session opened from a file starts with empty history (`canUndo()` and `canRedo()` are both
  `false`).
- A3: Choosing an invalid file — non-JSON text or a description the session refuses — shows a
  visible alert carrying the refusal message and leaves the previous session and picture unchanged.
- A4: Opening an empty-diagram file (`{"next_id": 1, "shapes": []}`) succeeds and renders an empty
  canvas in the current render window.
- A5: Downloading as JSON produces a file whose contents equal `session.serialize()` for the current
  session.
- A6: Downloading as plain text produces a file whose contents equal the complete diagram rendered
  as text over its `footprint()` tight bounding box (including shapes outside the visible region,
  and `""` for an empty diagram).

## Out of scope

- Drag-and-drop, opening multiple files at once, or remembering the last file opened.
- Confirmation prompts before replacing an edited session.
- Editing the opened drawing (spec 0008).
- Converting between description versions beyond what the installed `monospace-wasm` build reads.
- The page's viewport window (spec 0009): plain-text export always renders the complete diagram,
  regardless of how the visible region is rendered on screen.
