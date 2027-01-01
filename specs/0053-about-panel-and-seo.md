---
id: 0053
title: About panel, engineering narrative, persistent DOM, and lightweight SEO
status: implemented
---

# 0053 — About panel, engineering narrative, persistent DOM, and lightweight SEO

## Scope

Replace the existing **About & Roadmap** drawer (`RoadmapDrawer`) with a focused, scannable
**About** panel, keep its semantic content mounted in the DOM when collapsed for accessibility and
search indexability, document the engineering workflow directly in `README.md`, and add build-time
static pre-rendering, dual-purpose metadata, structured data, crawl assets, and a social preview
image without adding any npm dependencies.

- **Single source of truth (`src/about/about-content.ts`, `src/config.ts`):**
  - Export `ROADMAP_URL` (`${STUDIO_REPO_URL}#roadmap`) and `ENGINEERING_DOCS_URL`
    (`${STUDIO_REPO_URL}#how-its-built`) from `src/config.ts`, keep `MONOSPACE_SITE_URL`,
    `REPO_URL`, `STUDIO_REPO_URL`, and `LIVE_URL`, and remove the unused `DOCS_URL` export.
  - Create a pure TypeScript module `src/about/about-content.ts` (registered in `PURE_MODULES` in
    `eslint.config.ts` and in the `feature` layer of `tools/checks/architecture.mjs`) exporting all
    About copy, stage items, external links, and a pure `renderAboutPreRenderHtml()` helper that
    outputs semantic `<main><article>` HTML (with `<h1>`, `<h2>`, paragraphs, and `<a href>` links)
    for build-time pre-rendering.
- **About panel UI, persistent DOM, and accessibility (`src/workspace/AboutDrawer.tsx`,
  `src/workspace/WorkspaceShell.tsx`, `src/workspace/shortcut-dispatch.ts`, `src/styles/about.css`,
  `src/styles/responsive.css`, `src/index.css`):**
  - Replace `RoadmapDrawer` with `AboutDrawer` (`id="about-drawer"`, `data-testid="about-drawer"`,
    width `316px` on desktop), retiring the inline `Now / Next / Later` cards and the visible
    `andresmoschini` user slug in link labels (superseding `0004` and refining `0049-A6`, `0051-A1`,
    `0051-A3`, and `0051-A4`).
  - Render the four content blocks in English: header (`About` + accessible `×` close button),
    prominent `View on GitHub` CTA button with the existing monochrome `16x16` inline `GitHubIcon`
    pointing to `STUDIO_REPO_URL`, one-paragraph Studio description, `PART OF MONOSPACE` section
    linking to `REPO_URL` with the compact 5-stage strip
    (`✓ Core · ✓ CLI · ✓ TUI · ✓ WASM · ● Web (WIP)`) and `Read the roadmap →` (`ROADMAP_URL`), and
    `HOW IT'S BUILT` section with two concise paragraphs and
    `Explore the harness & engineering docs →` (`ENGINEERING_DOCS_URL`).
  - Keep `<aside id="about-drawer">` permanently mounted in the DOM whether open or closed while
    preserving `localStorage` persistence under `monospace-studio.about-roadmap-open.v1`, desktop
    default-open / mobile default-closed first-visit behavior, focus transitions (skipping initial
    mount, moving focus to `About ◂` on close and to `×` on open), and `Escape` dismissal.
  - When closed, apply HTML `inert` and `.is-closed` (visually-hidden clip pattern matching
    `.prompt-modes-legend`, avoiding `display: none`) on `<aside>`, render `.drawer-backdrop` only
    when open, and render the `About ◂` reopen button (`aria-controls="about-drawer"`,
    `aria-expanded={false}`).
  - Scope the mobile (`< 768px`) full-screen drawer rule in `src/styles/responsive.css` to
    `.about-drawer:not(.is-closed)` so a closed drawer never intercepts canvas interaction on small
    viewports.
- **Repository documentation (`README.md`):**
  - Refresh `## Roadmap` in `README.md` so shipped Wave U2 (`0050`) and Wave U3 (`0052`)
    capabilities appear under `### Now` and are removed from `### Next`.
  - Add a concise `## How it's built` section in `README.md` (`#how-its-built`) describing the
    engineering philosophy, industry workflow terms, and links to `CONTRIBUTING.md`, `AGENTS.md`,
    `docs/architecture.md`, `docs/test-audits/`, and the parent `monospace` workflow doc without
    duplicating gate mechanics.
- **Lightweight SEO, build-time pre-render, and social preview (`vite.config.ts`, `index.html`,
  `public/robots.txt`, `public/sitemap.xml`, `public/og-image.png`, `docs/og-image.svg`):**
  - Add a Vite `transformIndexHtml` plugin in `vite.config.ts` that injects the output of
    `renderAboutPreRenderHtml()` inside `<div id="root">` in the built `dist/index.html`.
  - Add dual product-and-engineering `<title>`, `<meta name="description">`, canonical link, Open
    Graph (`og:type`, `og:url`, `og:title`, `og:description`, `og:image`, `og:image:width`,
    `og:image:height`, `og:image:alt`), Twitter Card (`summary_large_image`), and valid
    `SoftwareApplication` JSON-LD in `index.html`.
  - Add static crawl assets `public/robots.txt` and `public/sitemap.xml` plus the `1200x630` PNG
    social image `public/og-image.png` (keeping its editable vector source in `docs/og-image.svg`).

## Acceptance criteria

- A1: `src/about/about-content.ts` is registered as a pure module in `eslint.config.ts` and
  `tools/checks/architecture.mjs`, exports the About copy, 5 stages, and links derived from
  `src/config.ts` (without `DOCS_URL`), and generates semantic pre-render HTML via
  `renderAboutPreRenderHtml()` containing the heading, Studio description, Monospace stages,
  engineering summary, and all four links (`STUDIO_REPO_URL`, `REPO_URL`, `ROADMAP_URL`,
  `ENGINEERING_DOCS_URL`).
- A2: `AboutDrawer` renders the `About` heading, accessible `×` close button, prominent
  `View on GitHub` CTA with monochrome `16x16` `GitHubIcon` above the fold, Studio description,
  `PART OF MONOSPACE` with `✓ Core · ✓ CLI · ✓ TUI · ✓ WASM · ● Web (WIP)` and `Read the roadmap →`,
  and `HOW IT'S BUILT` with `Explore the harness & engineering docs →`, with no `Now / Next / Later`
  cards, no separate `Docs` link, and no `andresmoschini` text slug.
- A3: `<aside id="about-drawer">` stays mounted in the DOM when closed with the HTML `inert`
  attribute and `.is-closed` visually-hidden class (not `display: none`), `.drawer-backdrop` mounts
  only when open, `.about-drawer:not(.is-closed)` guards the mobile (`< 768px`) full-screen rule in
  `src/styles/responsive.css`, `localStorage` persistence (`monospace-studio.about-roadmap-open.v1`)
  and `Escape` / focus transitions between `×` and `About ◂` work cleanly on desktop and mobile.
- A4: `README.md` contains an up-to-date `## Roadmap` (reflecting shipped direct-canvas/keyboard
  polish and sticky creation tools under `### Now`, not `### Next`) and a `## How it's built`
  section linking to `CONTRIBUTING.md`, `AGENTS.md`, `docs/architecture.md`, and the parent
  `monospace` workflow documentation.
- A5: `index.html` and the Vite `transformIndexHtml` pre-render output carry the dual-purpose
  `<title>` and `<meta name="description">`, `<link rel="canonical">`, Open Graph and Twitter Card
  tags pointing to `og-image.png` (`1200x630`), valid `SoftwareApplication` JSON-LD linking
  `STUDIO_REPO_URL` and `REPO_URL`, and the pre-rendered About semantic HTML inside
  `<div id="root">`.
- A6: `public/robots.txt`, `public/sitemap.xml`, and `public/og-image.png` (`1200x630` PNG) exist
  with valid canonical `LIVE_URL` references and are copied into `dist/` by `vite build`, while
  `tools/architecture-baseline.json` and `tools/crap-baseline.json` remain empty.

## Out of scope

- Adding any npm runtime or dev dependency to `package.json`.
- Changing the initial default-open desktop / default-closed mobile state of the About panel.
- Modifying `worker/index.ts`, `wrangler.jsonc`, `monospace-wasm`, `PLAN.md`, or `SHIP-LOG.md`.
- Creating a separate `docs/engineering.md` file duplicating `CONTRIBUTING.md`.
