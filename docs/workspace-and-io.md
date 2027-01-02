# Workspace and I/O

**Status:** Living specification. When implementation and documentation disagree, determine which
behavior is intended. Fix the implementation or amend this document in the same change, and explain
why.

Studio opens directly into a full-screen editor. Drawing, opening files, saving, copying, and
sharing work in the browser without an account. A diagram description is the editable document. Its
rendered text is the portable output. AI is optional; see [AI generation](ai-generation.md) for what
leaves the browser when someone submits a prompt.

## Chrome

`WorkspaceShell` puts the toolbar, canvas column, and About panel in the workspace body above the
status bar. There is no separate top bar. A change in selection updates controls and status without
moving file actions or replacing the workspace.

### Toolbar

`Toolbar` is a navigation region labeled **Editor tools**. On desktop, read the sidebar from top to
bottom:

1. **Brand:** the Monospace Studio heading and a **Part of Monospace** link to the parent project
   site (`MONOSPACE_SITE_URL` in `src/config.ts`).
2. **File:** full-width **New from AI**, then three paired rows: **New** and **Open**, **Save** and
   **Share**, **Export .txt** and **Copy MD**. The last two keep the accessible names **Export as
   text** and **Copy as Markdown**.
3. **History:** Undo and Redo. Query availability independently; if there is no session or a query
   fails, disable the corresponding button.
4. **Tools:** Select and Box above Line and Connector. Indicate the active tool with a pressed
   state. [Creation tools](canvas-and-editing.md#creation-tools) defines when it stays active.
5. **Actions:** Duplicate and Delete. Enable for an eligible selection under
   [commands and history](canvas-and-editing.md#commands-and-history).
6. **Order:** four labeled icon buttons for moving one layer forward or backward or going straight
   to the front or back. Require a selected shape.
7. **Properties:** always show Stroke, disabled without selection. For a box add
   [Edit text](canvas-and-editing.md#stroke-and-box-text); for a connector add the
   [endpoint editor](canvas-and-editing.md#connector-editor).

Use the [pointer](canvas-and-editing.md#pointer-edits) and
[keyboard](canvas-and-editing.md#keyboard-routing) for movement and resizing. R rotates a line. Keep
selection details in the status bar. New is the entry point for clearing the canvas.

Use inline 16×16 SVG icons that inherit color. CSS gives the sparkles in both AI triggers and the
modal title a gold accent. The brand mark uses sky blue, while the floating controls, **New from
AI**, and **View on GitHub** use blue-to-indigo accents. Keep icon and text together, aligned left,
and center the icon-only Order buttons. Separate adjacent desktop sections with a subtle top border.

Give enabled buttons distinct hover contrast and a visible keyboard focus indicator. Keep the active
tool recognizable independently of hover. Provide press feedback on tools, AI, zoom, and connector
controls and respect reduced motion.

Below 768 CSS pixels the sidebar becomes a horizontally scrolling bottom rail, including the
connector controls. Remove the desktop section dividers. Keep the canvas above the status bar and
raise the floating prompt trigger and notifications to clear the rail.

### AI entry points

**New from AI** and **Ask AI** open the same [prompt](ai-generation.md#prompt). `AiFloatingPill`
sits inside the canvas column, horizontally centered at the bottom edge. Its bottom offset is
`0.9rem` on desktop and `5.4rem` on mobile. Hide the pill while the modal is open and mount it again
on close. The title reflects whether the diagram contains shapes. Ctrl/Cmd+J uses the pill entry.
See [modes](ai-generation.md#modes) for the initial choice, including the empty canvas case.

### Status bar

`StatusBar` starts with a decorative green dot hidden from assistive technology, the active tool and
key (for example, `Select [V]`), then one summary:

- Without selection, show `Empty canvas`, `1 shape`, or the plural count from the session.
- With selection, show ID, kind, and details: size for a box, length for a line, or endpoint
  references for a connector. Use `free` for an unattached end and a single `free` if both are
  unattached. For example, `#7 · Connector · #2 → free`.

The right side shows rendered rows × columns, followed by zoom out, percentage reset, zoom in,
Center view, and Grid & Rulers. These dimensions describe the window. They do not constrain
[export](#file-actions). Hide dimensions and separators on mobile and allow horizontal overflow.
Leave cursor coordinates, engine metadata, and repository links out of this bar.

Grid & Rulers starts on. Its state belongs to the current workspace. See
[camera and window](canvas-and-editing.md#camera-and-window) for navigation and projection.

### Notifications

`useToast` owns one floating `Toast` that leaves controls usable. A new message replaces the
previous message and starts a fresh three-second timer. Clear the timer on dismissal and unmount.
Keep messages informational, with no action buttons, focus transfer, or changes to the triggering
button label. Announce normal results through `role="status"` and failures through `role="alert"`.

Use toasts for clipboard results, Share failures, a successful clear, and
[generation success](ai-generation.md#telemetry). Keep session and rendering failures, file and link
load errors, and dialog validation errors inline so that the user can act on them.

## About panel

### Content and destinations

`src/about/about-content.ts` supplies the panel and the [static page](#search-and-sharing-metadata).
Keep its text, stage states, and link labels together. Resolve destinations from `src/config.ts`.

- Start with **About**, an accessible × labeled **Close About panel**, and a single prominent **View
  on GitHub** link with the GitHub icon. This goes to the Studio repository.
- Describe deterministic Unicode rendering in the browser, direct manipulation, and optional AI.
- Under **Part of Monospace**, link Monospace to the parent repository. Show the sequence
  `✓ Core · ✓ CLI · ✓ TUI · ✓ WASM · ● Web (WIP)`: four shipped stages and the active web stage.
  Link **Read the roadmap** to [Roadmap](../README.md#roadmap). Keep the planning horizons there.
- Under **How it's built**, explain the AI development workflow, automated harnesses, tests,
  complexity metrics, mutation testing, and the remaining readability challenge in two paragraphs.
  Link **Explore the harness & engineering docs** to [How it's built](../README.md#how-its-built).

### Visibility and focus

On first mount read `monospace-studio.about-roadmap-open.v1` from `localStorage`. Only the strings
`true` and `false` override the default: open on desktop, closed below 768 pixels. Persist explicit
changes independently from the document. Missing, invalid, full, or denied storage must leave the
panel usable without raising an alert.

Keep `AboutDrawer` mounted as `<aside id="about-drawer">`, labeled by its heading. When closed,
apply `inert` and the `.is-closed` clipping rules so it takes no usable space, accepts no pointer
input, and has no reachable controls. Show the **About ◂** reopen tab in the top-right corner only
in this state. It identifies the panel with `aria-controls`.

When open, show the close control and mount the backdrop. Only the open drawer gets the mobile
full-screen treatment. Closing via the control, backdrop, or
[Escape cascade](canvas-and-editing.md#keyboard-routing) moves focus to the reopen tab. Reopening
focuses ×. Never take focus just because the panel started open or closed.

## Startup

Resolve one initial document. A shared diagram takes priority over a saved draft, which takes
priority over an empty diagram. Never merge these sources. Start with no selection or history. Use
the same session factory for all sources and the
[session lifecycle](architecture.md#session-lifecycle) for replacement.

1. Inspect the initial fragment. Ignore unrelated fragments. Without `#d=`, read the saved
   description before opening the initial session so a usable draft appears on the first editor
   paint without flashing a blank diagram.
2. With `#d=`, defer draft recovery. Decode the [shared link](#shared-links) asynchronously. Ignore
   stale decode results after cleanup or a changed fragment. Open the description and render it
   before adoption. On success leave the URL and saved draft alone.
3. If the version, payload, description, or render fails, show an inline error. Try the saved draft
   while preserving the link error. A recovered draft clears the diagram fragment.
4. Discard an unusable draft silently. With no usable source, start empty (`next_id: 1`,
   `shapes: []`). The sample drawing used in tests is never the production fallback.

For an accepted load, use the
[camera positioning rules](canvas-and-editing.md#position-after-changes). Keep startup separate from
later navigation: changing a fragment after mount is not a document open command.

## Autosave

Use one versioned `localStorage` entry, `monospace-studio.diagram.v1`. Its value is exactly
`session.serialize()`. The draft includes an intentionally empty diagram. It contains no history,
selection, camera, panel preferences, AI prompts, or telemetry.

- Persist after a recorded edit renders successfully, including Undo, Redo, and Clear. Also persist
  accepted file opens, creation of a fresh session through New, and successful
  [generation application](ai-generation.md#application).
- Clear a `#d=` fragment when the local document takes over. Use `history.replaceState` and preserve
  the path and query string. Leave unrelated fragments alone.
- Loading a shared diagram alone must never overwrite an existing draft. Loading a saved draft
  requires no write. Selection, camera movement, previews, rejected edits, and read-only file
  actions must leave the saved description alone.
- Treat reads, serialization for autosave, writes, and cleanup as best effort. Quota limits or
  unavailable storage must not interrupt editing. Use Save for a durable copy outside the browser.

## File actions

### New and Open

**New** on a nonempty session runs the [undoable Clear](canvas-and-editing.md#commands-and-history)
without confirmation. Show `Canvas cleared` on success. On an already empty session do nothing to
the diagram or history. If the editor lacks a session, try to create and adopt an empty one.

**Open** uses a single-file `.json` picker. Reset its value after picking so the same file can be
chosen again. Canceling the picker changes nothing. Read the file as text in the browser; pass it
through the session opener without AI cleanup. Recheck the
[mutation lock](ai-generation.md#mutation-lock) after the asynchronous read and before adoption.
Discard a blocked result and release any session opened for it.

Adopt only after rendering succeeds. Start fresh history, clear selection, text editing, generation
state, and any diagram hash, then save the new draft. Undo cannot cross this boundary. On read,
open, or render failure, retain the previous document and picture and show an inline alert.

### Save and Export

Enable Save and Export with a rendered picture. Both actions create a local download using a
temporary anchor and Blob URL. Remove the anchor and revoke the URL after the attempt. Surface
errors inline. Neither action changes the diagram or creates a history step.

| Action      | File           | Content                                                                     |
| ----------- | -------------- | --------------------------------------------------------------------------- |
| Save        | `diagram.json` | `application/json`, the session's serialized description, suitable for Open |
| Export .txt | `diagram.txt`  | `text/plain`, exact rendered text over the complete footprint               |

For complete text, render the tight rectangle from the footprint minimum through its inclusive
maximum. Include shapes outside the visible window and at negative coordinates. With no footprint
return the empty string. Exclude the grid, rulers, selection markup, and overlay.

### Copy as Markdown

Enable Copy MD with a picture and at least one shape. The button and Ctrl/Cmd+Shift+M use the same
complete text as Export. Only the clipboard version gets the following transformation:

1. Normalize CRLF to LF and remove one trailing LF when present. Preserve other whitespace.
2. Choose a fence of at least three backticks and one more than the longest run in the text if
   needed. Append `text` to the opening fence.
3. Join the opening fence, diagram, and closing fence with LF. End at the closing fence.

Write through the Clipboard API. Report `Copied as Markdown` only after a successful write. Treat a
missing API, synchronous throw, or rejected write as an error. There is no second plain-text copy
action.

## Shared links

**Share** requires an active session. Serialize it, encode UTF-8, compress with `deflate-raw`, and
encode as URL-safe Base64 without padding. Copy `origin + pathname + #d=v1.<payload>` without the
current query or fragment. Do not navigate, upload the diagram, or create a server record. Anyone
with the link can recover the encoded description; compression provides no secrecy.

Reject a resulting URL longer than 16,384 characters before copying. Show
`This diagram is too large for a shareable link. Use Save instead.` Report encoding and clipboard
failures as errors. Confirm a successful write with `Share link copied`. Ignore late notifications
after unmount.

On [startup](#startup), require version `v1.` and a nonempty payload using letters, digits, hyphen,
and underscore. Restore Base64 padding, decode, inflate with a 512 KiB output limit, and decode
UTF-8 strictly. Reject corrupt data and unsupported versions. The URL length limit and decompressed
byte limit are independent: a highly compressible document can fit in a link and still exceed the
reader's limit. Use JSON for large documents.

## Search and sharing metadata

Keep the public URL in `src/config.ts`, the canonical URL in `index.html`, and the crawl assets
aligned with the deployed Studio root. A shared fragment identifies browser data and has no separate
entry in the site index.

- `index.html` identifies the browser ASCII and Unicode diagram editor and describes its WebAssembly
  engine and engineering workflow. Keep the Open Graph website and Twitter large image card
  consistent with the page title, description, and absolute preview image URL.
- The `SoftwareApplication` JSON-LD identifies Studio as a web developer application, supplies its
  URL and repository, and identifies the parent Monospace project through `isPartOf`.
- `vite.config.ts` runs `aboutPreRenderPlugin` through `transformIndexHtml`. Inject escaped,
  semantic `main` and `article` content, headings, and the four
  [About links](#content-and-destinations) into the empty `#root`. Fail if the expected root is
  missing. This makes the description and links readable without JavaScript. On startup React
  replaces this content with the editor.
- `public/robots.txt` allows crawling and names the absolute sitemap URL. `public/sitemap.xml` lists
  the canonical root. Serve `public/og-image.png` at 1200×630 with dimensions and alternative text
  in the Open Graph tags. Keep the [vector source](og-image.svg) with the documentation.

## 30-Second First-Time Test

Manual verification: use a fresh desktop browser profile with no draft, panel preference, or
fragment. Record the browser, observed result, and any failed step. The first pass checks how
quickly a visitor can produce something useful; provider latency varies.

1. Open [Studio](https://monospace-studio.andresmoschini.workers.dev/). Expect an empty canvas,
   synchronized grid and rulers, a compact toolbar with **Part of Monospace**, and **About** open.
   No login should intervene. Check the five stages, one **View on GitHub** action, and links to the
   roadmap and engineering notes. Close and reopen About and check focus in both directions.
2. Choose **New from AI** or **Ask AI**, select a creation example or type “Connect a Client box to
   an API box,” and choose Luna · medium, Luna · low, or Mini · low. Expect **Create / Replace** on
   empty. Submit once. Check locked editing, then a centered result, a profile and elapsed time
   toast, and focus back on the trigger. Reopen Ask AI and check Modify and Add below are available.
   Cancel. For a local pass without a provider, draw two boxes and a connector instead and record
   that generation was skipped.
3. Choose Select, move a box, edit it with Enter, and exercise Undo and Redo. Copy MD and paste into
   a Markdown preview. Expect a fenced diagram with intact alignment.

For a longer pass, resize a box, create and rotate a line with R, change Stroke and layer order,
duplicate and delete, then edit connector anchors, offsets, standoff, exits, and tips. Swap ends.
Pan and zoom around the cursor. Save and reopen JSON, compare Export with the complete diagram, and
open a `#d=v1.` link in a fresh tab. Edit and reload to check recovery. Use New and Undo to restore
the drawing. Repeat below 768 pixels with fresh preferences: About starts closed and opens full
screen, and the tools are reachable on the bottom rail.
