---
id: 0006
title: Generate a drawing from a prompt
status: draft
---

# 0006 — Generate a drawing from a prompt

## Scope

Building on the Cloudflare Workers setup from spec 0005 and the session and alert contracts from
spec 0003, the page gains an English-language prompt form: a visitor describes a diagram in words,
submits, and the resulting drawing replaces the current session's picture. The browser never calls
the model provider directly and never holds provider credentials.

The client posts JSON to the same-origin Worker endpoint `POST /api/generate`:

- **Initial request**: `{ "prompt": string }`.
- **Repair request**: `{ "prompt": string, "repair": { "candidate": string, "error": string } }`.
- **Success response (HTTP 200)**:
  `{ "candidate": string, "telemetry": { "model": string, "latencyMs": number, "tokensPerSec": number | null } }`.
- **Error response (HTTP 400, 429, 502, 504)**: `{ "error": string }`.

The Worker reads `NEBIUS_API_KEY` and `NEBIUS_MODEL_ID` from server-side bindings, and reads an
optional `NEBIUS_BASE_URL` binding that defaults to `https://api.tokenfactory.nebius.com/v1` when
unset. It makes a single upstream OpenAI-compatible completion request instructing the model to emit
a monospace `Description` JSON fitting within the studio's 98 by 29 window — asking first for boxes,
lines and text (connectors are accepted when valid, never promised) — and keeps the handler thin for
the free Worker CPU budget. `latencyMs` is measured around the upstream call, and `tokensPerSec` is
derived from reported completion usage and `latencyMs` (or `null` when usage is absent or zero).

Because the endpoint is public and backed by an API key, the Worker enforces basic protections: it
rejects empty or over-length prompts (over 1,000 characters) with HTTP 400, applies an upstream
request timeout returning HTTP 504, and enforces an IP-keyed Cloudflare rate limit returning HTTP
429 when exceeded. While a request (including any repair round) is in flight, the client shows a
loading state and disables resubmission.

The client validates `candidate` by passing it to `MonospaceSession.open(candidate)`. If that throws
— whether the candidate is not valid JSON or is a description the session refuses — the client sends
at most one repair request carrying the original `prompt`, the refused `candidate` and the thrown
`error` message, and attempts `MonospaceSession.open` on the repaired candidate. A second refusal
shows a visible alert (`role="alert"`) carrying the error message and leaves the previous session,
picture and telemetry badge untouched. A successful open replaces the session through spec 0003's
session-replacement path and displays a telemetry badge populated from the response that produced
the accepted picture (`model`, `latencyMs`, and `tokensPerSec` or `n/a` when `null`) — never
hard-coded literals. The badge clears whenever the session is later replaced (per spec 0003) or
mutated (per spec 0008).

## Acceptance criteria

- A1: Submitting a prompt sends `POST /api/generate` with `{ prompt }`, opens the returned
  `candidate` with `MonospaceSession.open`, replaces the active session via spec 0003's replacement
  path, and renders the new picture.
- A2: While generation (including any repair round) is in flight, the page shows a loading state and
  disables prompt resubmission.
- A3: The Worker reads `NEBIUS_API_KEY`, `NEBIUS_MODEL_ID` and optional `NEBIUS_BASE_URL`
  (defaulting to `https://api.tokenfactory.nebius.com/v1`) from server-side bindings only; no key or
  provider credentials appear in client source or built client assets.
- A4: The Worker rejects empty prompts and prompts over 1,000 characters with HTTP 400.
- A5: The Worker enforces an upstream timeout returning HTTP 504 and an IP-keyed Cloudflare rate
  limit returning HTTP 429 when exceeded.
- A6: After a successful generation, the page shows a telemetry badge displaying the `model`,
  `latencyMs` and `tokensPerSec` (or a fallback when `null`) from the response that produced the
  accepted picture.
- A7: When `MonospaceSession.open(candidate)` throws (invalid JSON or refused description), the
  client sends at most one repair request carrying `prompt`, `candidate` and `error`; if the
  repaired candidate also fails, a visible alert shows the error and the previous session and
  picture remain unchanged.
- A8: On a network, rate-limit (429), timeout (504) or provider error, the page shows a visible
  alert in English and leaves the previous session and picture unchanged.

## Out of scope

- Streaming the model's output to the page.
- Choosing the model or provider from the UI.
- Accounts, authentication, or storing prompts or drawings server-side.
- Downloading or opening drawing files (spec 0007) and editing the generated drawing (spec 0008).
- Confirmation prompts before replacing an edited session.
- Guaranteeing connector shapes in the model's output.
