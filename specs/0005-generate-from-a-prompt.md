---
id: 0005
title: Generate a drawing from a prompt
status: draft
---

# 0005 — Generate a drawing from a prompt

## Scope

The page gains a prompt box: the visitor describes a diagram in words, submits, and the resulting
drawing appears as the current session's picture. The browser never talks to the model provider
directly and never holds its key. The client posts to a same-origin endpoint served beside the page
in the deployment (a Cloudflare Worker under the approved hosting decision), and that endpoint calls
Nebius Token Factory's OpenAI-compatible API at `https://api.tokenfactory.nebius.com/v1` with the
model chosen by server-side environment: `NEBIUS_API_KEY`, `NEBIUS_BASE_URL` and `NEBIUS_MODEL_ID`,
all read by the server code only. The endpoint handler stays thin — one upstream completion and a
small JSON transformation — because the free Worker CPU budget is what it runs on.

The endpoint answers a candidate `Description` plus real telemetry from the upstream response: the
model identifier, latency in milliseconds measured around the call, and tokens per second derived
from the reported usage. The client opens the candidate as a session with `MonospaceSession.open`,
which is the validation: a malformed candidate throws naming the field. On that refusal the client
makes exactly one repair request — prompt, candidate and error — and opens whatever returns; a
second refusal shows the error and leaves the previous session and picture untouched. A successful
generation replaces the session (freeing the previous one) and the page shows a badge reading the
telemetry values from the response, never literals. The generation prompt asks first for boxes,
lines and text; connectors are accepted when produced and valid, never promised.

The current session can be taken away from the page: downloading the JSON writes
`session.serialize()`, and downloading the plain text writes the current window's rendered text.

## Acceptance criteria

- A1: Submitting a prompt replaces the picture with the render of the candidate description the
  endpoint returned, opened as a session.
- A2: The endpoint reads its base URL and model identifier from `NEBIUS_BASE_URL` and
  `NEBIUS_MODEL_ID` and its key from `NEBIUS_API_KEY`, all in server-side code; no key or provider
  internals appear in the client source or the built client assets.
- A3: The page shows the model identifier, latency in milliseconds and tokens per second from the
  endpoint's telemetry fields for the generation that produced the picture.
- A4: A candidate that fails to open triggers exactly one repair request carrying the refusal
  message; if the repaired candidate also fails, a visible alert shows the error and the previous
  picture is unchanged.
- A5: A network or provider failure shows a visible alert and leaves the previous picture unchanged.
- A6: Downloading the JSON produces the current session's serialized description text, and
  downloading the text produces the current picture's rendered text.

## Out of scope

- Streaming the model's output to the page.
- Choosing the model, language or provider from the UI.
- Accounts, saving prompts or drawings server-side, and rate limiting beyond the platform's.
- Editing the generated drawing; that belongs to spec 0007.
- Guaranteeing connector shapes in the model's output.
