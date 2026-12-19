---
id: 0035
title: Starter prompt chips start a fresh Replace generation
status: implemented
---

# 0035 — Starter prompt chips start a fresh Replace generation

## Scope

Feedback from a builder testing the Service flow starter on a canvas with an existing drawing: the
default **Modify** mode merged the example into the old drawing and produced overlapping boxes.
Starter chips describe complete example diagrams, so choosing one should prepare a fresh generation.

- **Starter chip click (`src/workspace/PromptBar.tsx`, `src/App.tsx`)**: clicking a starter prompt
  chip continues to fill the prompt, focus the textarea, and never submit a request.
- When the canvas has shapes, clicking a starter prompt chip also selects **Replace** mode for that
  starter generation, so the next **Generate diagram** starts from a clean drawing and returns the
  prompt mode to **Modify** once the starter generation succeeds. On an empty canvas the effective
  mode is already **Replace** (spec 0023 A1), and the component keeps its default mode state so the
  next prompt after a first generation returns to **Modify**.
- Users can still switch back to **Modify** or **Add** after choosing a chip (clearing the one-shot
  starter reset), and manually choosing **Replace** keeps **Replace** after generation succeeds.
  Clearing the canvas, opening a new diagram, or replacing the session also clears the pending
  starter reset.

## Acceptance criteria

- A1: On a canvas with shapes, clicking a starter prompt chip fills the prompt, focuses the
  textarea, selects **Replace** mode, and sends no request; after switching to another example the
  mode stays **Replace**.
- A2: On an empty canvas, clicking a starter prompt chip fills the prompt and keeps the effective
  **Replace** mode without changing the stored default; after generating a diagram the prompt mode
  is **Modify** again.
- A3: On a canvas with shapes, once a starter-initiated **Replace** generation succeeds the prompt
  mode resets to **Modify**, whereas manually choosing **Replace** keeps **Replace** after
  generation succeeds and manually changing the mode after a starter click clears the pending reset.

## Out of scope

- Changing how **Modify** mode merges drawings or how the model preserves labels.
- Confirmation dialogs before replacing a drawing.
- Changing the starter prompt texts.
