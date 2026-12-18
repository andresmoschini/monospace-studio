---
id: 0027
title: Auto-save the active diagram to localStorage with draft recovery
status: implemented
---

# 0027 — Auto-save the active diagram to localStorage with draft recovery

## Scope

Persist the active diagram locally so a reload does not lose the user's work, without adding a
dependency or changing the session API. The stored payload is exactly `session.serialize()` (the
same description text used by Save JSON and Share) under one versioned key:

`monospace-studio.diagram.v1`

Export the key as a named constant from a small storage helper (for example
`src/session/diagram-storage.ts`) so tests and implementation share one spelling. Only the diagram
is persisted; settings such as zoom, grid, generation mode and profile are not.

### Write timing

Write the serialized active session after a successful user-visible diagram change:

- every recorded session mutation (move, delete, set text, set stroke, add/duplicate, connector
  edits, clear, connector swap, etc.), including after Undo and Redo;
- generated candidates applied to the live session (Modify/Add/Replace, including clear+import);
- intentional session replacement by **New diagram** and **Open JSON file**;
- a generated candidate adopted when no live session existed.

Write only after the operation succeeds (the `perform`/`undo`/`redo` answer is not `null` and the
operation did not throw) and after the replacement is adopted. Failed mutations, refused replacement
renders and failed generations do not write. Empty diagrams serialize normally and must be saved so
clearing a diagram survives reload as an empty canvas rather than resurrecting an old draft.

Storage writes are best-effort: if `localStorage.setItem` throws (quota, private-mode denial,
unavailable storage), swallow the failure, keep the app fully editable, and do not show an alert. No
spurious write is required for selection, scroll, zoom or grid changes.

### Replacement side-effect options

The session replacement path accepts explicit side-effect parameters (for example
`{ clearHash?: boolean; clearAlert?: boolean; persist?: boolean }`) instead of inferring them from
each call site. `clearAlert` decides whether a successful replacement clears the current visible
alert; `persist` decides whether it writes the adopted session's serialized description to
`localStorage`. This is required so that:

- adopting a valid `#d=` shared hash passes `persist: false`, leaving the stored draft untouched
  until a later edit or intentional replacement;
- restoring a valid saved draft as a fallback after an invalid `#d=` hash passes
  `clearAlert: false`, so the existing `Invalid shared diagram link: ...` alert stays visible while
  the draft loads;
- intentional **New diagram** and **Open JSON file** replacements explicitly clear alerts and
  persist the new diagram (unless the replacement itself fails).

Failed/refused replacements never persist or clear an alert regardless of the flags.

### Startup precedence and shared links

At startup, choose the initial diagram in this order:

1. A **valid** `#d=` shared diagram hash (spec 0024), decoded asynchronously as today.
2. Otherwise a **valid** saved draft from `monospace-studio.diagram.v1`.
3. Otherwise the empty diagram from spec 0026.

A saved draft is valid only if reading succeeds, `JSON.parse` is not needed by this layer (open it
through the same `openSession` validation path used for files/shared links), and the fresh session
opens and renders. An invalid, malformed or unreadable draft is ignored and removed from storage
when removal is possible; startup falls back to empty (or to a valid shared hash) without showing a
blocking alert. A draft that is literally an empty diagram is valid and restores the empty canvas.

To avoid flashing an unrelated draft or leaking it behind a broken link, when a `#d=` parameter is
present the initial session may start empty while decoding; if that hash is invalid, show the
existing `Invalid shared diagram link: ...` alert and then fall back to a valid saved draft (or
empty). A valid shared hash replaces the startup session through the existing replacement path and
leaves the stored draft untouched. It must **not** overwrite `monospace-studio.diagram.v1` until the
user makes an edit or an intentional replacement. Once they do, normal write timing applies (the
shared diagram becomes the saved draft).

Session history is not restored: a recovered or shared session starts with `canUndo()` and
`canRedo()` both `false`. A recovered draft is rendered through the same session/render entry point,
with origin `(0, 0)` and no selection.

Note: the empty start from spec 0026 plus the New diagram action replaces the older sample-reset
wording of issue #59; no sample reset action exists.

## Acceptance criteria

- A1: After a recorded mutation (including Undo and Redo, Clear, and generation applied to a live
  session), `localStorage["monospace-studio.diagram.v1"]` equals the serialized description of the
  visible session; failed (`null` or throwing) mutations do not write.
- A2: After **New diagram** or **Open JSON file** succeeds, the new active diagram is saved
  (replacement persists it); a refused replacement or failed open does not overwrite the previous
  saved draft. An empty diagram is saved as a valid empty description.
- A3: On startup with no `#d=` hash and a valid saved draft, the saved diagram is opened and
  rendered with empty undo/redo history and no selection; missing or malformed/unopenable drafts
  fall back to an empty diagram without a blocking alert, removing the invalid value when possible.
- A4: A valid `#d=` hash takes precedence over a saved draft and adopts with persistence disabled so
  the stored draft is not modified; a subsequent recorded edit saves the adopted diagram. An invalid
  hash shows the existing alert and falls back to a valid saved draft (using replacement with alert
  clearing disabled so the invalid-link alert stays visible) or to empty.
- A5: Storage read or write failures (throwing `localStorage`) leave the app usable: the user can
  still edit, generate, open and save, and no storage exception escapes as an uncaught error or
  alert.

## Out of scope

- Persisting undo/redo history across reloads.
- Persisting UI settings (zoom, grid, prompt, generation mode, generation profile).
- Cross-tab synchronization through `storage` events, server-side accounts or cloud sync.
- Merging a draft with an incoming shared link.
