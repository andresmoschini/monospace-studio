---
id: 0051
title: Polish Studio UI links, compact sidebar rows, visual spark, focus restoration, and U1 cleanup
status: implemented
---

# 0051 — Polish Studio UI links, compact sidebar rows, visual spark, focus restoration, and U1 cleanup

## Scope

Refine the Monospace Studio UI introduced in `0049` without modifying `monospace-wasm`, adding
external dependencies, or altering canvas pointer/shortcut modules reserved for `0050`:

- **Prominent Monospace visibility and consolidated GitHub link (`src/config.ts`,
  `src/ui/icons.tsx`, `src/workspace/RoadmapDrawer.tsx`, `src/workspace/Toolbar.tsx`):**
  - Export `MONOSPACE_SITE_URL` (`https://andresmoschini.github.io/monospace/`) from `src/config.ts`
    and add a monochrome `16x16` `GitHubIcon` (`stroke="currentColor"`, `fill="none"`) to
    `src/ui/icons.tsx`.
  - Add a discreet, always-visible **"Part of Monospace"** link pointing to `MONOSPACE_SITE_URL`
    directly under `┌┐ Monospace Studio` in the left `Toolbar` so the parent project remains visible
    even when **About & Roadmap** is collapsed.
  - Inside **About & Roadmap**, move the external links above the fold (directly below the drawer
    header, before the stages and horizons): display a prominent **Monospace** repository link
    (`andresmoschini/monospace` → `REPO_URL` with `GitHubIcon`) alongside a single **"View on
    GitHub"** button (`STUDIO_REPO_URL` with `GitHubIcon`) consolidating the former separate `Docs`
    and `andresmoschini/monospace-studio` links (refining `0049-A6`).
  - Restore an inline link to the Monospace website (`MONOSPACE_SITE_URL`) in the top drawer
    subtitle and weave at least one contextual inline link to the Monospace repository (`REPO_URL`)
    into the stages/roadmap prose, keeping `"andresmoschini/monospace"` unique inside
    `data-testid="roadmap"` (`0004-A2`).
- **About & Roadmap toggle focus management (`src/workspace/RoadmapDrawer.tsx`):**
  - Skip focus movement on initial mount so desktop default-open startup never steals focus.
  - Move focus to the `About & Roadmap ◂` floating tab when the drawer transitions from open to
    closed (`Hide ▸`, backdrop click, or `Escape`), and move focus to `Hide ▸` when the drawer
    transitions from closed to open.
- **Compacted and current Roadmap content (`src/workspace/RoadmapDrawer.tsx`, `README.md`):**
  - Compact `Now` into four concise bullets covering all shipped capabilities through `0049` (free
    camera pan/zoom/rulers/grid, direct canvas creation/move/resize/connector editing with hover
    anchor preview and auto-orienting lines, unified AI modal and profiles, streamlined
    sidebar/properties, export/share/shortcuts).
  - Refresh `Next` (direct-canvas & keyboard quick wins, multi-selection and alignment helpers,
    connector text labels, SVG and PNG image export) and `Later` (Professional Write style freehand
    keyboard drawing, multi-language UI, richer core primitives, cloud library/collaboration and
    generation resilience), keeping exact `README.md` parity (`0004-A1..A5`).
- **Compact `File` and `Tools` sidebar rows (`src/workspace/Toolbar.tsx`,
  `src/workspace/ToolPalette.tsx`, `src/styles/toolbar.css`, `src/styles/responsive.css`):**
  - Within the same 7 ordered sections from `0049-A7`, arrange `File` into 4 rows: full-width
    featured `New from AI`, then three 2-column rows (`New` | `Open`, `Save` | `Share`, and
    `Export .txt` | `Copy MD` preserving accessible labels `aria-label="Export as text"` and
    `aria-label="Copy as Markdown"` with descriptive `title` tooltips).
  - Arrange `Tools` into a 2×2 grid (`Select` | `Box`, `Line` | `Connector`) with icons and visible
    labels (no desktop clipping on `Connector`), preserving the horizontal mobile rail (`< 768px`).
- **Golden AI sparkles accent and balanced chrome brightness
  (`src/styles/{base,toolbar,prompt,roadmap,status-bar,responsive}.css`,
  `src/workspace/{Toolbar,AiFloatingPill,AiPromptModal,StatusBar}.tsx`):**
  - Keep every SVG in `src/ui/icons.tsx` strictly monochrome (`fill="none"`,
    `stroke="currentColor"`, `0049-A1`) while tinting `SparklesIcon` warm amber/gold (`#fbbf24`) via
    CSS across `New from AI`, `Ask AI`, and `AiPromptModal`.
  - Restore balanced visual brightness without editing `src/styles/canvas.css` or `src/index.css`:
    translucent sky-to-indigo gradient and soft glow on `Ask AI` and `About & Roadmap ◂`, a subtle
    luminous chip behind `┌┐`, crisper sky active-tool styling in `ToolPalette`, and a discreet
    decorative emerald status dot (`aria-hidden="true"`, no `"WASM Live"` text) in `StatusBar`.
- **AI modal focus restoration and post-U1 cleanup (`src/workspace/WorkspaceShell.tsx`,
  `src/workspace/AiFloatingPill.tsx`, `src/workspace/use-document-io.ts`, `src/ui/icons.tsx`,
  `src/workspace/workspace-view-model.ts`):**
  - Restore focus to the triggering control when `AiPromptModal` closes (both on dismissal and on
    successful generation): return focus to `New from AI` when opened from the sidebar, or to the
    remounted `Ask AI` pill button when opened from `AiFloatingPill` (without adding imports to
    `src/App.tsx`).
  - Update the oversized Share link error toast in `src/workspace/use-document-io.ts` to suggest
    `Save` instead of the retired `"Save diagram as JSON"` label (refining `0024-A2`).
  - Prune the 6 unused exported icons (`ArrowUpIcon`, `ArrowDownIcon`, `ArrowLeftIcon`,
    `ArrowRightIcon`, `CloseIcon`, `RotateIcon`) from `src/ui/icons.tsx` and the unused
    `OwnersSummary` / `deriveOwnersSummary` exports from `src/workspace/workspace-view-model.ts`,
    keeping `tools/architecture-baseline.json` and `tools/crap-baseline.json` empty.

## Acceptance criteria

- A1: Inside **About & Roadmap**, external links appear above the fold before the stages and
  horizons, featuring the `andresmoschini/monospace` link (`REPO_URL`) and a single
  `"View on GitHub"` link (`STUDIO_REPO_URL`) with a monochrome `16x16` `GitHubIcon` (replacing the
  separate `"Docs"` link), plus inline links to `MONOSPACE_SITE_URL` in the subtitle and `REPO_URL`
  in the roadmap/stages content while keeping `"andresmoschini/monospace"` unique inside
  `data-testid="roadmap"`.
- A2: The left `Toolbar` renders a `"Part of Monospace"` link pointing to
  `https://andresmoschini.github.io/monospace/` directly beneath `┌┐ Monospace Studio`, remaining
  visible in the DOM even when **About & Roadmap** is collapsed.
- A3: **About & Roadmap** does not steal focus on initial desktop mount; closing it (`Hide ▸`,
  backdrop, or `Escape`) moves focus to the `About & Roadmap ◂` floating tab, and opening it moves
  focus to `Hide ▸`.
- A4: `RoadmapDrawer.tsx` and `README.md` (`## Roadmap`) stay in exact parity (`0004-A1..A5`) with a
  compacted 4-bullet `Now` section covering shipped capabilities through `0049`, updated `Next`
  items (direct-canvas/keyboard polish, multi-selection & alignment, connector text labels, SVG/PNG
  export), and updated `Later` items (Professional Write style freehand drawing, multi-language UI,
  richer primitives, cloud/collaboration/resilience).
- A5: Within the 7 ordered `Toolbar` sections, `File` renders 4 rows (full-width `New from AI`,
  `[New | Open]`, `[Save | Share]`, and `[Export .txt | Copy MD]` retaining accessible names
  `"Export as text"` and `"Copy as Markdown"`), `Tools` renders a 2×2 grid with icons and visible
  labels (`Select`, `Box`, `Line`, `Connector`), and mobile (`< 768px`) navigation remains intact.
- A6: `SparklesIcon` keeps `stroke="currentColor"` and `fill="none"` in `src/ui/icons.tsx`
  (`0049-A1`) while AI controls (`New from AI`, `Ask AI`, and `AiPromptModal`) apply the golden
  sparkles accent class/CSS styling.
- A7: Balanced chrome brightness styling is applied across the brand mark chip, floating pills
  (`Ask AI` and `About & Roadmap ◂`), active tool button, and a decorative emerald status dot in
  `StatusBar` (with `aria-hidden="true"` and without reintroducing `"WASM Live"` or `"github.com"`
  in `StatusBar`, and without modifying `src/styles/canvas.css` or `src/index.css`).
- A8: Closing `AiPromptModal` (via `Close`, `Escape`, backdrop click, or successful generation)
  restores focus to `New from AI` when opened from the sidebar or to the remounted `Ask AI` floating
  pill when opened from the pill.
- A9: Oversized Share link failures suggest `"Save"` (no longer `"Save diagram as JSON"`), the 6
  unused icons (`ArrowUpIcon`, `ArrowDownIcon`, `ArrowLeftIcon`, `ArrowRightIcon`, `CloseIcon`,
  `RotateIcon`) and `deriveOwnersSummary` are removed, and `tools/architecture-baseline.json` and
  `tools/crap-baseline.json` remain empty.

## Out of scope

- Any changes to `monospace-wasm`, `package.json`, `package-lock.json`, `src/styles/canvas.css`,
  `src/App.tsx`, or `src/index.css`.
- Direct canvas 8-handle resize, connector visual feedback, `Tab` cycling, and new global shortcuts
  (covered in `specs/0050-canvas-interaction-and-shortcuts.md`).
- Implementing upcoming roadmap items (multi-selection, alignment, connector text labels, SVG/PNG
  export, freehand drawing, multi-language i18n).
- Deep mobile (`< 768px`) layout redesign beyond keeping existing mobile navigation functional.
