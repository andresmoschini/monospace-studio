---
id: 0003
title: Adopt monospace-wasm 0.1.9 and its editing session
status: draft
---

# 0003 — Adopt monospace-wasm 0.1.9 and its editing session

## Scope

The app moves from `monospace-wasm` 0.1.8 to 0.1.9, whose facade adds the stateful
`MonospaceSession` beside the stateless `renderDescription` (the facade in the monospace repository,
`crates/monospace-wasm/index.d.ts`, is the source of truth for its surface). The version bump is
manual, as in spec 0002: the tarball URL in `package.json` changes to the v0.1.9 release asset and
`package-lock.json` is regenerated to match, because Renovate cannot bump a release tarball URL.

The page no longer renders the typed drawing straight from `renderDescription`. It opens a
`MonospaceSession` from the typed `drawing` object, renders the session's current picture into the
same 98 by 29 window, and keeps the session as the owner of the diagram from then on. Replacing or
unmounting the session calls `free()` on the previous one. This spec replaces the parts of spec 0002
that forbade touching the drawing as JSON and kept `owners` without a session behind it; spec 0002
stays as implemented history until this spec is implemented and the statuses are updated together.

## Acceptance criteria

- A1: `package.json` installs `monospace-wasm` from the v0.1.9 release tarball, the lockfile
  matches, and a clean install resolves an export named `MonospaceSession`.
- A2: The page renders the initial drawing through a session opened from `drawing.ts`, in the same
  98 by 29 window and with the same picture text as before, "Hello\nWorld!" box included.
- A3: At open, the session snapshot from `describe()` carries the same `next_id` and shapes as the
  typed drawing it was opened from.
- A4: Replacing the session frees the previous one, and any later call on a freed session surfaces
  as a visible notice rather than a blank page.
- A5: When opening or rendering through the session throws, the page shows the received error as a
  visible alert and keeps showing no blank screen.

## Out of scope

- Carrying editing commands, undo or redo from the UI; `perform` exercises belong to spec 0007.
- Reading or writing description files; those belong to specs 0005 and 0006.
- Changing the window size, origin or zoom.
