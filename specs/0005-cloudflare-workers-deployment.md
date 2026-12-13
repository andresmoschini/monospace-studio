---
id: 0005
title: Host the app and API on Cloudflare Workers
status: implemented
---

# 0005 — Host the app and API on Cloudflare Workers

## Scope

Monospace Studio gains a Cloudflare Workers deployment setup so the built Vite client assets and
same-origin server-side API endpoints deploy and run together. Serving API routes from the same
origin beside the static app is the foundation spec 0006 requires so the browser never talks to an
AI provider directly or holds provider credentials.

The repository adds `wrangler` as an exact-pinned devDependency (following the dependency policy in
`CONTRIBUTING.md`) and a Wrangler configuration file wiring the `vite build` output as static assets
alongside a TypeScript Worker entry point under `worker/` handling `/api/*` requests. Before any
upstream provider is wired in, the Worker exposes `GET /api/health` returning HTTP 200 with
`{"ok": true}` and answers HTTP 404 with a JSON error payload for unknown `/api/*` paths instead of
falling through to the client `index.html`. Non-API requests serve the built client assets.

The Worker code is written in TypeScript under `strict` and is covered by the existing
`npm run check` gate (`lint`, `typecheck`, `test` and `build`) — no checks live outside
`tools/gate.mjs`. Local development serves both the client app and `/api/*` on the same origin, and
local secret files (`.dev.vars`) are listed in `.gitignore` so secrets are never committed.

## Acceptance criteria

- A1: A Wrangler configuration file wires the built static client assets together with a TypeScript
  Worker entry point that handles `/api/*` routes.
- A2: `GET /api/health` returns HTTP 200 with JSON `{"ok": true}`.
- A3: Requests to unknown `/api/*` routes return HTTP 404 with a JSON error body rather than serving
  the client HTML.
- A4: Non-API requests serve the built client application assets without exposing Worker source or
  server-side bindings.
- A5: Worker source and Worker tests are verified by `npm run check` (`lint`, `typecheck`, `test`
  and `build`) with no checks outside `tools/gate.mjs`.
- A6: Local development serves the client app and `/api/*` on the same origin, and `.dev.vars` is
  gitignored.

## Out of scope

- Calling any AI provider or implementing prompt generation (spec 0006).
- Configuring rate-limiting bindings or rules (added alongside the generation endpoint in spec
  0006).
- Provisioning Cloudflare accounts, custom domains, or production secrets in CI.
