---
id: 0003
title: Adopt monospace-wasm 0.1.9 and its editing session
status: implemented
---

# 0003 — Adopt monospace-wasm 0.1.9 and its editing session

## Scope

The app moves from `monospace-wasm` 0.1.8 to 0.1.9, whose facade adds the stateful
`MonospaceSession` beside the stateless `renderDescription` (the facade in the monospace repository,
`crates/monospace-wasm/index.d.ts`, is the source of truth for its surface). The version bump is
manual: the tarball URL in `package.json` changes to the v0.1.9 release asset
(`https://github.com/andresmoschini/monospace/releases/download/v0.1.9/monospace-wasm-v0.1.9-bundler.tar.gz`)
and `package-lock.json` is regenerated to match, because Renovate cannot bump a release tarball URL
(this is our own package, so the seven-day publishing wait in `CONTRIBUTING.md` does not apply).
`monospace-wasm` stays excluded from Vite dependency optimization (`optimizeDeps.exclude` in
`vite.config.ts`) so the glue and `.wasm` module share a single instance in dev. The package's own
TypeScript types (`MonospaceSession`, `Description`, `WindowRect`, `RenderedPicture`) are used as
published, with no parallel types and no `any`.

When implemented, this spec supersedes spec 0002 in full: spec 0002 moves to `superseded`, and this
spec carries forward everything from it that still holds. The initial drawing remains a typed
literal exported as `export const drawing: Description` in `src/drawing.ts`. Instead of calling
`renderDescription`, the page opens a `MonospaceSession` from `drawing`, renders the session into a
render window sized to the cells that fit the canvas space available on screen at the current zoom,
positioned over the region of the diagram on screen and anchored at the diagram origin `(0, 0)` at
scroll position zero, paints the returned `text` in a monospace `<pre>` with line height 1 and no
space trimming, and keeps `owners` in component state with the rendered window's dimensions
observable on the page (`owners[row][column]` holds the front-most shape id for that cell, or a
nullish value when unowned). Correction (2026-12-15): the render window is not a fixed cell size;
earlier wording of this spec named one, and that wording no longer applies.

The page keeps the active `MonospaceSession` as the single owner of the diagram and defines two
shared contracts that specs 0006, 0007 and 0008 rely on:

- **Single session-replacement entry point**: replacing the active session frees the previous
  `MonospaceSession` instance via `free()`, renders the new session into the current render window,
  stores its `text` and `owners`, and resets all session-scoped UI state (any active alert, plus
  selection and generation telemetry once later specs add them). Unmounting the component also calls
  `free()` on the active session, and React StrictMode's mount-unmount-remount cycle leaves a live
  session without invoking methods on a freed instance.
- **Single alert lifecycle**: any error thrown while opening, rendering or operating on a session is
  converted to a string and shown in a visible alert (`role="alert"`), keeping the previous picture
  intact (or avoiding a blank screen if initial open fails). The alert clears automatically on the
  next successful action or session replacement.

All user-facing copy on the page is in English.

## Acceptance criteria

- A1: `package.json` installs `monospace-wasm` from the v0.1.11 release tarball, `package-lock.json`
  matches, and a clean install exports `MonospaceSession` alongside the package's types.
- A2: The page opens a `MonospaceSession` from the startup description — empty
  (`{"next_id": 1, "shapes": []}`) by default, or a restored draft or shared link (spec 0026) — and
  renders it in a monospace `<pre>` without trimming, in the render window sized to the available
  canvas space. An explicit diagram fixture, such as `src/drawing.ts`, renders its drawing
  (including the "Hello\nWorld!" box) the same way.
- A3: `owners` from the session's rendered picture is stored in component state, indexed
  `[row][column]` by the front-most shape id (or empty where unowned), with the rendered window's
  dimensions observable on the page.
- A4: At open, the session snapshot from `describe()` structurally equals the startup description
  (`{"next_id": 1, "shapes": []}` by default, or the restored/shared diagram; with an explicit
  fixture, that fixture).
- A5: Replacing or unmounting the session calls `free()` on the previous `MonospaceSession`
  instance, and mounting under React StrictMode leaves a live rendered session without calling a
  freed instance.
- A6: Replacing the session through the single session-replacement path clears any active alert and
  resets session-scoped UI state.
- A7: When opening or rendering through the session throws, the page shows the error as a visible
  alert (`role="alert"`) rather than a blank screen, and the next successful action or session
  replacement clears that alert.
- A8: A test renders an overlapping drawing through `MonospaceSession` and asserts that `owners`
  marks the front-most shape in the shared cell.

## Out of scope

- Interactive selection, editing commands, undo and redo (spec 0008).
- Prompt-driven generation (spec 0006) and opening or saving description files (spec 0007).
- Confirmation prompts before discarding edits when replacing a session.
- Sizing the render window to the available screen space and re-rendering it on scroll, which spec
  0009 owns; this spec defines the session and replacement contracts it builds on. The settled
  strategy is the visible window rendered exactly, with no off-screen margin, as in the terminal
  editor.
