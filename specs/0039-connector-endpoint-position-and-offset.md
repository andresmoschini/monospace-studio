---
id: 0039
title: Connector endpoint position, offset, standoff, and reset
status: implemented
---

# 0039 — Connector endpoint position, offset, standoff, and reset

## Scope

Add fine-grained endpoint adjustment inside `ConnectorEndpointEditor` using `monospace-wasm`'s
`moveEndpoint` and `resetEndpoint` commands, matching TUI semantics without capturing global arrow
keys.

- **Pure endpoint builders and accessors (`src/workspace/connector-endpoint-options.ts`)**:
  - Add `endpointOffset(endpoint)` returning `{ dx, dy }` (defaulting to `{ dx: 0, dy: 0 }`).
  - Add `endpointOut(endpoint)` returning the non-negative standoff count (defaulting to `0`).
  - Add `canResetEndpoint(endpoint)` returning `true` only for an attached (`reference`) endpoint
    whose `offset.dx !== 0 || offset.dy !== 0 || out !== 0`.
  - Add `buildMoveEndpointCommand(id, end, by, out)` and `buildResetEndpointCommand(id, end)`.
- **Compact endpoint adjustment controls (`src/workspace/ConnectorEndpointEditor.tsx`)**:
  - For a **free (`point`)** endpoint (`From` / `To`):
    - Render four compact directional buttons (`←`, `↑`, `→`, `↓`) with accessible labels
      (`Move From endpoint left/up/right/down` and `Move To endpoint left/up/right/down`)
      dispatching `{ kind: "moveEndpoint", id, end, by, out: 0 }`.
    - Do not render standoff (`Out`) or **Reset** controls for a free point.
  - For an **attached (`reference`)** endpoint (`From` / `To`):
    - Display the current offset and standoff readout (e.g. `Offset (dx, dy)` and `Out n`).
    - Render four compact directional offset buttons (`←`, `↑`, `→`, `↓`) with accessible labels
      (`Offset From endpoint left/up/right/down` and `Offset To endpoint left/up/right/down`)
      dispatching `{ kind: "moveEndpoint", id, end, by, out: 0 }`.
    - Render standoff controls: `Out −` (`aria-label` `Out − (Decrease From/To standoff)`,
      `by: { dx: 0, dy: 0 }, out: -1`, disabled when `endpointOut(endpoint) === 0 || disabled`) and
      `Out +` (`aria-label` `Out + (Increase From/To standoff)`, `by: { dx: 0, dy: 0 }, out: 1`).
    - Render a **Reset** button (`Reset From endpoint` / `Reset To endpoint`), enabled strictly when
      `canResetEndpoint(endpoint) && !disabled`, dispatching `{ kind: "resetEndpoint", id, end }`.
- **Keyboard non-interference (`src/App.tsx`)**:
  - Do not introduce a modal arrow-key submode; global `Arrow` keys continue to move the selected
    shape (spec 0021 A1).
- **Runtime, history, and error semantics (specs 0008, 0027, 0029, 0033)**:
  - Dispatch every `moveEndpoint` and `resetEndpoint` command via `runConnectorCommand` in
    `src/editing/connector-commands.ts` so `runUserMutation()` / `mutationsLocked`, `null` silent
    no-op, `throw` `role="alert"`, Undo/Redo, draft persistence, and telemetry badge / `#d=` hash
    clearing stay uniform across all connector controls.

## Acceptance criteria

- A1: A free (`point`) endpoint renders four directional move buttons (`left`, `up`, `right`,
  `down`) that dispatch `{ kind: "moveEndpoint", id, end, by, out: 0 }`, update the endpoint's
  coordinates and rendered diagram, preserve connector selection, and support Undo and Redo; no
  standoff or reset controls are rendered for free points.
- A2: An attached (`reference`) endpoint displays its offset and standoff values and renders four
  directional offset buttons (`by: { dx, dy }, out: 0`) plus `Out −` / `Out +` standoff buttons
  (`by: { dx: 0, dy: 0 }, out: ±1`, with `Out −` disabled when `out === 0`), updating the values and
  rendered diagram with Undo and Redo.
- A3: An attached endpoint renders a **Reset** button enabled strictly when `offset !== (0, 0)` or
  `out !== 0` (and unlocked); clicking it dispatches `{ kind: "resetEndpoint", id, end }`, resets
  both `offset` and `out` to zero, disables **Reset**, and supports Undo and Redo.
- A4: All endpoint position, offset, standoff, and reset controls are disabled while
  `mutationsLocked` (spec 0029), and global `Arrow` keys continue to move the selected shape without
  interference (spec 0021 A1).
- A5: `null` results are silent no-ops without clearing the telemetry badge or recording undo
  history; thrown errors show `role="alert"` leaving picture, selection, and Undo/Redo unchanged;
  recorded steps clear the telemetry badge and `#d=` hash and persist the draft.

## Out of scope

- Dragging connector endpoints or standoff handles on the canvas.
- Keyboard submodes that repurpose `Arrow` keys for endpoint movement.
- Custom multi-point waypoints or manual path routing.
