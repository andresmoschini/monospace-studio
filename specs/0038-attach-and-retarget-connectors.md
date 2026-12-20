---
id: 0038
title: Attach and retarget connector endpoints
status: implemented
---

# 0038 — Attach and retarget connector endpoints

## Scope

Extend `ConnectorEndpointEditor` (spec 0033) so users can attach a free connector endpoint to any
box or line and retarget an already-attached endpoint to a different box or line via a canvas pick
mode, reusing `src/editing/connector-commands.ts` without touching **Add connector** (spec 0025).

- **Pure endpoint helpers (`src/workspace/connector-endpoint-options.ts`)**:
  - Add `isAttachableTargetShape(shape)` returning `true` for `box` and `line` shapes (and `false`
    for `connector`).
  - Add `defaultAttachAnchor(endpoint)` selecting the deterministic anchor when attaching a free
    point (`leaving: "right" -> "left"`, `"left" -> "right"`, `"down" -> "top"`, `"up" -> "bottom"`)
    and preserving `endpoint.at.anchor` for an already-attached endpoint.
- **Toolbar endpoint controls (`src/workspace/ConnectorEndpointEditor.tsx`)**:
  - On each free (`point`) endpoint (`From` / `To`), add an **Attach** button
    (`aria-label="Attach From endpoint"` / `"Attach To endpoint"`, `aria-pressed` when active for
    that end), disabled while `disabled` (`mutationsLocked`) or when no attachable shape (`box` or
    `line`) exists in the diagram.
  - On each attached (`reference`) endpoint (`From` / `To`), add a **Change target** button
    (`aria-label="Change From target"` / `"Change To target"`, `aria-pressed` when active for that
    end), disabled while `disabled` (`mutationsLocked`) or when no other attachable shape
    (`shape.id !== endpoint.at.shape`) exists in the diagram.
- **Canvas pick mode (`src/App.tsx`)**:
  - Clicking **Attach** or **Change target** enters endpoint pick mode for
    `{ connectorId, end, mode }` (clicking the active button again cancels it) and displays a
    `role="status"` prompt instructing the user to click a box or line (or press `Esc` to cancel).
  - In **Attach** mode, clicking any `box` or `line` on the canvas runs
    `runConnectorCommand(runtime, buildHangCommand(connectorId, end, target.id, defaultAttachAnchor(endpoint)))`
    (one recorded undo step), exits pick mode, and keeps the connector selected.
  - In **Change target** mode, clicking a different `box` or `line` runs
    `runConnectorAnchorChange(runtime, connectorId, end, target.id, currentAnchor)` (two-step
    `detachEndpoint` + `hang` with automatic `session.undo()` + `resyncSession()` rollback if `hang`
    returns `null` or throws), exits pick mode, and keeps the connector selected.
  - Clicking empty canvas, a connector, or (in **Change target** mode) the currently attached target
    is ignored without mutating and keeps pick mode active.
  - **Mutual exclusion and cancellation**:
    - Starting endpoint pick mode cancels **Add connector** pick mode and vice versa.
    - `Escape` precedence is
      `New diagram modal > Text editor modal > Active pick mode (Add connector or Endpoint attach/retarget) > RoadmapDrawer > deselect`.
    - Endpoint pick mode cancels automatically on generation flight start (spec 0029), prompt
      submission, candidate application, `Clear`, session replacement (`New`/`Open`), or selection
      change away from the connector.
    - While endpoint pick mode is active, canvas keyboard mutation shortcuts (`Arrow`,
      `Shift+Arrow`, `Delete`/`Backspace`, `Enter`, `R`) are blocked, matching spec 0025's pick-mode
      guard.
- **Spec amendments**:
  - Amend `specs/0033-connector-endpoint-editor.md` (Scope, `A1`, `A2`, Out of scope) to reflect
    that attaching free points and changing targets are now supported via spec 0038, preserving all
    `0033-A1`–`0033-A5` IDs.
  - Amend `specs/0025-basic-manual-creation.md` to note the shared `Escape` pick-mode precedence
    while keeping **Add connector** box-only (`0025-A2`).

## Acceptance criteria

- A1: In `ConnectorEndpointEditor`, a free endpoint renders an **Attach** button (disabled when no
  box or line exists or while `mutationsLocked`) and an attached endpoint renders a **Change
  target** button (disabled when no other box or line exists or while `mutationsLocked`); clicking
  either toggles canvas pick mode and renders a `role="status"` prompt.
- A2: In **Attach** pick mode, clicking a `box` or `line` dispatches
  `{ kind: "hang", id, end, target, anchor }` in one undoable step, exits pick mode, keeps the
  connector selected, and updates the endpoint summary; clicking empty canvas or a connector leaves
  pick mode active without mutating.
- A3: In **Change target** pick mode, clicking a different `box` or `line` executes
  `runConnectorAnchorChange` (`detachEndpoint` + `hang` preserving the current anchor), exits pick
  mode, keeps the connector selected, and supports Undo and Redo; clicking the current target, a
  connector, or empty canvas is ignored without mutating.
- A4: When `hang` returns `null` or throws during **Change target**, the two-step rollback
  (`session.undo()` + `resyncSession()`) restores the original attachment, reports a visible
  `role="alert"` on throw, and leaves the telemetry badge and `#d=` hash untouched.
- A5: Endpoint pick mode is mutually exclusive with **Add connector** pick mode, blocks canvas
  keyboard mutation shortcuts while active, cancels on `Escape` ahead of `RoadmapDrawer` and
  deselect (behind modals), and cancels on generation start (spec 0029), prompt submission,
  candidate application, clear, session replacement (`New`/`Open`), or selection change away from
  the connector.
- A6: **Add connector** (spec 0025) remains box-only and existing `0033-A1`–`0033-A5` endpoint
  editing behaviors remain intact with `specs/0033-connector-endpoint-editor.md` amended.

## Out of scope

- Dragging connector endpoints directly on the canvas.
- Changing **Add connector** (spec 0025) to accept lines as initial endpoints.
- Moving free-point coordinates or adjusting attached `offset` / `out` standoff (covered by spec
  0039).
