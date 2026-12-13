---
id: 0004
title: Roadmap on the page
status: draft
---

# 0004 — Roadmap on the page

## Scope

The page gains a static roadmap section explaining where Monospace Studio sits and where it is
heading. The direction follows the stage order of the monospace project itself — core, CLI, terminal
editor, WebAssembly, then the web app — and Monospace Studio is that web stage beginning. The
rendered diagram stays on the page below or beside the roadmap, rendered through the session exactly
as spec 0003 leaves it.

All user-facing copy across Monospace Studio is in English from this spec onward (replacing the
temporary Spanish-copy note from superseded spec 0001).

The roadmap presents three horizons — **now**, **next** and **later** — and names the studio's
milestones (prompt-based diagram generation, opening and saving JSON and text files, and interactive
session editing with undo and redo) alongside longer-term editor goals (such as richer shape editing
controls and keyboard parity with the terminal editor). Copy is written so the roadmap stays
accurate and non-contradictory as subsequent specs ship: while unimplemented capabilities must not
be claimed as already working when this spec lands, later specs may promote items between horizons
without conflicting with this spec's acceptance criteria. Styling stays within the existing
stylesheet approach; exact wording and visual layout are settled at implementation time.

## Acceptance criteria

- A1: The page renders a roadmap section in English with three horizons — now, next and later — each
  carrying at least one named item.
- A2: The roadmap names the monospace project stages (core, CLI, terminal editor, WebAssembly and
  web app) and links to the monospace repository on GitHub.
- A3: The roadmap names the studio's planned milestones — prompt-based generation, opening and
  saving files, and interactive editing with undo and redo — without claiming unimplemented
  capabilities already work at implementation time.
- A4: The diagram rendered through the session remains on the page with the same rendered text as in
  spec 0003.

## Out of scope

- Implementing any capability the roadmap names.
- A separate landing page or routing; the roadmap is a section of the existing page.
- Automatic roadmap synchronization or dates and delivery commitments for any horizon.
