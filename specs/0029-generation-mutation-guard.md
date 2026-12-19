---
id: 0029
title: Guard all canvas and file mutations while generation is in flight
status: implemented
---

# 0029 — Guard all canvas and file mutations while generation is in flight

## Scope

Prevent conflicting user edits while a generation request (including its repair round and candidate
application) is in flight. The chosen strategy is **locking**: do not cancel or discard the
in-flight response; block every mutating session/file action from the moment the request starts
until it settles, while keeping non-mutating inspection and view controls usable.

### One central gate, not scattered checks

Introduce a single mutation gate in `App.tsx` (for example a `useGenerationMutationGate` hook or a
small `withMutationGate` wrapper) shared by every user-initiated mutation. Two pieces cooperate:

1. A synchronous `mutationsLockedRef` (set `true` before the first request starts and `false` when
   the request settles), so two events in the same tick cannot slip through stale React state.
   `useGeneration` must expose/notify this transition (for example `onFlightChange(boolean)`, called
   around `inFlightRef.current = true` and in `finally`), rather than relying on an effect that runs
   after render. The existing `if (inFlightRef.current) return;` guard stays at the top of `submit`
   **before** `onFlightChange(true)`, so duplicate submits while in flight and pre-flight validation
   failures never re-enter or toggle the gate.
2. One React `mutationsLocked` state derived from that same transition, passed down to derive the
   `disabled` props of controls.

Every user mutation handler must go through the gate before touching the session, files or
replacement path. Do not add ad-hoc `if (isGenerating)` branches to each command. Internal work of
an accepted generation (`applyCandidate`, its clear/import and render) runs while the lock is held
and therefore must call the internal mutation path directly, not the user gate. Room must be left
for later commands (spec 0033) to use the same gate without new lock state.

### Blocked while locked

- Toolbar/file: **New diagram**, **Open JSON file**, **Clear**, **Undo**, **Redo**, Move up/down/
  left/right, **Delete**, **Edit text**, **Add box**, **Add connector**, **Duplicate**, **Stroke**
  (spec 0028).
- Canvas actions that mutate: text-editor **Save** and double-click-to-edit (do not open a new
  editor while locked), connector pick mode (cancel/exit it when generation starts), any future
  connector endpoint controls (spec 0033). If a text editor was already open, its Save is blocked
  and its text can be inspected/cancelled.
- Keyboard shortcuts that mutate: Arrow moves, `Delete`/`Backspace`, `Ctrl/Cmd+Z`,
  `Ctrl/Cmd+Shift+Z`, `Ctrl+Y`, `Enter` edit text. They must be no-ops while locked, not merely
  hidden by disabled buttons.
- Asynchronous pathways: if an **Open JSON file** read or any replacement was already pending when
  the lock begins, it must re-check the central gate immediately before adopting the new session and
  refuse without alerting if locked. A file selection rejected or disabled by the lock also resets
  the file input's `value` to `""` so the same file can be chosen again once unlocked.

A blocked attempt performs no `perform`, `undo`, `redo`, `openSession` adoption or `replaceSession`
call, records no history, and shows no alert. Controls are visibly disabled (native `disabled` on
buttons/selects/file input, `aria-disabled` on the file label if needed) and use the existing
disabled opacity/cursor styles. A click on a disabled control does nothing.

### Still available while locked

Inspection and view actions stay enabled: selecting a shape on the canvas (unless a modal
intercepts), scrolling, zoom, **Grid & Rulers**, Copy as Markdown, Share, Save JSON, Save text, and
opening/closing the Roadmap drawer. Copy/Share/Save only read the session. Changing selection during
flight is allowed, but a successful adopted candidate still clears selection as before.

Prompt text controls follow their own specs during flight: the prompt textarea, Generate button,
starter chips, generation mode and profile controls keep their existing/new disabled rules; the gate
does not re-enable them during flight.

When the request succeeds or fails (including validation failure, thrown error, unmount cleanup or
refused adoption), the lock releases in `finally`; controls re-enable according to their normal
eligibility from the settled state, with no action queued or replayed.

## Acceptance criteria

- A1: From request start through repair and candidate application, every mutating control listed
  above is disabled (including New, Open, Clear, Undo/Redo, Move, Delete, Edit text, Add box/Add
  connector, Duplicate, Stroke), and activating any via click or keyboard dispatch performs no
  session command, undo/redo or session replacement and shows no alert.
- A2: The lock engages synchronously when a valid submission starts (two mutations fired in the same
  tick or before React re-renders cannot slip through) and releases on success, provider/network
  error, validation failure, or thrown exception, re-enabling controls exactly per their normal
  state. A duplicate submit while a request is in flight returns before `onFlightChange(true)` and
  never toggles the gate.
- A3: Non-mutating actions remain usable during flight: canvas selection, scroll, Zoom, Grid &
  Rulers, Copy as Markdown, Share, Save JSON, Save text and Roadmap toggle do not get locked, and an
  async file open started earlier is refused at adoption time if the lock is active. A file
  selection rejected by the lock resets the file input so the same file can be reselected later.
- A4: Keyboard mutation shortcuts (arrows, Delete/Backspace, Enter edit, Undo/Redo chords) route
  through the same gate and are ignored while locked, including when focus is outside a control.
- A5: An accepted candidate still applies through the normal internal clear/import/replace path and
  clears selection/telemetry/alert as defined by specs 0013, 0023 and 0025; the lock guard is
  implemented once at a shared entry point rather than duplicated per command.

## Out of scope

- Cancelling an in-flight request, aborting fetch, discarding a stale response, or queueing edits to
  replay after generation.
- Locking selection, scrolling, zooming, copying, sharing, saving, roadmap toggling or prompt-bar
  display controls beyond those already disabled while generating.
- Server-side concurrency changes or multi-user editing conflicts.
