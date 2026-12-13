# Ship Log (`SHIP-LOG.md`)

Public build history (may be summarized for Wrapped). Log every deployed version that real users can
try. Keep entries factual and concise. Never include raw PII, external links from peer feedback, or
private sponsor tech bugs (Linq, Fetch.ai/Agentverse/ASI:One, Nebius Token Factory, Shelled AI bugs
go only in private `sponsor_feedback`).

## v1 (2026-12-13) — Editor UI Overhaul & Interactive Roadmap for Merry Shipmas

- **Working public URL:** `https://monospace-studio.andresmoschini.workers.dev/`
- **What shipped:** Transformed the initial viewer into a full-viewport (`100dvh`) drafting studio
  powered by `monospace-wasm` with zero login wall:
  - Top bar with `Monospace Studio` title, `Merry Shipmas '26` link badge, live `WASM Live` status
    pill, interactive `Roadmap · Next: AI Prompt` toggle, `Share studio`, `Docs`, and GitHub links
    with unified link styling.
  - Full-bleed drafting canvas anchored at `(0, 0)` with sticky top-left cell rulers (`0..98`
    columns, `0..29` rows), bidirectional scroll, `Copy diagram as text`, `Zoom` (`75%`–`150%`), and
    `Grid & Rulers` controls preserving exact monospaced `<pre>` spacing (`line-height: 1.15`,
    `white-space: pre`).
  - Slim left ghost toolbar previewing upcoming `NEXT` tools (`AI Prompt Generator`,
    `Open/Save JSON / TXT`, `Select & Move`, `Undo / Redo`) and `LATER` tools (`Draw Shape`,
    `Text Tool`), linked directly to the corresponding Roadmap horizons.
  - Expandable right-side Roadmap drawer showing all five monospace stages (`core` through
    `web app`) and `Now` / `Next` / `Later` horizon cards without claiming unimplemented features
    work yet.
  - Bottom status bar displaying tracked cell owners (`29 rows x 98 columns`), grid dimensions
    (`29 × 98`), `monospace-wasm` engine state, and repository link.
  - Mobile responsive layout (`< 768px`) with 2D touch panning, compact top bar, floating bottom
    tool rail, and full-height Roadmap modal sheet.
- **User or peer signal:** Initial launch milestone so outside users and judges experience a real
  developer drafting workspace in under 30 seconds while seeing the exact build roadmap.
- **Verification:** `npm run fix` and `npm run check` passing all 11 gate steps (22 Vitest tests
  including existing `0002` and `0004` acceptance criteria plus workspace interaction tests), plus
  visual verification on desktop and mobile screens.
- **Telemetry check:** Pending Rung 2 connection (`/u.js` in `<head>` via `/ms/build`).
- **Journey note (optional, for Wrapped):** Keeping exact `1ch` monospace rulers aligned with the
  WASM `<pre>` canvas across zoom levels gave the viewer a real drafting-tool feel with zero extra
  UI libraries.
