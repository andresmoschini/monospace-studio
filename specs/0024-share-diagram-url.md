---
id: 0024
title: Shareable diagram links via compressed URL hash
status: implemented
---

# 0024 — Shareable diagram links via compressed URL hash

## Scope

Upgrade `TopBar`'s **Share studio** control so users can copy a self-contained link encoding the
active diagram directly in the URL hash, and restore shared diagrams when opening those links — 100%
client-side with zero backend storage, zero login wall, and zero new runtime dependencies.

- **Encoding format (`src/share/url-codec.ts`)**:
  - Prefix inside `window.location.hash`: `#d=v1.<payload>`.
  - `<payload>` is the UTF-8 bytes of `session.serialize()` compressed with the browser's native
    `CompressionStream("deflate-raw")` and encoded as URL-safe base64 (`-`, `_`, no `=` padding).
  - Decoding reverses base64url → `DecompressionStream("deflate-raw")` → UTF-8 string. Stream
    reading uses `ReadableStream` readers directly (avoiding jsdom `Blob`/`Response` realm issues).
  - Pure helpers (`encodeDiagramHash`, `decodeDiagramHash`, `extractDiagramHashParam`) reject
    missing prefixes, unknown version tags (anything other than `v1.`), invalid base64url, and
    corrupted deflate streams with descriptive errors.
- **URL length cap**:
  - Constant `MAX_SHARE_URL_LENGTH = 16_384` characters for the full constructed URL
    (`<origin><pathname>#d=v1.<payload>`).
  - If the encoded URL exceeds `MAX_SHARE_URL_LENGTH`, **Share** does not write to the clipboard and
    instead shows a visible `role="alert"` explaining the diagram is too large for a shareable link
    and suggesting **Save diagram as JSON**.
- **TopBar control (`src/workspace/TopBar.tsx`)**:
  - Replaces **Share studio** with **Share** (disabled when there is no active session).
  - Clicking **Share** encodes the active session, copies `<origin><pathname>#d=v1.<payload>` to the
    clipboard, and shows 2-second confirmation feedback (`Copied link`). Clipboard or compression
    failures surface as a visible `role="alert"`.
- **Loading a shared link on startup (`src/App.tsx`)**:
  - On mount, if `window.location.hash` contains `#d=...`, asynchronously decode the payload and
    open/adopt it through the single session replacement path (spec 0003), resetting viewport origin
    to `(0, 0)` with fresh empty undo/redo history (`canUndo() === false`, `canRedo() === false`),
    guarding against stale completion on unmount / `StrictMode`.
  - If decoding fails, uses an unsupported version, or `openSession` rejects the decoded JSON,
    display a visible `role="alert"` and keep the initial sample diagram (`src/drawing.ts`) active.
- **Hash cleanup on mutation**:
  - Whenever a recorded session mutation succeeds (move, delete, edit text, clear, generate, manual
    creation, undo/redo) or the session is replaced (open JSON file), clear any existing `#d=...`
    hash from the address bar via `window.history.replaceState(null, "", ...)` (preserving pathname
    and query string) so copying the browser address bar later never shares a stale snapshot.

Issue: #64 (tracker #70).

## Acceptance criteria

- A1: `encodeDiagramHash` and `decodeDiagramHash` round-trip arbitrary diagram JSON through
  `#d=v1.<deflate-raw+base64url>` and reject malformed base64url, corrupted compressed bytes, and
  unknown version prefixes cleanly.
- A2: Clicking **Share** in `TopBar` copies a `#d=v1.<payload>` URL encoding the current diagram and
  shows temporary confirmation feedback; if the resulting URL exceeds 16,384 characters, it does not
  copy and surfaces a visible `role="alert"` recommending JSON export.
- A3: Opening the app with a valid `#d=v1.<payload>` hash decodes and adopts that diagram as the
  active session with empty undo/redo history and renders it on the canvas.
- A4: Opening the app with a corrupted, unknown-version, or invalid-diagram `#d=...` hash displays a
  visible `role="alert"` and falls back to the initial sample diagram.
- A5: After a recorded mutation or session replacement (for example move, clear, generate, or open
  file), any `#d=...` hash is removed from `window.location.hash` via `history.replaceState`.

## Out of scope

- Server-side short links, database storage, or link analytics.
- Syncing the URL hash live on every edit.
- Listening for post-load manual `hashchange` edits (load-time restore + Share copy only).
- Adding compression npm packages.
