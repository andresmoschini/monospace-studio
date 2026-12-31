# Project Plan (`PLAN.md`)

Keep this file short and current. Your coding agent reads it before every change.

## Identity

- **Project name:** Monospace Studio
- **One-line pitch:** Web studio for anyone who needs plain-text ASCII/Unicode diagrams (powered by
  `monospace-wasm`, the web stage of [monospace](https://github.com/andresmoschini/monospace)) that
  diff cleanly in Git, paste into Markdown and PRs, and read anywhere without a special viewer.
- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **Public GitHub repo:** `https://github.com/andresmoschini/monospace-studio`
- **Team (1 to 2 builders):** Team of 2 (`andresmoschini` + `rocio`)

## 30-Second First-Time Test

Describe the exact path a first-time visitor or judge takes with zero login wall:

1. Open `https://monospace-studio.andresmoschini.workers.dev/` with zero login wall — the
   full-screen drafting studio opens immediately with an empty diagram (no built-in startup
   drawing), synchronized rulers and grid, a compact sidebar, and the About & Roadmap panel on
   desktop. The sidebar brand links to the parent Monospace project as `Part of Monospace`.
2. Type a prompt in the AI modal opened from `File → New from AI` or the floating `Ask AI` pill,
   pick a **Profile** (`Luna · medium`, `Luna · low`, or `Mini · low`), and generate with **Create /
   Replace**, **Modify**, or **Add below**; the view auto-scrolls minimally to the accepted drawing
   and shows telemetry with model, latency, tokens/s, profile and effort. Mutating controls lock
   while the request is in flight, focus returns to the trigger when the modal closes, and undo or
   redo works for any generation or edit.
3. Draw and edit directly on the canvas: select, drag to move, resize boxes and lines, rotate lines
   (`R`), reorder Z-layers (`PageUp`/`PageDown`/`Home`/`End`), change **Stroke**, edit box text
   (`Enter`), duplicate, delete, or create new boxes, lines, and connectors with the **Tools** 2x2
   grid (`Select`, `Box`, `Line`, `Connector`). Select a connector to tune anchors, exits, offsets,
   standoffs, terminal glyphs, and swap ends. Open/save JSON or plain text, export `.txt`, copy as
   Markdown, share a `#d=v1.<payload>` link, pan freely, and zoom around the cursor. Edits autosave
   to browser storage and recover after reload; `New` clears the canvas in one undoable step. About
   & Roadmap shows `Now` / `Next` / `Later`, with Monospace links above the fold and a single
   `View on GitHub` button.

## Completed milestones

- [x] Wave 2 confidence and connectors (Specs 0026–0033)
- [x] Feedback-driven v7 (Specs 0034–0035; PR #94)
- [x] Wave 3 editing parity (Specs 0036–0040, #41)
- [x] Block S1 (Specs 0041–0042): `monospace-wasm@0.2.0` session contract and free camera with
      discrete pan/zoom, cursor-centered zoom, synchronized rulers/grid, and AI/keyboard navigation
- [x] Block S2 (Specs 0043–0044): direct pointer move/resize through the SVG overlay and direct
      pointer connector terminals, anchor snapping, and free connector body dragging
- [x] Block S3 (Specs 0045–0046): direct pointer creation tools (`Select`, `Box`, `Line`,
      `Connector`) and retirement of the legacy endpoint pick mode
- [x] Block S4 (Specs 0047–0048): connector tool hover anchor preview and auto-orienting lines
- [x] Wave U1 (Spec 0049): redesigned UI chrome — inline SVG icons, informative Toast system,
      redesigned StatusBar, About & Roadmap panel, seven-section Toolbar without TopBar or
      NewDiagramDialog, compact History/Actions/Order/Properties, and unified AI modal with floating
      `Ask AI` pill
- [x] Wave U1b (Spec 0051): Monospace links above the fold and `Part of Monospace` in the sidebar,
      consolidated `View on GitHub` link, four-row `File` and 2x2 `Tools`, golden AI sparkles via
      CSS and balanced chrome brightness, focus restoration across About & Roadmap and the AI modal,
      `Use Save instead.` Share wording, and pruned unused U1 exports; both baselines stay empty

## Next milestone

- **Goal:** Merge Wave U1b (`0051`) to `main`, then complete and rebase Wave U2 (`0050`, direct
  canvas and keyboard polish) before merging it.
- **Scope of Wave U2:** 8 box resize handles with semantic cursors, richer connector snap and offset
  feedback, `Tab` selection cycling, shortcut parity, multi-selection and alignment helpers,
  connector text labels (with `monospace` core support), and SVG/PNG export. See the roadmap `Next`
  section in `README.md` and About & Roadmap for the latest list.
- **Done when:** Wave U1b is merged first, Wave U2 is rebased on `main` and merged with a green
  gate, and no baseline entries are added.
