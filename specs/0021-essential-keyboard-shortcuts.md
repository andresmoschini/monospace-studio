---
id: 0021
title: Essential canvas and history keyboard shortcuts
status: implemented
---

# 0021 — Essential canvas and history keyboard shortcuts

## Scope

Add a global `window` `keydown` shortcut handler so users can move, delete, edit text, undo/redo,
and dismiss selection quickly without clicking toolbar buttons repeatedly or refocusing the canvas
after toolbar clicks, and surface those bindings directly on the left Toolbar.

- **Editable-target and IME guard**: ignore non-Escape shortcuts whenever the event target is an
  editable element (`<input>`, `<textarea>`, `<select>`, or `contenteditable` — including
  descendants and `Text` nodes inside `contenteditable` ancestors, such as `#diagram-prompt` and the
  text editor modal from spec 0020) or `event.defaultPrevented`. Ignore all shortcuts (including
  `Escape`) while IME composition is active (`event.isComposing` or `keyCode === 229`).
- **Desktop docked Roadmap vs mobile overlay**: on desktop (`>= 768px`), `RoadmapDrawer` renders as
  a docked non-modal side panel, so canvas shortcuts (`Arrow*`, `Shift+Arrow*`,
  `Delete`/`Backspace`, `Enter`, `R`, `PageUp`/`PageDown`/`Home`/`End`) remain active while it is
  open whenever the target is outside `#roadmap-drawer`. They are blocked when `RoadmapDrawer` acts
  as a full-screen mobile overlay (`roadmapOpen && isMobileViewport()`) or when `event.target` is
  inside `#roadmap-drawer`.
- **Bindings** (inactive while the text editor modal from spec 0020 is open):
  - `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight` (without `Ctrl`, `Meta`, `Alt`, or `Shift`):
    when a shape is selected (and not blocked by a mobile or focused `RoadmapDrawer`), calls
    `event.preventDefault()` and invokes the same 1-cell move path as spec 0008. When nothing is
    selected, does nothing and does not prevent default scrolling.
  - `Shift+ArrowUp`, `Shift+ArrowDown`, `Shift+ArrowLeft`, `Shift+ArrowRight` (without `Ctrl`,
    `Meta`, or `Alt`): amended by spec 0036 to resize the selected `box` in all four directions or
    the selected `line` along its active orientation (calling `event.preventDefault()` when
    handled), under the same guards and the spec 0029 mutation lock. Orthogonal `Shift+Arrow` on a
    line and any `Shift+Arrow` on a connector or empty selection are silent no-ops.
  - `Delete` / `Backspace` (without `Ctrl`, `Meta`, or `Alt`): when a shape is selected (and not
    blocked by a mobile or focused `RoadmapDrawer`), calls `event.preventDefault()` and invokes the
    same delete path as spec 0019. When nothing is selected, no-op.
  - `Enter` (without `Ctrl`, `Meta`, `Alt`, or `Shift`): when an active session has a selected `box`
    (same condition as `!editTextDisabled`, and not blocked by a mobile or focused `RoadmapDrawer`)
    and `event.target` is not an interactive control
    (`button, a[href], summary, [role="button"], [role="link"]`), calls `event.preventDefault()` and
    opens the spec 0020 text editor modal without inserting a newline. No-op without calling
    `preventDefault()` when nothing or a non-box (`line`/`connector`) is selected, modifiers are
    held, or focus is on an interactive control.
  - `R` (without `Ctrl`, `Meta`, `Alt`, or `Shift`): amended by spec 0037 to rotate the selected
    `line` between vertical and horizontal (calling `event.preventDefault()` when handled), under
    the same guards and the spec 0029 mutation lock. No-op without calling `preventDefault()` when
    nothing or a non-line (`box`/`connector`) is selected, or when modifiers are held.
  - `PageUp`, `PageDown`, `Home`, `End` (without `Ctrl`, `Meta`, `Alt`, or `Shift`): amended by spec
    0040 to reorder the selected shape (`forward`, `backward`, `toFront`, `toBack`, calling
    `event.preventDefault()` when handled), under the same guards, active pick-mode guards, and the
    spec 0029 mutation lock. No-op without calling `preventDefault()` when nothing is selected or
    when modifiers are held.
  - `Ctrl+Z` / `Cmd+Z` (without `Shift`, `Alt`): invokes Undo when `canUndo` is true (prevents
    default browser undo when handled).
  - `Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y` (without `Alt`; `Cmd+Y` is ignored): invokes Redo when
    `canRedo` is true (prevents default when handled).
- **Unified `Escape` precedence**: pressing `Escape` resolves **exactly one** active layer per
  keystroke, in strict order:
  1. Close the text editor modal (spec 0020) if open.
  2. Close `RoadmapDrawer` if open.
  3. Clear `selectedShapeId` if non-null.

  Coordinate `RoadmapDrawer`'s `Escape` handling with `App.tsx` so `App.tsx` owns the single
  authoritative layered-`Escape` path and two layers are never dismissed by a single keypress.

- **Toolbar shortcut hints**: the Edit section of the left Toolbar (`src/workspace/Toolbar.tsx`)
  renders right-aligned `<kbd className="tool-shortcut" aria-hidden="true">` hints (hidden below
  `768px`), `aria-keyshortcuts`, and updated `title` tooltips on `Move up`, `Move down`,
  `Move left`, `Move right`, `Delete`, `Edit text`, `Rotate line` (added by spec 0037 with `R`),
  `Bring forward`, `Send backward`, `Bring to front`, `Send to back` (spec 0040), `Undo`, and `Redo`
  (adapting Mac `⌫`/`⌘Z`/`⌘⇧Z` vs non-Mac `Del`/`Ctrl+Z`/`Ctrl+Y` labels) while keeping each
  button's exact accessible name.

Issue: #58 (tracker #70).

## Acceptance criteria

- A1: Unmodified `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight` move the selected shape by one cell
  via the spec 0008 move handler and prevent default scroll when a shape is selected (including
  while the desktop `RoadmapDrawer` panel is docked open); they are a no-op when nothing is
  selected, when modifier keys (`Ctrl`, `Meta`, `Alt`, or `Shift`) are held (with `Shift+Arrow`
  reserved for resizing per spec 0036), when the target is inside `#roadmap-drawer`, or when
  `RoadmapDrawer` is a mobile overlay.
- A2: `Delete` and `Backspace` delete the selected shape via the spec 0019 delete handler when a
  shape is selected (including while the desktop `RoadmapDrawer` panel is docked open); they are a
  no-op when nothing is selected, when modifier keys are held, when the target is inside
  `#roadmap-drawer`, or when `RoadmapDrawer` is a mobile overlay.
- A3: `Ctrl+Z`/`Cmd+Z` trigger Undo and `Ctrl+Shift+Z`/`Cmd+Shift+Z`/`Ctrl+Y` trigger Redo when
  available (`Cmd+Y` and `Alt`-modified combinations are ignored).
- A4: Canvas and history shortcuts do not fire when the event target is an `<input>`, `<textarea>`,
  `<select>`, or `contenteditable` element (including descendants and `Text` nodes inside it, such
  as `#diagram-prompt` or the text editor modal), or while the text editor modal is open.
- A5: `Escape` resolves strictly one layer per keystroke in order: text editor modal >
  `RoadmapDrawer` > clear canvas selection (and ignores IME composition keystrokes).
- A6: Plain `Enter` opens the spec 0020 text editor modal when a `box` is selected (preventing
  default so no stray newline is inserted) and is a no-op when nothing or a non-box is selected,
  when modifiers are held, when blocked by `#roadmap-drawer` or a mobile overlay, or when the target
  is an editable element or interactive control
  (`button, a[href], summary, [role="button"], [role="link"]`).
- A7: Edit toolbar buttons (`Move up`, `Move down`, `Move left`, `Move right`, `Delete`,
  `Edit text`, `Rotate line`, `Bring forward`, `Send backward`, `Bring to front`, `Send to back`,
  `Undo`, `Redo`) display `aria-hidden="true"` `.tool-shortcut` `<kbd>` hints (platform-aware on Mac
  vs non-Mac; `R` on `Rotate line` per spec 0037) and `aria-keyshortcuts` without changing their
  accessible names.

## Out of scope

- Full terminal-editor (`monospace` TUI) keyboard parity, sub-modes, or `vim` bindings.
- Configurable keybindings.
- Keyboard shortcuts for shape creation or stroke changes.
