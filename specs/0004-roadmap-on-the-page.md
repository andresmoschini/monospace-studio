---
id: 0004
title: Roadmap on the page
status: draft
---

# 0004 — Roadmap on the page

## Scope

The page gains an explanatory roadmap section that says where Monospace Studio is heading: what it
does today, what arrives next and what comes later. The direction follows the stage order of the
monospace project itself — core, CLI, terminal editor, WebAssembly, then the web app — and this
studio is that web stage beginning. The rendered diagram stays on the page below or beside the text,
rendered exactly as spec 0003 leaves it.

The roadmap names capabilities that later specs deliver — generating a drawing from a prompt,
opening a drawing from a JSON file, and editing a session with undo and redo — as coming, in that
order. It must not present any of them as already working before their own spec is implemented.
Styling stays within the existing stylesheet approach; exact wording and visual treatment are
settled at implementation time and are not part of this spec.

## Acceptance criteria

- A1: The page shows a roadmap section with three horizons — today, next and later — each carrying
  at least one named item.
- A2: The next horizon names, in order, generating a drawing from a prompt, opening a drawing from a
  JSON file, and editing a session with undo and redo.
- A3: The roadmap is the only new page content: the diagram rendered through the session still
  appears with the same text as before the section was added.
- A4: The roadmap links to the monospace repository on GitHub.

## Out of scope

- Implementing any capability the roadmap names.
- A separate landing page or routing; the roadmap is a section of the existing page.
- Choosing the copy's language as a policy; the words on the page are an implementation detail this
  spec does not fix.
- Dates or promises for the later horizon.
