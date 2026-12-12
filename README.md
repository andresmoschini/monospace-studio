# Monospace Studio

A Vite, React and TypeScript app. It currently renders a hello-world page — the starting point
everything else is built on.

## Run it

Prerequisite: Node, at the version `.nvmrc` names.

```sh
npm run setup   # install the tooling exactly as package-lock.json describes it
npm run dev     # the Vite dev server
```

Other commands:

```sh
npm run build   # the production build
npm run typecheck # the TypeScript checks
npm test        # the app tests
npm run fix     # auto-fix what the gate can fix
npm run check   # the whole quality gate; this is what CI runs
```

## Layout

| Path              | What it is                                                         |
| ----------------- | ------------------------------------------------------------------ |
| `index.html`      | The page shell; loads `src/main.tsx`                               |
| `src/`            | The app: `App.tsx`, its styles and its tests                       |
| `specs/`          | Feature specifications and their acceptance criteria               |
| `tools/gate.mjs`  | The quality gate: the single definition of green                   |
| `tools/lib/`      | Gate helpers (tool resolution, line endings, hooks, tooling state) |
| `AGENTS.md`       | Instructions for agents working in this repository                 |
| `CONTRIBUTING.md` | Setup, the gate's steps, dependency policy and the hooks           |
