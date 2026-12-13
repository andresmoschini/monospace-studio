---
id: 0006
title: Open a drawing from a JSON file
status: draft
---

# 0006 — Open a drawing from a JSON file

## Scope

The page gains a file picker for design-side JSON input. Choosing a file reads its text and opens it
as a session with `MonospaceSession.open(text)`, so the saved-description format of the monospace
project opens in the studio exactly as it opens in the terminal application. A successful open
replaces the current session, freeing the previous one, and the new session starts with empty
history. An empty diagram (`{"next_id": 1, "shapes": []}`) is a valid file and renders an empty
window.

When the text is not JSON, or is JSON the session refuses, the page shows the thrown message as a
visible alert and the previous session and picture stay as they were. Reading the file happens
entirely in the browser; nothing is uploaded anywhere.

## Acceptance criteria

- A1: The page offers a file picker accepting JSON files, and choosing a valid description file
  replaces the picture with that drawing opened as a session.
- A2: A session opened from a file starts with nothing to undo or redo.
- A3: Choosing an invalid file — not JSON, or a description the session refuses — shows a visible
  alert carrying the refusal message and leaves the previous picture unchanged.
- A4: An empty-diagram file opens successfully and renders an empty window.

## Out of scope

- Drag-and-drop, multiple files, or remembering the last file opened.
- Editing the opened drawing; that belongs to spec 0007.
- Converting between description versions beyond what the installed session build reads.
- Downloading the drawing back to a file from this spec; spec 0005 already covers taking the current
  session away as JSON or text.
