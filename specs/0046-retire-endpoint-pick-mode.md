---
id: 0046
title: Retire legacy endpoint pick mode and simplify pointer/shortcut guards
status: implemented
---

# 0046 — Retire legacy endpoint pick mode and simplify pointer/shortcut guards

## Scope

Complete Wave 3 cleanup by removing the legacy canvas endpoint pick mode (`endpointPick` /
`activeEndpointPick`) now superseded by direct mouse connector terminal dragging (`specs/0044`) and
direct connector creation (`specs/0045`):

- **`ConnectorEndpointEditor` (`src/workspace/ConnectorEndpointEditor.tsx`):**
  - Remove the **Attach** and **Change target** buttons and their props (`attachableTargetIds`,
    `activePick`, `onToggleEndpointPick`).
  - Preserve all direct fine-editing controls in `ConnectorEndpointEditor`: endpoint summary,
    attached `anchor` select, `offset` step controls, `Out −` / `Out +` standoff controls, `Reset`,
    **Make free point**, free-point `exit` select and coordinate step controls, terminal `tip`
    select and custom glyph input, and **Swap ends** (`specs/0033` and `specs/0039`).
- **State, helpers, and banner removal:**
  - Remove `endpointPick`, `activeEndpointPick`, `handleToggleEndpointPick`, `handleEndpointPick`,
    and `cancelEndpointPickMode` from `src/editing/use-connector-editing.ts`,
    `src/editing/use-shape-editing.ts`, `src/generation/use-generation-bridge.ts`, and
    `src/App.tsx`.
  - Delete `src/editing/pick-mode.ts` (and its unit test file) and remove its entry from
    `PURE_MODULES` in `eslint.config.ts`.
  - Remove `derivePickModeBanner` (`src/workspace/workspace-view-model.ts`), the
    `<p className="connector-status" role="status">` banner (`src/workspace/WorkspaceShell.tsx`),
    and `.connector-status` styles (`src/styles/prompt.css`), along with any now-unused pick-mode
    helpers (`defaultAttachAnchor`, `isAttachableTargetShape`, etc.).
- **Pointer machine and shortcut simplification:**
  - Remove `pickModeActive` from `src/canvas/pointer-machine.ts`,
    `src/canvas/use-canvas-pointer.ts`, and `src/workspace/shortcut-dispatch.ts`.
  - Simplify the `Escape` cascade to:
    `active pointer drag > New diagram modal > Edit text dialog > active creation tool > RoadmapDrawer > clear selection`.
- **Architecture baseline and spec traceability:**
  - Update `tools/architecture-baseline.json` to remove the obsolete
    `ConnectorEndpointEditor<anonymous#0>` entry once its cyclomatic complexity drops to `<= 20` (no
    new entries added to `tools/architecture-baseline.json` or `tools/crap-baseline.json`).
  - Mark `specs/0038-attach-and-retarget-connectors.md` as `status: superseded` while keeping all
    live criteria in `specs/0033`, `specs/0039`, `specs/0041`, `specs/0042`, `specs/0043`,
    `specs/0044`, and `specs/0045` verified by tests.

## Acceptance criteria

- A1: `ConnectorEndpointEditor` no longer renders **Attach** or **Change target** buttons, while
  preserving **Make free point**, `anchor`, `offset`/`out`, `Reset`, `exit`, free-point movement,
  `tip`/custom glyph, and **Swap ends** in full sync with direct pointer drags (`0033`, `0039`,
  `0044`).
- A2: Legacy `endpointPick` / `activeEndpointPick` state, `src/editing/pick-mode.ts` (and its
  `PURE_MODULES` entry), `derivePickModeBanner`, and `.connector-status` banner markup/styles are
  completely removed.
- A3: `pickModeActive` is removed from `pointer-machine.ts`, `use-canvas-pointer.ts`, and
  `shortcut-dispatch.ts`; `Escape` follows the simplified cascade (`active drag > New diagram modal
  > Edit text dialog > active creation tool > RoadmapDrawer > clear selection`) without pick-mode
  > branches.
- A4: `tools/architecture-baseline.json` removes the stale `ConnectorEndpointEditor` complexity
  entry (bringing `ConnectorEndpointEditor` within the `<= 20` ceiling) and introduces zero new
  baseline entries in `tools/architecture-baseline.json` or `tools/crap-baseline.json`.
- A5: `specs/0038-attach-and-retarget-connectors.md` is marked `status: superseded`, and all live
  specs (`0033`, `0039`, `0041`, `0042`, `0043`, `0044`, `0045`) remain green under `npm run check`.

## Out of scope

- Adding a target `<select>` dropdown inside `ConnectorEndpointEditor` (attaching and retargeting
  endpoints is exclusively mouse-driven via `specs/0044` and `specs/0045`).
- Changing connector rendering, snapping rules, or `monospace-wasm` commands.
