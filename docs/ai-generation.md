# AI generation and the Worker

**Status:** Living specification. When implementation and documentation disagree, determine which
behavior is intended. Fix the implementation or amend this document in the same change, and explain
why.

The browser requests a diagram description from a same-origin Cloudflare Worker. The Worker owns
provider access and the profile table. The browser checks the result in an isolated session before
applying it to the drawing. See [Architecture](architecture.md#runtime-composition) for the
component boundaries and session ownership.

## Prompt

Both [workspace entry points](workspace-and-io.md#ai-entry-points) open one `AiPromptModal`. Expose
a labeled modal dialog, with mode radios at the top, a **Describe a diagram** textarea, contextual
examples, a Profile selector, and **Generate diagram**.

- Focus the textarea on open. Wrap Tab and Shift+Tab among enabled controls. If none are enabled,
  keep focus on the dialog. Suppress global editing shortcuts while it is open.
- Enter in the textarea inserts a newline. Ctrl/Cmd+Enter requests form submission. Ignore that
  shortcut with Alt, during composition, or after another handler consumed the event.
- Limit textarea input to 1,000 characters. Reject a blank or whitespace-only prompt before starting
  a request. Keep the prompt text when closing or after a failure.
- Close via the close control, a press on the backdrop itself, or
  [Escape](canvas-and-editing.md#keyboard-routing) when idle. During generation disable close, mode,
  prompt, examples, profile, and submit. Mark the form busy, focus the dialog, and show a loading
  status with a spinner that respects reduced motion. Ignore attempts to dismiss it.
- On success close the dialog and show the [result notification](#telemetry). After closing, wait
  until writes are unlocked. For toolbar entry return focus to the previously focused element if
  still connected; otherwise focus the newly mounted Ask AI button. The pill and keyboard entry
  paths use that same button.

## Modes

File → New from AI opens **Create / Replace**, even with a drawing. Ask AI and Ctrl/Cmd+J open
**Modify** when there are shapes. Without shapes, force **Create / Replace** and disable the other
choices. Recompute this on entry, including after a successful generation.

Selecting an example fills the textarea, focuses it, and leaves the chosen mode intact. It never
submits. Create / Replace and Add below offer four creation examples; Modify offers four editing
examples. A previous example has no special effect on the next opening.

Capture the effective mode, profile, and relevant document context at submission. Send the same
context on the initial request and any repair. The mode determines the optional fields in
`GenerateRequestBody`; the client keeps the mode itself for [application](#application).

| Choice           | Mode      | Additional request data                              | Expected result                                                          |
| ---------------- | --------- | ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Create / Replace | `replace` | Neither context field                                | A complete new diagram                                                   |
| Modify           | `modify`  | `currentDiagram` from `session.serialize()`          | The complete updated diagram, including untouched shapes and connections |
| Add below        | `add`     | `occupied` from the current footprint when available | Only the new fragment                                                    |

### Modify

Modify sends the full serialized drawing, including labels. Treat it as data inside the
`current_diagram` block. Ask for a complete description preserving everything the prompt leaves
alone. The result replaces the drawing in one step; the client never applies a model-authored patch
or merges missing shapes back in.

On serialization failure, surface a session error and stop before the request. Check the
20,000-character limit locally as well as on the Worker. A large drawing cannot silently fall back
to a context-free request.

### Add below

Send only the inclusive rectangle as layout context. Omit the field if the footprint is absent or
cannot be read. With a hint, ask for a layout outside the occupied area unless the prompt directs
otherwise. Prefer starting near `(min.x, max.y + 2)`. If that exceeds the upper coordinate limit,
suggest `(max.x + 2, min.y)` instead. If neither fits, request nearby free space within the
permitted range.

This is placement guidance. Studio imports the returned geometry as supplied. Neither overlap
detection nor automatic relocation is part of acceptance. Without a hint the client still applies
the captured Add mode.

## Mutation lock

`useGeneration` guards against duplicate submission synchronously. A valid submission starts a
single operation covering the first request, validation, any repair, and application.
`useGenerationBridge` mirrors the lock into a ref for immediate checks and React state for disabled
controls. Cancel pending pointer interaction on submit and when the lock engages.

Every user edit checks `runUserMutation`, including toolbar actions, keyboard shortcuts, pointer
commits, text and connector changes, history, New, and Open. Recheck asynchronous
[file reads](workspace-and-io.md#new-and-open) before replacing a session. Drop blocked work; there
is no queue to replay after generation. The accepted candidate has its own internal application path
through the lock.

The lock alone leaves selection, pan, zoom, centering, Grid & Rulers, Save, Export, Copy, and Share
handlers enabled subject to normal document prerequisites. The open modal separately traps focus,
covers the workspace, and suppresses canvas shortcuts. Handler availability does not imply that a
user can reach a control through the backdrop.

Unlock in `finally` on success, rejection, or exception. Clean up the flight on unmount. If an
accepted candidate arrives after unmount, free it once without publishing state or touching the
active drawing.

## HTTP contract

`shared/generate-contract.ts` defines the profile keys and predicate, effort and mode types, request
shape, rectangle, prompt and diagram limits, and telemetry. Treat incoming JSON as untrusted at both
ends. All API responses below are JSON with UTF-8 encoding.

| Route                          | Result                                                        |
| ------------------------------ | ------------------------------------------------------------- |
| `GET /api/health`              | 200 with `{"ok":true}`; independent of provider configuration |
| `POST /api/generate`           | 200 with a candidate string and telemetry on success          |
| Wrong method on either route   | 405 with `Allow: GET` or `Allow: POST` as appropriate         |
| Other `/api` or `/api/*` paths | 404 with a JSON error                                         |
| Outside the API                | Serve the built client through `ASSETS`                       |

### Request validation

Send `Content-Type: application/json`. Parse an object and check the following fields in order.
Reject the first failure with HTTP 400 and `{error: string}` before rate limiting or contacting the
provider. Length checks use JavaScript string lengths.

1. `prompt` is a string with non-whitespace content and at most 1,000 characters before trimming.
   Trim it when building the provider's user message.
2. Optional `repair` is an object with strings `candidate` (at most 20,000 characters) and `error`
   (at most 2,000). Both are required when the object is present.
3. Optional `occupied` has `min` and `max` corners with integer `x` and `y` in `[-32768, 32767]`.
   Require `min <= max` on each axis.
4. Optional `currentDiagram` excludes `occupied`. Require a string of 1–20,000 characters that
   parses as a JSON object with a `shapes` array. This is a structural check; session validation
   belongs to the client.
5. Optional `profile` must be a [known key](#profiles). Reject unknown values, including explicit
   `null`, with `Unknown generation profile`.

For example, the first request for Add below might be:

```json
{
  "prompt": "Add a cache box",
  "profile": "luna-medium",
  "occupied": { "min": { "x": 2, "y": 1 }, "max": { "x": 12, "y": 3 } }
}
```

### Limits and errors

After validation, when `AI_RATE_LIMIT` is bound, key it by trimmed `CF-Connecting-IP`, using
`unknown` for an absent or blank header. The configured limit is ten requests per 60 seconds. Each
repair is a separate request. Return 429 on denial without contacting the provider.

Resolve the server configuration next. A missing or blank key or invalid configured default returns
502, even when the request includes a valid explicit profile. Each accepted POST makes one upstream
call. Abort the fetch after 30 seconds and map an abort to 504. The timer ends when fetch settles,
before reading the response body.

Map provider network failures, unsuccessful HTTP responses, invalid JSON, a `length` finish reason,
and missing or empty candidate content to 502. Return a short error message without provider
credentials or raw upstream error bodies.

The browser surfaces a nonempty service error when available and otherwise reports the HTTP status.
Network failures and malformed success responses get a generation error. These failures leave the
drawing and previous telemetry intact and keep the prompt open with an inline alert. They do not
trigger candidate repair.

## Profiles

The server table is `GENERATION_PROFILE_TABLE` in `worker/config.ts`. The UI sends a key; the Worker
alone chooses model and effort. Neither a model ID nor a client-supplied effort overrides this
mapping. The Worker does not read the old `AI_MODEL_ID` variable.

| Key           | Profile label | Model          | Effort   |
| ------------- | ------------- | -------------- | -------- |
| `luna-medium` | Luna · medium | `gpt-6-luna`   | `medium` |
| `luna-low`    | Luna · low    | `gpt-6-luna`   | `low`    |
| `mini-low`    | Mini · low    | `gpt-5.4-mini` | `low`    |

Each page load starts with `luna-medium`. The selection lives in memory and applies to both
attempts. The browser sends an explicit key. For callers omitting the key, the Worker uses
`AI_DEFAULT_PROFILE`, trimming whitespace and defaulting to `luna-medium` if missing or blank. See
[deployment and rollback](#deployment-and-rollback) for the scope of a default change.

## Provider request

Send a bearer-authenticated JSON POST to `/chat/completions` under the configured base URL. Use the
resolved model and `max_completion_tokens: 4096`. Include `reasoning_effort` from the table only for
the exact hostname `api.openai.com`. Other compatible hosts still receive the selected model. Keep
the key on the Worker.

`worker/prompt.ts` supplies the description instructions, layout guidance, and examples. Append the
applicable mode context to the system message, then send the user's prompt. For a repair, append the
rejected candidate as an assistant message and a user message containing the reason and asking for
corrected description JSON only.

Request strict structured output named `description` using `worker/description-schema.ts`. Require
all declared properties and close objects to extra properties. Represent optional values with
nullable alternatives. Use separate alternatives for point endpoints with a leaving direction and
references without one. Limit IDs to `1..65535`, box dimensions to `2..65535`, and line lengths to
`1..65535`. Use the supported stroke and terminal choices.

Generation constrains box, line, and free endpoint positions to `0..32767`. Signed offsets and
signed occupied bounds are separate. A diagram opened from a file or edited on the
[free camera](canvas-and-editing.md#camera-and-window) can contain negative positions. Modify cannot
guarantee preservation of such positions under the generation constraints.

Read the first choice's message content. Trim whitespace and strip one enclosing plain or `json`
Markdown code fence. Return the resulting string as `candidate`. JSON parsing and diagram acceptance
happen in the browser.

## Validation and repair

Only a successful response with a string candidate and valid [telemetry](#telemetry) enters
validation. Run the same checks on both attempts, independent of the visible window.

1. Parse JSON. On a parse error keep the raw candidate for repair.
2. Recursively drop null object fields from strict output. For a description with a shapes array,
   set `next_id` to one more than the largest positive integer ID, or one if none. Leave an
   exhausted ID range for validation to reject. When cleanup or normalization applies, use the
   serialized result for any repair.
3. Collect deterministic diagnostics before opening a session. Separate reasons with a semicolon and
   a space. Check for duplicate IDs, references to missing shapes or to connectors, negative
   positions, undersized boxes, unsupported standalone strokes, and unknown terminal symbol styles.
   Reject a fill containing a letter or number. Compare label lines and grapheme counts with the box
   interior, excluding both borders. Fall back to counting code points when necessary.
4. Open a trial session through the [session port](architecture.md#session-contract). Render a proof
   over its footprint. An empty candidate uses a 1×1 window at the origin. Refuse a span above
   65,535 cells on either axis. For a larger area than 4,096 cells, take a rectangle at the
   footprint minimum, cap width at 4,096, and fit as many whole rows as the budget permits. A valid
   large diagram can pass with a partial proof.
5. Free the trial session on refusal or exception. On acceptance transfer ownership to the
   application path. The proof picture never substitutes for a viewport render.

After a first refusal, send at most one more POST. Preserve prompt, profile, and context and add
`repair: { candidate, error }` using the refused text and reason above. If the second candidate also
fails, report the error in the open modal and preserve the prior drawing and telemetry. There is no
additional critique request or automatic retry loop.

## Application

With a live session, apply a validated result through `src/generation/apply.ts`:

- Create / Replace and Modify perform an atomic `batch` of `clear` then `import`. One Undo restores
  the previous drawing; one Redo restores the accepted result.
- Add below performs one `import` into the existing drawing. Preserve the previous shapes. A no-op
  such as an empty import adds no history step.
- Free the candidate session once in `finally`, including on an exception or an invalid command. On
  command failure repaint the prior session and report the reason through the session alert. The
  atomic command preserves history without a compensating Undo.

For an applied or unchanged result, render using the
[mode-specific camera policy](canvas-and-editing.md#position-after-changes). A failed repaint uses
the session error channel and suppresses generation success. Rendering is separate from the already
completed session command.

Without an active session, try to adopt the candidate directly with fresh history. Transfer
ownership on successful replacement. A refused replacement releases the candidate.

After success, clear selection, text editing, and pointer state. Follow
[autosave](workspace-and-io.md#autosave) and clear the shared fragment. Publish the accepted
telemetry only then. Application errors keep the previous telemetry and do not initiate repair.

## Telemetry

Use the response that produced the accepted candidate, including when that is the repair. Return
`telemetry` alongside `candidate` with these fields:

- `model`: upstream model string, falling back to the configured model ID.
- `latencyMs`: rounded elapsed milliseconds for the upstream fetch.
- `tokensPerSec`: positive completion token count divided by positive elapsed seconds, rounded to
  two decimal places. Use `null` when unavailable.
- `profile` and `effort`: resolved table key and effort. Effort describes the profile even for hosts
  that omit the provider parameter.

Require a string model, finite latency, known profile, and `low` or `medium` effort. Accept finite
throughput or treat missing or null throughput as unavailable.

The visible result is a [toast](workspace-and-io.md#notifications) such as
`Generated with Luna · medium (1.2s)`, using the resolved display label and seconds to one decimal
place. This toast replaces the old badge and its `· {profile} · effort {effort}` suffix. The full
fields stay in generation state. Recorded edits and history traversal clear stored telemetry state
(they do not dismiss an active toast). A successful Clear or file replacement also clears generation
errors.

## Deployment and rollback

`wrangler.jsonc` configures Cloudflare Workers with `worker/index.ts` as the entry point and
`./dist` as `ASSETS`. Run the Worker first for `/api` and `/api/*`. Keep preview and production
variables and rate limit bindings aligned, including `AI_RATE_LIMIT` in namespace `1001`. Serve the
[built page](workspace-and-io.md#search-and-sharing-metadata) and API on one origin.

For local development, build once with `npm run build`. Run `npm run dev:worker` on port 8787 and
`npm run dev` for the client. Vite proxies `/api` to `http://127.0.0.1:8787`. Copy `.env.example` to
ignored `.dev.vars` for local generation. Supply `AI_API_KEY` privately; configure it as a Worker
secret for hosted environments. Keep credentials out of client assets and version control.
`AI_BASE_URL` defaults to `https://api.openai.com/v1`; trim surrounding whitespace and trailing
slashes.

To roll back the **server default**, set `AI_DEFAULT_PROFILE=mini-low` in the intended environment.
This selects `gpt-5.4-mini` with low effort for requests omitting `profile`. An explicit browser
choice still wins. Select Mini · low in the browser to exercise that path. Do not substitute a model
silently on provider failure. When verifying a default change, check an omitted-key request and an
explicit-key request separately and inspect the returned telemetry. Health alone cannot validate
provider access or strict schema support.
