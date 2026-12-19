---
id: 0026
title: Start on an empty canvas and add New empty diagram
status: implemented
---

# 0026 — Start on an empty canvas and add New empty diagram

## Scope

Remove the startup sample diagram and add an explicit **New diagram** action. A fresh visit opens an
empty `Description` (`{"next_id": 1, "shapes": []}`) through the existing single session factory;
`App.tsx` no longer imports or opens `src/drawing.ts`. The old sample stays only as an explicit test
fixture where a test needs a populated diagram. Opening a saved draft (spec 0027) or a shared link
(spec 0024) can still produce a populated startup session.

This spec amends the startup parts of earlier implemented specs:

- **Spec 0003 A2 and A4**: the initial session opens the startup description (empty by default, or a
  restored/shared diagram) instead of unconditionally opening `src/drawing.ts`. The rendered window,
  owners, session replacement and StrictMode guarantees stay unchanged. Reword those two criteria in
  `specs/0003-adopt-monospace-wasm-session.md` and keep their test citations alive using an explicit
  diagram fixture.
- **Spec 0004 A4**: the page still renders the active diagram first in the same rendered text as its
  session, but the default startup text is empty. Reword A4 in `specs/0004-roadmap-on-the-page.md`
  and keep its citation with an explicit fixture.
- Other sample-based tests in `src/App.*.test.tsx` that only need _a_ non-empty starting picture
  must use an explicit fixture (an injected `openSession` wrapper, a saved draft fixture, or an
  opened JSON file as appropriate), not rely on hidden sample data.

### New diagram control

- A live **New diagram** button in the File section of `src/workspace/Toolbar.tsx` (first in that
  section, before Open JSON file), with icon `✦`, label `New diagram`, and
  `title="Start a new empty diagram"`. It stays enabled even when `session === null` (and on an
  empty or populated canvas), and is disabled only by spec 0029's generation mutation lock. Remove
  `new-diagram` from `COMING_NEXT_TOOLS` in `src/workspace/tools.ts`.
- With shapes on the canvas, clicking **New diagram** opens an accessible confirmation modal. With
  an empty canvas or `session === null`, it skips the modal and opens a fresh empty session directly
  (this clears an empty diagram's undo/redo history and any alert/telemetry/hash state without
  asking).
- **Confirmation modal** (`role="dialog"`, `aria-modal="true"`,
  `aria-labelledby="new-diagram-title"`):
  - Title `New empty diagram`.
  - Body:
    `Replace the current diagram with an empty canvas? This discards the current drawing and its undo history.`
  - Buttons `Start empty diagram` (confirm) and `Cancel`; autofocus **Cancel**; `Escape` cancels.
  - While open, it owns `Escape` and blocks the global canvas shortcuts (`Delete`, arrows, Enter,
    Undo/Redo) from acting behind it.
  - Reuse the existing modal visual language in `src/styles/text-editor.css`:
    `.text-editor-backdrop` dark blurred backdrop, `.text-editor-dialog` panel, action buttons
    aligned right. Add a `.new-diagram-dialog` modifier with
    `width: min(26rem, calc(100vw - 2rem))`; no new library or design system. Use this exact
    markup/styling:
    - backdrop `<div className="text-editor-backdrop">`, dialog
      `<div className="text-editor-dialog new-diagram-dialog" role="dialog" aria-modal="true" aria-labelledby="new-diagram-title">`;
    - `<h2 id="new-diagram-title">New empty diagram</h2>` (inherits `.text-editor-dialog h2`);
    - body `<p>` with
      `margin: 0; color: var(--text-secondary); font-size: 0.82rem; line-height: 1.45;`;
    - actions `<div className="text-editor-actions">` containing `Cancel` first and
      `Start empty diagram` second, both using the existing `.text-editor-actions button` paint
      (secondary surface, strong border, radius, pointer); add
      `.new-diagram-dialog .text-editor-actions { padding-top: 0.15rem; }`. Do not introduce a red
      destructive palette or animations.
- **Confirm** (or **New diagram** on an already-empty canvas): open a new empty session through
  `openSession` and adopt it through the single replacement path
  (`replaceSessionAndClearSelection`). On success clear selection, text editor, connector pick mode,
  alert, generation telemetry/error, and any `#d=` hash; the new session has `canUndo() === false`
  and `canRedo() === false` and the canvas renders empty in the current window with origin reset to
  `(0, 0)` (existing replacement behavior).
- **Cancel** leaves the session, picture, selection, history, alert, telemetry and hash untouched
  and returns focus to **New diagram**.
- **Failure**: if `openSession` throws or the replacement render is refused, keep the previous
  session and picture intact, close the modal, and show the error through the existing visible
  `role="alert"` channel. Do not clear selection or telemetry badge on failure.
- No "reset to sample" action is added anywhere.

## Acceptance criteria

- A1: **New diagram** is available in the toolbar even when `session === null` (and the
  `new-diagram` ghost tool is gone). With at least one shape it opens an accessible confirmation
  modal; pressing `Cancel` or `Escape` closes it without changing session, picture, selection,
  history, alert, telemetry or hash, and restores focus to the trigger.
- A2: Confirming **New diagram** (or activating it on an already-empty canvas or with
  `session === null`) adopts a new empty `{"next_id": 1, "shapes": []}` session with empty undo/redo
  history, renders an empty canvas at origin `(0, 0)`, and clears selection, text editor, connector
  pick mode, alert, generation telemetry/error and any `#d=` hash.
- A3: While the New diagram modal is open, canvas shortcuts and `Escape` behave as a single layer:
  `Escape` cancels only the modal, and `Delete`, arrow moves, `Enter`, Undo and Redo do not mutate
  the diagram behind it.
- A4: If opening or rendering the empty replacement throws or is refused, the previous session,
  picture, selection and telemetry remain unchanged, and the error is shown in a visible
  `role="alert"`.
- A5: A fresh render with no saved draft and no valid `#d=` hash opens an empty diagram:
  `drawing.ts` is not imported by `App.tsx`, the session snapshot is `{ next_id: 1, shapes: [] }`,
  no sample text (`Hello`/`World!`) appears, and Undo/Redo are unavailable.

## Out of scope

- Any sample-diagram reset action.
- Undoing across session replacement; New starts a new session, so the previous session's history is
  gone by design (existing spec 0003 replacement contract).
- Restoring the last draft on reload (spec 0027) or parsing shared URLs (spec 0024).
- Confirmation for Clear or Open, which keep their existing contracts.
