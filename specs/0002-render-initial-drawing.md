---
id: 0002
title: Render the initial drawing with monospace-wasm
status: superseded
---

# 0002 — Render the initial drawing with monospace-wasm

## Scope

Objective: the page renders the existing initial drawing in full, through the WebAssembly renderer,
with the drawing kept as a typed object instead of JSON text.

Superseded by spec 0003, which renders the same drawing through a `MonospaceSession` of
`monospace-wasm` 0.1.9; this file is kept as history and its test citations moved to spec 0003. The
fixed-size window named in earlier wording of this file was corrected on 2026-12-15 (see spec 0003):
the render window is sized to the available canvas space, and the statements below use that window.

- The drawing lives in `src/drawing.ts` as a literal exported as
  `export const drawing: Description = { … }`. No `JSON.parse` or `JSON.stringify` touches the
  drawing anywhere in the app.
- The app imports `renderDescription` and the types `Description`, `WindowRect` and
  `RenderedPicture` from `monospace-wasm`, and calls `renderDescription(drawing, window)` with a
  window sized to the available canvas space.
- The returned `text` is painted in a `<pre>` with a monospace font, line height 1 and no trimming
  of spaces, so alignment is exactly what the renderer produced.
- The returned `owners` is kept in component state, without interaction yet, and its dimensions are
  shown on the page so the stored state is observable: `owners[row][column]` is the id of the shape
  that decided that cell, or `null`.
- Spec 0001 (hello-world page) is superseded by this one: the heading and the rendered drawing
  replace the placeholder page.
- In the Vite dev server the package is excluded from dependency optimization
  (`optimizeDeps.exclude` in `vite.config.ts`): the glue and the `.wasm` instance import each other,
  and optimization splits them into two module instances, which leaves the glue's `wasm` undefined
  and the page blank.

Exact dependency: `monospace-wasm` 0.1.8, installed from its GitHub Release tarball — it is not
published to the npm registry:

```sh
npm i https://github.com/andresmoschini/monospace/releases/download/v0.1.8/monospace-wasm-v0.1.8-bundler.tar.gz
```

`package.json` and `package-lock.json` stay consistent, so a clean install from that tarball
reproduces the tree.

API use: the renderer is synchronous and pure over its inputs — a `Description` and a window
rectangle in, a `RenderedPicture` (`text` plus `owners`) out. The package's own types are used as
they are; no parallel types are declared for the drawing or the result, and no `any` stands in for
either.

Errors: if `renderDescription` throws, the page shows a visible notice with the received error
converted to a string. There is no blank page and no unhandled error. This covers a refusal by
`renderDescription` itself: with the bundler target the `.wasm` is instantiated at import time, so a
deploy that serves it at a wrong path or with a wrong MIME type still fails before the app loads,
with only a console error.

## Acceptance criteria

- A1: The page renders the initial drawing — including the box with "Hello\nWorld!" — in a monospace
  `<pre>` without trimming, in the render window sized to the available canvas space.
- A2: The drawing is a typed literal in `src/drawing.ts` exported as
  `export const drawing: Description`, and no app code passes it through JSON text.
- A3: `owners` from the render result is stored in component state, indexed `[row][column]` by the
  id of the shape that decided the cell, or `null`.
- A4: When `renderDescription` throws, a visible notice shows the error as a string instead of a
  blank or half-rendered page.
- A5: A test renders a small drawing through `renderDescription` and asserts the exact expected
  text.
- A6: A test asserts that `owners` marks the front shape in an overlapped cell.

## Out of scope

- Editing the drawing, interactive selection, and any use of `owners` beyond storing it and
  reporting its dimensions.
- Reading files, exporting the drawing or its render, and publishing the app to any hosting.
- Sizing the render window from the available screen space and re-rendering it on zoom or scroll
  (spec 0009), and choosing glyph styles.
