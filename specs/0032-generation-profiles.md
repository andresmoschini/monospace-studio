---
id: 0032
title: Choose a server-enforced generation profile (model and effort)
status: implemented
---

# 0032 — Choose a server-enforced generation profile (model and effort)

## Scope

Add a native profile selector to the prompt bar with three fixed keys. The client sends only the
opaque profile key; the Worker owns the model/effort table and validates the key before any upstream
call. This explicitly reverses spec 0006's "no model choice in the UI" decision and retires
`AI_MODEL_ID` in favor of the profile table plus `AI_DEFAULT_PROFILE`.

Issue: #22.

### Shared contract

Extend `shared/generate-contract.ts` with a shared `GenerationProfile` union and ordered list:

- `luna-medium` — model `gpt-6-luna`, reasoning effort `medium` (default; today's production
  behavior)
- `luna-low` — model `gpt-6-luna`, reasoning effort `low`
- `mini-low` — model `gpt-5.4-mini`, reasoning effort `low` (the pre-#17 configuration/rollback)

The request body adds optional `profile?: GenerationProfile`. The success response telemetry
becomes:

`{ "model": string, "latencyMs": number, "tokensPerSec": number | null, "profile": GenerationProfile, "effort": "low" | "medium" }`

`model` remains the model string reported by the upstream response (falling back to the profile's
model id). `profile` is the resolved key and `effort` the resolved effort actually applied. The
client never sends a model id, effort, base URL or provider choice; labels are display text only.
There is no persistence of the selected profile: each page load starts at `luna-medium`.

### Worker

Put the single profile table in `worker/config.ts` (or one small server module) mapping each key to
`{ modelId, effort }`. All model/effort values come from this table; the name-regex effort
derivation in `worker/ai-client.ts` is removed. For the OpenAI host (`api.openai.com`), send the
table's `effort` as `reasoning_effort` on the same payload as today's bounded
`max_completion_tokens` and strict `json_schema`; for a non-OpenAI-compatible base URL omit
`reasoning_effort` as before (profile still selects the model id).

Configuration:

- Remove `AI_MODEL_ID` from `Env`, `resolveAiConfig`, `.env.example`, `wrangler.jsonc` `vars` and
  `previews.vars`, and update every Worker/App test fixture that passes it.
- Add `AI_DEFAULT_PROFILE?: string` (default `luna-medium` when unset/blank) read from server-side
  env; copy `"AI_DEFAULT_PROFILE": "luna-medium"` into both `wrangler.jsonc` `vars` and
  `previews.vars` so previews do not lose it. An invalid configured default is a server
  configuration error (HTTP 502 `AI provider is not configured` before any upstream call).
- `POST /api/generate` accepts `profile` on initial and repair bodies (repair keeps the original
  profile key). If `profile` is absent/`undefined`, resolve the configured default. If it is
  non-string, unknown or outside the three keys, return HTTP 400
  `{ error: "Unknown generation profile" }` before rate-limiting/upstream (no upstream call). A
  malformed repair object remains A4's 400.
- Document the rollback story in spec 0006 and the PR: set `AI_DEFAULT_PROFILE=mini-low` to return
  default traffic to the previous model/effort; no code change or client release is needed.
- Add one real `mini-low` generation to verification (local `npm run dev:worker` with the configured
  provider credentials is acceptable, preview is fine, no production deploy), assert it returns HTTP
  200 with strict-schema output and telemetry `profile: "mini-low"`, `effort: "low"`. If the model
  rejects the strict schema/payload, do not silently substitute: report the failure; per-profile
  response-format choice is the documented fallback design in #22. Missing credentials/network or an
  upstream rejection is recorded as a concrete blocker/failure in the PR and carried to the
  docs/SHIP-LOG update; it is never reported as a successful verification.

### Client and UI

- `generateFromPrompt`/`requestCandidate` accept the profile key (default `luna-medium` for existing
  callers/tests) and serialize it as `profile` on both the initial request and every repair request
  of that submission. `parseTelemetry` accepts and validates the new fields; malformed telemetry
  falls back to the existing safe failure path without dropping the picture.
- In `PromptBar`, add a native `<select id="generation-profile">` with a visible/programmatically
  associated label **Profile** in `.prompt-bar-main` next to the mode selector and Generate button.
  Options (keys as values):
  - `luna-medium` → `Luna · medium` (default)
  - `luna-low` → `Luna · low`
  - `mini-low` → `Mini · low` Use those exact labels. Values and request payloads are only the keys.
    Disabled while `isGenerating` like the textarea/button; changing selection cannot affect an
    in-flight request. The selected key is captured at submit and reused for its repair round.
- Telemetry badge appends the resolved profile and effort after the existing model, latency and
  tokens/s text, in this exact order: `· {telemetry.profile} · effort {telemetry.effort}` (for
  example `gpt-6-luna · 1200 ms · 42 tokens/s · luna-low · effort low`). It must remain
  readable/wrapping under mobile responsive CSS. Keep `data-testid="generation-telemetry"`.
- On a 400/502/etc. response or failed repair, keep the existing behavior: previous picture and
  badge unchanged and a visible `role="alert"` generation error.
- Update `specs/0006-generate-from-a-prompt.md`: explicitly remove the no-model-choice-in-UI
  sentences, revise the request/response/telemetry shape, A3 (bindings: `AI_API_KEY`,
  `AI_DEFAULT_PROFILE`, `AI_BASE_URL`; profile key from request) and A6 (badge shows profile and
  effort), and remove the old out-of-scope bullet forbidding UI model choice; keep A1–A11 citations
  valid in rewritten tests and link this spec as the amendment.
- CSS in `src/styles/prompt.css`: add `.prompt-profile` wrapper in `.prompt-bar-main` directly after
  `.prompt-modes` and before `.prompt-submit`
  (`display:inline-flex; align-items:center; gap:0.3rem; flex-shrink:0; padding-top:0.38rem;`) with
  label `.prompt-profile-label`
  (`font-size:0.68rem; color:var(--text-muted); font-weight:600; white-space:nowrap;`) and
  `.prompt-profile-select` matching `.prompt-input` surface/border/radius
  (`min-width:0; padding:0.26rem 0.35rem; border:1px solid var(--border-strong); border-radius:0.4rem; background:var(--bg-surface); color:var(--text-primary); font:inherit; font-size:0.72rem;`),
  sky focus-visible outline (`2px solid rgba(56, 189, 248, 0.55); outline-offset: 1px;`), disabled
  opacity `0.5` and `cursor:not-allowed`. In `responsive.css` under `max-width: 767px`, add
  `.prompt-profile { order: 4; flex-basis: 100%; padding-top: 0; }` so it takes its own row below
  modes without squeezing the textarea, keeping label and select on one line.

## Acceptance criteria

- A1: The prompt bar shows a native, labelled **Profile** select with exactly `luna-medium`
  (`Luna · medium`, default), `luna-low` (`Luna · low`) and `mini-low` (`Mini · low`), disabled
  while generating. A selected profile is sent as the opaque key on the initial request and on every
  repair request of that generation; a fresh load selects `luna-medium`, and no model id or effort
  is sent from the client.
- A2: The Worker's server-side profile table resolves each key to its model and effort
  (`luna-medium` → `gpt-6-luna`/`medium`, `luna-low` → `gpt-6-luna`/`low`, `mini-low` →
  `gpt-5.4-mini`/`low`), sending the table's effort as `reasoning_effort` for the OpenAI host and
  omitting it for non-OpenAI hosts. An absent key uses `AI_DEFAULT_PROFILE` (default `luna-medium`);
  an unknown or non-string key returns HTTP 400 `Unknown generation profile` without calling the
  upstream; an invalid configured default fails with 502 before upstream.
- A3: `AI_MODEL_ID` is retired from Worker config, `.env.example`, `wrangler.jsonc` `vars` and
  `previews.vars`; `AI_DEFAULT_PROFILE` is mirrored in both `wrangler.jsonc` locations and pinned by
  tests. The model/effort name-regex logic is gone.
- A4: Success telemetry contains the upstream model, latency, tokens/s, resolved `profile` and
  `effort`; the UI badge displays profile and effort alongside the existing fields, and existing
  failure behavior (picture/badge preserved, visible alert) still applies for malformed/error
  responses.
- A5: Spec 0006 is amended for the profile contract and reversed UI decision, all its criteria
  remain cited by tests, and verification includes one real `mini-low` generation returning HTTP 200
  with strict-schema output and `profile: "mini-low"`, `effort: "low"` (no production deploy).

## Out of scope

- Arbitrary model ids/efforts from the client, provider selection, `xhigh`/`max` efforts, or
  streaming.
- `GET /api/profiles` discovery; the menu is fixed in the deployed client.
- Persisting profile choice in localStorage, accounts, per-user budgets, or profile-specific rate
  limits.
- Latency measurement work (#21) beyond carrying the profile/effort telemetry fields.
- Changing the default from `luna-medium` or replacing the IP rate limit.
