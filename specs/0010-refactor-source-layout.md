---
id: 0010
title: Refactor source layout without behavior change
status: implemented
---

# 0010 — Refactor source layout without behavior change

## Scope

Reorganize the internal layout of `src/`, `worker/` and a new top-level `shared/` folder: extract
the presentational workspace and canvas components out of `App.tsx`, split the canvas viewport
utilities into pure geometry, rulers and DOM measurement, give the WASM session a single port with a
single owner of its lifecycle, share the generation contract between client and worker, and split
the worker and the global stylesheet by feature. `App.tsx` remains the composition root and keeps
owning the render pipeline, the frame scheduler, zoom/grid state and the generation submit flow;
those extractions are separate future work. The diagram session stays the single source of truth for
the document and its history: React keeps only view mirrors derived from session results. There is
no observable behavior change: same public URL, same first-visit flow with no login wall, same
alerts, same preservation of the current picture on any failure.

## Acceptance criteria

- A1: In `src/`, only `src/session/wasm-session.ts` imports the `MonospaceSession` value from the
  `monospace-wasm` package, and every other module obtains session types through the re-exports in
  `src/session/diagram-session.ts`.
- A2: The session lifecycle hook renders before assigning, replaces atomically (a failed render of
  the new session frees it and keeps the previous session and picture), frees the active session
  exactly once on unmount, reports open failures through its error callback, and leaves exactly one
  live session under StrictMode remounting.
- A3: After mount, changing the identity of the hook's callbacks does not free or reopen the
  session, and subsequent operations use the latest callbacks.
- A4: The pure canvas modules (`geometry.ts`, `rulers.ts`) contain no DOM, network or React runtime
  usage; lint enforces it for every module listed as pure, including future ones added to that list.
- A5: `cellAtPoint` converts a pointer position to the absolute cell that owns it, subtracting the
  diagram `<pre>` padding, and returns `null` outside the rendered window or when cell metrics are
  zero; clicks on the padding therefore resolve to the cell whose content box was actually hit.
- A6: `App` accepts an optional `openSession` prop defaulting to the WASM adapter, so tests inject a
  fake session through props instead of mocking the `monospace-wasm` package module; the only tests
  allowed to use the real package are the acceptance tests that verify the package itself.
- A7: `GenerationTelemetry` and `MAX_PROMPT_LENGTH` are defined exactly once, in
  `shared/generate-contract.ts`, and both the client messages/limits and the worker validation
  derive from that single definition.
- A8: The worker split preserves behavior: same routes (`/api/health`, `/api/generate`, 404 for
  other `/api/*`, assets fallback), same status codes and error strings, same 10-per-minute rate
  limit keyed by connecting IP, same 30-second upstream timeout, exactly one upstream call per
  request, and the same telemetry shape.
- A9: `src/index.css` contains only `@import` lines in the documented cascade order, all rules live
  in `src/styles/*.css`, and concatenating those files in import order yields the same rules in the
  same order as the previous single stylesheet.

## Out of scope

- Implementing the file open/save and select/move/undo/redo features; this change only prepares
  their seams (session port, cell conversion, funnel-ready lifecycle) without wiring any new
  user-visible behavior. `App` does not pass a cell-press callback yet.
- Extracting the render pipeline decision into a pure render plan, the frame scheduler factory, or a
  generation state hook; `App.tsx` keeps those responsibilities in this change.
- Changing the clipboard helper's current feedback semantics (it reports completion even when the
  Clipboard API is unavailable or rejects). Fixing that is a separate behavior-changing change.
- CSS Modules, class renames, or any cascade reordering beyond preserving the existing order when
  splitting files.
- Adding the session `add` operation to the port; it joins only when a drawing feature consumes it.
