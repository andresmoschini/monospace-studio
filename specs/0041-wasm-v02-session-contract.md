---
id: 0041
title: Adopt monospace-wasm 0.2.0 session contract, PictureGeometry cache, and atomic operations
status: implemented
---

# 0041 — Adopt monospace-wasm 0.2.0 session contract, PictureGeometry cache, and atomic operations

## Scope

Upgrade Monospace Studio from `monospace-wasm` v0.1.11 to the pinned v0.2.0 bundler release and
align the session port, adapter, mutation call sites, and test doubles with the v0.2.0 contract:

- **Dependency bump:** pin `monospace-wasm` in `package.json` to
  `https://github.com/andresmoschini/monospace/releases/download/v0.2.0/monospace-wasm-v0.2.0-bundler.tar.gz`,
  update `package-lock.json`, and run `npm run setup`.
- **Pure geometry abstraction (`src/session/picture-geometry.ts`, registered in `PURE_MODULES`):**
  - Export `PictureGeometry` (`size`, `get(id)`, `has(id)`, `all()`, `boundsOf(id)`) and
    `createPictureGeometry(shapes)` backed by a `Map<number, ShapeGeometry>` that provides `O(1)`
    lookup by id and preserves drawing order (back-to-front).
  - `boundsOf(id)` returns `bounds` for a `box` or `line`, the bounding box of resolved
    `terminalCell` coordinates for a `connector` (`1x1` when only one endpoint resolves, `null` when
    both endpoints are unresolved `null`), and `null` when `id` is absent.
  - Import only types from `./diagram-session.ts` (never from `"monospace-wasm"` directly), keeping
    the package boundary in spec `0010` (`0010-A1`) intact.
- **Session port (`src/session/diagram-session.ts`):**
  - Re-export v0.2.0 types (`Affected`, `Bounds`, `PerformResult`, `Pos`, `ResolvedAnchor`,
    `ResolvedEndpoint`, `ShapeGeometry`).
  - Define `SessionPreviewResult` mirroring `PreviewResult` with `geometry: PictureGeometry` on the
    `applied` branch.
  - Update `DiagramSession`: `perform(command: Command): PerformResult`,
    `geometry(): PictureGeometry`,
    `preview(command: Command, window: WindowRect): SessionPreviewResult`,
    `undo(): Affected | null`, and `redo(): Affected | null`.
- **Session adapter (`src/session/wasm-session.ts`):**
  - Wrap `MonospaceSession.open(...)` in `WasmDiagramSession` (still the single value importer of
    `MonospaceSession`).
  - Cache `PictureGeometry` inside `WasmDiagramSession`: `geometry()` computes and caches on miss;
    `perform(command)` invalidates the cache only when `result.kind === "applied"`; `undo()` and
    `redo()` invalidate the cache only when their return value is non-null;
    `preview(command, window)` never invalidates the cache and wraps `raw.geometry` in
    `createPictureGeometry(...)` when `applied`; `free()` clears the cache and frees the underlying
    WASM session.
- **Explicit handling of `applied`, `noop`, and `invalid` across mutation call sites:**
  - Standard mutations in `src/editing/use-shape-editing.ts` (`move`, `resize`, `rotateLine`,
    `z-order`, `remove`, `add`, `clear`): `applied` settles via `settleRecordedStep`; `noop` returns
    silently without re-render, draft write, or badge clearing; `invalid` surfaces `result.reason`
    via `showSessionActionError` (same alert channel as thrown wire errors).
  - Controlled-input mutations (`handleStrokeChange` in `use-shape-editing.ts` and
    `runConnectorCommand` in `src/editing/connector-commands.ts`): `applied` settles with `"keep"`;
    `noop` performs a silent `snapBack()`; `invalid` shows `result.reason` and calls `snapBack()`;
    thrown errors surface the error and also call `snapBack()` so controlled inputs stay
    synchronized with the session.
  - Text edit dialog (`handleSaveTextEdit` in `src/workspace/use-edit-text-dialog.ts`): `applied`
    closes the editor and settles with `"keep"`; `noop` closes the editor silently; `invalid` keeps
    the editor open and sets `editingError = result.reason`.
  - AI candidate adoption (`applyCandidate` in `src/generation/use-generation-bridge.ts`): `applied`
    and `noop` (for example, an empty candidate on an empty canvas) succeed normally; `invalid`
    re-renders the actual session state, shows `result.reason`, and returns `false` without clearing
    selection or the `#d=` hash.
- **Atomic operations (single Undo step):**
  - `replaceWithCandidate` in `src/generation/apply.ts` (used by both AI `replace` and `modify`
    modes) executes
    `session.perform({ kind: "batch", commands: [{ kind: "clear" }, { kind: "import", diagram: candidate.describe() }] })`
    and always frees `candidate` in `finally`, removing manual `undo()` rollback logic.
  - `runConnectorAnchorChange` in `src/editing/connector-commands.ts` dispatches a single relaxed
    `hang` command through `runConnectorCommand` and returns its boolean outcome, removing the
    two-step `detachEndpoint` + `hang` rollback sequence.
- **Test doubles and existing suites:**
  - Update `src/test/support/fake-session.ts` with `geometry`, `onPerform` (default
    `{ kind: "noop" }`), `onPreview` (default `{ kind: "noop" }`), `geometryCalls`, and
    `previewCalls`, plus inline test wrappers.
  - Update historical test suites (`0013`, `0014`, `0023`, `0033`, `0038`) to assert single-step
    atomic Undo and Redo while keeping historical specs unmodified as records.

## Acceptance criteria

- A1: `package.json` pins `monospace-wasm` to the v0.2.0 bundler release, `DiagramSession` exposes
  `perform(): PerformResult`, `preview(): SessionPreviewResult`, and `geometry(): PictureGeometry`,
  and the package boundary check (`0010-A1`) remains green with only `diagram-session.ts` and
  `wasm-session.ts` importing `"monospace-wasm"`.
- A2: `PictureGeometry` (`src/session/picture-geometry.ts`) is in `PURE_MODULES`, preserves
  back-to-front drawing order in `all()`, provides `O(1)` `get`/`has` lookup, and computes
  `boundsOf(id)` for boxes, lines, connectors with two resolved endpoints, connectors with one
  resolved endpoint (`1x1`), connectors with two `null` endpoints (`null`), and unknown ids
  (`null`).
- A3: `WasmDiagramSession` caches `geometry()` across repeated reads, `render()` calls, `noop` and
  `invalid` `perform()` outcomes, `null` `undo()`/`redo()`, and `preview()` calls, and invalidates
  the cache after `perform()` returning `applied` and after non-null `undo()`/`redo()`.
- A4: `WasmDiagramSession.preview(command, window)` evaluates commands without mutating the session
  or Undo/Redo history, returns `SessionPreviewResult` with `PictureGeometry` when `applied`, and
  leaves the cached committed geometry intact.
- A5: Mutation call sites handle `applied`, `noop`, and `invalid` distinctly: standard mutations
  surface `invalid.reason` without mutating, `handleStrokeChange` and `runConnectorCommand` snap
  back on `noop`, show `invalid.reason` plus snap back on `invalid`, and show the error plus snap
  back on thrown errors, `handleSaveTextEdit` keeps the text dialog open with `invalid.reason` on
  `invalid` and closes silently on `noop`, and `applyCandidate` treats `invalid` as a failed
  adoption while allowing an empty-on-empty `noop`.
- A6: `replaceWithCandidate` (used by AI `replace` and `modify` modes) executes a single
  `batch([clear, import])` command, records one atomic Undo/Redo step on a non-empty canvas, frees
  the candidate session on all paths, and leaves the prior diagram untouched if `batch` returns
  `invalid` or throws.
- A7: Changing a connector anchor or retargeting an attached connector endpoint executes a single
  relaxed `hang` command via `runConnectorCommand`, records one atomic Undo/Redo step, propagates
  the settlement boolean, and leaves diagram and history unchanged on `noop`, `invalid`, or throw.

## Out of scope

- Free camera, pan/zoom controls, synchronized rulers, or pointer-event helpers (covered by spec
  `0042`).
- Direct mouse drag, resize overlays, connector endpoint handles, or direct creation tools (Blocks
  S2 and S3).
- Modifying the text of historical implemented specs (`0013`, `0014`, `0023`, `0033`, `0038`) or
  adding new entries to `tools/architecture-baseline.json` or `tools/crap-baseline.json`.
