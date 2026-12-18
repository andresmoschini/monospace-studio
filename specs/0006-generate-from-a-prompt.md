---
id: 0006
title: Generate a drawing from a prompt
status: implemented
---

# 0006 — Generate a drawing from a prompt

## Scope

Building on the Cloudflare Workers setup from spec 0005, the page gains an English-language prompt
form: a visitor describes a diagram in words, submits, and the resulting drawing replaces the
current picture. The browser never calls the model provider directly and never holds provider
credentials.

The client posts JSON to the same-origin Worker endpoint `POST /api/generate`:

- **Initial request**: `{ "prompt": string, "profile"?: "luna-medium" | "luna-low" | "mini-low" }`.
- **Repair request**:
  `{ "prompt": string, "profile"?: "luna-medium" | "luna-low" | "mini-low", "repair": { "candidate": string, "error": string } }`.
- **Success response (HTTP 200)**:
  `{ "candidate": string, "telemetry": { "model": string, "latencyMs": number, "tokensPerSec": number | null, "profile": "luna-medium" | "luna-low" | "mini-low", "effort": "low" | "medium" } }`.
- **Error response (HTTP 400, 429, 502, 504)**: `{ "error": string }`.

Amended by spec 0032: the client sends an opaque profile key, never a model id, effort, base URL or
provider choice; the profile labels are display text only. The Worker owns the fixed profile table
(`luna-medium` → `gpt-6-luna`/`medium`, `luna-low` → `gpt-6-luna`/`low`, `mini-low` →
`gpt-5.4-mini`/`low`) and validates the key before rate limiting or any upstream call; an absent key
resolves the server-side default, while an unknown or non-string key returns HTTP 400
`Unknown generation profile`.

The Worker reads `AI_API_KEY` and optional `AI_DEFAULT_PROFILE` from server-side bindings (locally
in `.dev.vars`, in production as Worker secrets; default `luna-medium` when unset or blank), and
reads an optional `AI_BASE_URL` binding that defaults to `https://api.openai.com/v1` when unset. The
provider is an OpenAI-compatible chat completions upstream chosen by those bindings alone; today it
is OpenAI. The UI offers only the fixed profile keys of spec 0032, reversing this spec's original
no-model-choice decision. The Worker resolves the profile to its model and effort and makes a single
upstream `POST {AI_BASE_URL}/chat/completions` request with
`response_format: { "type": "json_schema", "json_schema": { "name": "description", "strict": true, "schema": … } }`,
a bounded `max_completion_tokens` of 4096 (and, for the OpenAI host only, the profile table's effort
as `reasoning_effort`; non-OpenAI-compatible hosts get the profile's model id with no
`reasoning_effort`), instructing the model to emit one monospace `Description` JSON object and
nothing else; on repair requests it forwards the original prompt, refused candidate and error as a
multi-turn exchange, and rejects `finish_reason: "length"` completions with HTTP 502 so truncated
output never burns the repair round. The system prompt carries structured sections covering the
description format from the monospace repository (envelope, box, line and connector shapes, the five
standalone strokes while forbidding mixing-only tables as standalone shape strokes, all seven symbol
styles, endpoint and terminal forms including `effective_out` standoff), layout rules to compose one
compact diagram starting with positive margin near `(2, 1)` (non-overlapping sibling spacing, direct
offset-free `"reference"` connections for hierarchies/trees so branches merge cleanly rather than
using manual bus lines, odd widths and line-midpoint `"reference"` offsets on sequence lifelines
rather than `"point"` endpoints, connector clearance, no obstacle avoidance, and transparent-frame
container composition without centered frame text), scope discipline, a canonical multi-shape JSON
example, and the common mistakes a spike measured: `next_id` strictly greater than every id,
labelled boxes at least four cells wider than their longest label line and tall enough for all
lines, fill omitted or a decorative non-alphanumeric glyph, exactly the connectors the diagram
implies, and `arm` at the `from` end with a `solid` symbol at the `to` end for an arrow. There is no
fixed generation window: a description has no canvas, shapes outside the page's current render
window are still a successful candidate, and the page's render window — sized to the available
canvas space, not a fixed cell count — and its rulers are unchanged by this spec. The handler stays
thin for the free Worker CPU budget: a plain `fetch`, no provider SDK. `latencyMs` is measured
around the upstream call, and `tokensPerSec` is derived from reported completion usage and
`latencyMs` (or `null` when usage is absent or zero). The Worker trims the model's content and
strips one surrounding Markdown code fence, when present, so `candidate` is always raw JSON text and
a merely fenced answer never consumes the repair round. An invalid configured default profile is a
server configuration error: HTTP 502 `AI provider is not configured` before any upstream call.
Rollback to the previous model/effort is a pure deployment configuration change: set
`AI_DEFAULT_PROFILE=mini-low`; no code change or client release is needed.

Because the endpoint is public and backed by an API key, the Worker enforces basic protections: it
rejects empty or over-length prompts (over 1,000 characters), malformed JSON bodies and malformed
repair objects with HTTP 400, applies a 30-second upstream timeout returning HTTP 504, and enforces
an IP-keyed Cloudflare rate limit binding (`AI_RATE_LIMIT`, 10 requests per 60 seconds, keyed by
`CF-Connecting-IP`) returning HTTP 429 when exceeded. While a request (including any repair round)
is in flight, the client shows a loading state and disables resubmission.

The schema is derived from the Rust description source of truth rather than from the system prompt,
and it stays inside the subset that strict structured outputs supports: every object forbids extra
properties and requires every one of its properties, so an absent optional field arrives as `null`
rather than as a missing key, repeated shapes live under `$defs`, and there is no `allOf`, `not` or
`if`/`then`. Two kinds of bound are encoded, and they are different things: the format's own bounds
(u16 identities are 1 to 65535, signed offsets are i16) and the studio's generation policy, which is
stricter than the format (coordinates at least 0, a box at least 2 by 2, a line at least 1 long, and
the five standalone strokes and seven symbol styles as enums); a description file may legally hold
what the policy refuses, but the model is not offered it.

Validation was transitional and deliberately not coupled to spec 0003: the client parses `candidate`
as JSON, strips the `null` placeholders the strict schema requires for absent optional fields
(`text`, `fill`, `offset`, `out`), so the format's absence is restored, normalizes its `next_id`
deterministically (A11), and renders a bounded proof window — the footprint's tight bounding box
when small, a capped sub-rectangle of it when large, refusing spans beyond what `WindowRect` accepts
on an axis — only to prove that it renders; adopting the session renders it into the page's current
render window. If parsing or rendering throws, or deterministic diagnostics on the parsed
description report problems, the client sends at most one repair request carrying the original
`prompt`, the same profile key selected for that submission, the refused `candidate` (the serialized
cleaned and normalized description, when either cleaning or normalization applied) and an `error`
string joining the thrown message or the diagnostic messages, and validates the repaired candidate
the same way. Diagnostics are checks the renderer cannot make: duplicate shape ids, a connector
reference to a missing shape or to a connector, a box or line at negative coordinates, a point
endpoint at negative coordinates, a box smaller than 2 by 2, a label line longer than the box
interior or with more lines than fit inside the box, an alphanumeric `fill` glyph, a non-standalone
or unknown `stroke`, and an unknown connector `symbol` terminal `style`. `next_id` is not among
them, because A11 overwrites it instead of asking the model to fix it. A second refusal shows a
visible alert (`role="alert"`) carrying the error message and leaves the previous picture and
telemetry badge untouched. A successful validation replaces the picture and displays a telemetry
badge populated from the response that produced the accepted picture (`model`, `latencyMs`,
`tokensPerSec` or `n/a` when `null`, and then `· {profile} · effort {effort}`) — never hard-coded
literals. Spec 0003 swapped this flow's validation and replacement internals to `MonospaceSession`
behind the session-replacement contracts of that spec — opening the parsed candidate as a session,
rendering it, and adopting it as the active session, freeing the previous one — while the fetch,
repair and badge flow defined here did not change.

## Acceptance criteria

- A1: Submitting a prompt sends `POST /api/generate` with `{ prompt, profile }` (the selected
  profile key; see spec 0032), validates the returned `candidate` by parsing it as JSON, normalizing
  `next_id` (A11), and opening and rendering it with `MonospaceSession` into the current window,
  replaces the displayed picture with the rendered text, and a candidate whose shapes fall outside
  the current window still counts as success.
- A2: While generation (including any repair round) is in flight, the page shows a loading state and
  disables prompt resubmission.
- A3: The Worker reads `AI_API_KEY`, optional `AI_DEFAULT_PROFILE` (defaulting to `luna-medium`) and
  optional `AI_BASE_URL` (defaulting to `https://api.openai.com/v1`) from server-side bindings only,
  and resolves the request profile key through its own profile table; no key or provider credentials
  appear in client source, built client assets, or any Worker response body.
- A4: The Worker rejects empty prompts, prompts over 1,000 characters, malformed JSON bodies and
  malformed repair objects with HTTP 400, without calling the upstream provider.
- A5: The Worker enforces a 30-second upstream timeout returning HTTP 504 and an IP-keyed Cloudflare
  rate limit of 10 requests per 60 seconds returning HTTP 429 when exceeded, without calling the
  upstream provider for a rate-limited request.
- A6: After a successful generation, the page shows a telemetry badge displaying the `model`,
  `latencyMs`, `tokensPerSec` (or a fallback when `null`), and the resolved `profile` and `effort`
  (`· {profile} · effort {effort}` after the existing fields) from the response that produced the
  accepted picture.
- A7: When JSON parsing or opening/rendering a `MonospaceSession` throws on the candidate, or
  deterministic diagnostics report problems, the client sends at most one repair request carrying
  `prompt`, `candidate` and `error`; if the repaired candidate also fails, a visible alert shows the
  error and the previous picture and badge remain unchanged.
- A8: On a network, rate-limit (429), timeout (504) or provider error, the page shows a visible
  alert in English and leaves the previous picture unchanged.
- A9: The Worker strips one surrounding Markdown code fence and surrounding whitespace from the
  model content, so a fenced candidate is returned as raw JSON text and reaches validation without
  consuming the repair round.
- A10: Deterministic diagnostics run on the parsed candidate before acceptance and report duplicate
  ids, connector references to a missing shape or a connector, negative box, line or point-endpoint
  coordinates, a box smaller than 2 by 2, a label line longer than the box interior or more lines
  than fit inside the box, an alphanumeric `fill` glyph, a non-standalone or unknown `stroke`, and
  an unknown `symbol` terminal `style`; any diagnostic joins the repair `error` of A7.
- A11: Before diagnostics and rendering, when the parsed candidate is an object whose `shapes` is an
  array, the client overwrites `next_id` with one greater than the largest positive integer shape
  id, or with 1 when `shapes` is empty or carries no positive integer id, so a stale or undersized
  `next_id` from the model never consumes the repair round and the accepted description resumes
  numbering canonically for later editing specs; a largest id of 65535 cannot be normalized within
  the format's u16 ids and is left for validation to refuse.

## Out of scope

- Streaming the model's output to the page.
- Arbitrary model ids, efforts or provider selection from the UI or from client code; the fixed
  profile keys of spec 0032 are the only choice exposed by the UI, and the upstream and its model
  table remain deployment configuration in server-side bindings only.
- A second model call that critiques the rendered picture; if deterministic diagnostics prove
  insufficient in use, that visual repair round is a later spec.
- Accounts, authentication, or storing prompts or drawings server-side.
- Downloading or opening drawing files (spec 0007) and editing the generated drawing (spec 0008).
- Editing commands on the session (spec 0008), beyond the session-based validation and replacement
  of spec 0003.
- Changing how the render window is sized or re-rendered (spec 0009), including how a generated
  diagram that extends past the visible region is reached.
- Confirmation prompts before replacing the current picture.
- Guaranteeing connector shapes, arrow directions or routing aesthetics in the model's output.
- Rewriting candidate geometry deterministically beyond the `next_id` normalization of A11; label
  sizes, coordinates and routes are fixed by the model repair round, never moved by client code.
