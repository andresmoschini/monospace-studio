# Canvas and editing

**Status:** Living specification. When implementation and documentation disagree, determine which
behavior is intended. Fix the implementation or amend this document in the same change, and explain
why.

Studio turns pixels, controls, and keystrokes into a view of a diagram and commands on a session.
The [diagram model](https://github.com/andresmoschini/monospace/blob/main/docs/diagram-model.md)
defines the underlying shapes and rendering. The
[editing model](https://github.com/andresmoschini/monospace/blob/main/docs/editing-model.md) defines
command semantics and history. This document owns the web interaction rules.

See [Architecture](architecture.md) for session ownership and caching,
[Workspace and I/O](workspace-and-io.md#chrome) for control placement, and
[AI generation](ai-generation.md#mutation-lock) for the write barrier shared by all input paths.

## Camera and window

The stage is a fixed, clipped view. Panning moves the diagram inside it; there is no document-sized
scroll surface. A camera holds the CSS pixel position of cell `(0, 0)` relative to the stage and a
zoom index. View changes never create history or change the saved diagram.

### Projection

Use one measurement of character width and line height for the picture, hit tests, overlay, grid,
and rulers. The probe and canvas use the same self-hosted JetBrains Mono NL font as the rulers, with
ligatures, kerning, and mobile text size adjustment disabled. Measure on layout changes and again
when fonts become ready or finish loading. Clamp pan to changed metrics.

For each axis, project a cell origin as `pan + cell * size`. Invert with
`floor((pixel - pan) / size)`: a point just left of column zero belongs to column −1.

- Clamp pan so the top-left cell stays in `[-32768, 32767]`. Normalize negative zero.
- Render from `floor(-pan / size)`, with the fractional remainder as a `translate3d` offset. Include
  the partial trailing cell: round `(stageSize - offset) / size` up and clamp the count to
  `1..65535`. A fractional shift can require an extra cell.
- Keep the text layer transparent and flush with the stage. The grid repeats at cell spacing, with a
  positive remainder for each pan offset. The rulers translate by the corresponding component of the
  picture offset.
- Grid & Rulers toggles all three guides together. Label absolute columns every ten cells, with
  intermediate marks every five; label absolute rows every five. Reserve at least two characters for
  row numbers and enough for both extremes, including signs.

### Navigation

The eight zoom levels are 75, 85, 100, 115, 125, 150, 175, and 200 percent. Start at 100%. Minus and
plus take one step, stopping at the ends. The percentage button resets to 100%. When zoom changes,
preserve the fractional cell at the stage center for controls or at the pointer for Ctrl/Cmd+wheel.
Apply the anchor with the new measured metrics, subject to pan limits.

Wheel and trackpad deltas pan on both axes; convert line and page units using cell and stage
dimensions. Ctrl/Cmd+wheel consumes browser zoom over the viewport and uses the sign of the vertical
delta for one step. Middle drag and Space+primary drag pan even over handles and in creation tools.
Space leaves typing, interactive controls, and dialogs alone.

In Select, a primary press on empty space waits for 4 CSS pixels of travel before panning. A shorter
click clears selection. Once panning starts, track the pointer with capture where available and
suppress the trailing click. Releasing or canceling must leave no stuck pan.

### Position after changes

**Center view** keeps zoom. Center each axis of the inclusive footprint that fits; on an overflowing
axis place the leading edge two cells in. With no footprint, put `(0, 0)` at the stage origin. Use
this policy for loaded documents and a successful Clear.

For [generation modes](ai-generation.md#modes), Replace centers the result. Modify keeps the camera
if any of the result intersects the stage; Add uses the incoming fragment for that test. Center the
respective target only when entirely outside. A missing target leaves those views alone.

Keyboard moves and resizes, line rotation, centered insertion, duplication, and click insertion of a
default box or line reveal the resulting bounds with the smallest necessary pan. Allow two cells of
margin where space permits; reduce the margin for a tight fit. If a shape already covers the stage
along one axis, leave that axis alone. Direct manipulation stays in the current view. Ordinary
repaint and history traversal preserve the camera.

## Selection and feedback

Clicking the stage focuses the viewport without scrolling. In Select, subtract the current window
origin from the absolute pressed cell and read `owners[row][column]`. Select that ID or clear the
selection on an unowned cell. Overlap follows the rendered owner. Selection alone never writes.

Inside the diagram `<pre>`, group consecutive selected cells on each line in
`<mark class="diagram-selection">`. Count Unicode code points and preserve every character, space,
and line break. Recompute from current owners after edits, history, pan, zoom, and resize. Render
plain text when no visible cell belongs to the selection. While a creation tool is active,
`<mark class="diagram-selection">` markup and selection state remain intact while CSS hides the
visible highlight until returning to Select.

In Select, outline an unselected hovered owner with a dashed line. Clear stale hover on leave or a
change to rendered geometry. The screen-space SVG also shows the selected shape's frame or terminals
and a pill above it when space allows:

- `Box #id · W×H`
- `Line #id · len N`
- `Connector #id · #from → #to` for two attached ends, otherwise `Connector #id · free`

Use a move cursor for movable bodies, directional resize cursors on handles, grab and grabbing for
terminals and panning, and a crosshair for creation. Keep feedback consistent during a drag.

## Pointer edits

### Preview and release

A primary press on a movable shape waits for the 4-pixel threshold. A short click selects without
preview or commit and leaves double-click available. Starting a move selects the shape. Handle
gestures target the selected shape. Track the initiating pointer, clamp its position to the visible
stage, and project through the camera. Dragging outside never starts auto-scroll.

Preview the proposed command against the current session and window. Show its live picture and a
badge for displacement, dimensions, length, or endpoints. Reuse an unchanged preview. Previewing
must preserve the real diagram, history, and draft. On release, discard the preview, release
capture, and suppress any trailing drag click. Perform the current applicable command once. An
invalid drop shows a reason during the drag and commits nothing, even after an earlier valid
position. A no-op leaves history alone.

Escape, pointer cancellation, window blur, a change that invalidates the camera or metrics, or a
generation lock cancels the pending edit. Discard stale input on document replacement. Pan gestures
take precedence over editing. The write lock leaves selection and navigation handlers enabled. The
[prompt dialog](ai-generation.md#prompt) separately controls focus and input routing.

### Boxes and lines

Only projected handles resize. A selected box has four square corner handles. Add top and bottom
midpoints at a projected width of at least 48 pixels, and left and right midpoints at a projected
height of at least 48 pixels. The rest of the border and the body are move targets. Keep the
opposite edge or corner fixed when resizing. Clamp at two cells per dimension instead of flipping
the box across that edge.

A selected line has two endpoint handles. Keep the opposite endpoint as the pivot and use the
[line span rule](#creation-tools) from that pivot to the current cell. Crossing the pivot can
reverse the span. At the pivot use length one and preserve the original orientation. The badge
reports the target length, including after a change of axis.

Use the smallest applicable move, resize, or combination. When the axis changes, rotate first, then
resize and move as needed. Split extreme deltas into signed 16-bit steps within one batch. The
entire drag is one undoable edit, with attached connectors following the edited line.

### Connector targets

For an existing connector, show **From** and **To** at resolved terminal cells. Filled circles mean
attached; hollow circles mean free. Skip unresolved handles. Where terminal and anchor differ, draw
a dashed guide to the amber anchor ring. If handles coincide, To wins the hit test. Only a connector
with two free ends can move by dragging its body.

Use the same targets for terminal drags, creation, and idle Connector hover:

1. Find boxes and lines whose bounds are within three cells on each axis of the pointer cell. Show
   all their anchors. A connector is never a target.
2. Snap on the anchor cell or the next cell in its leaving direction. Prefer an exact hit, then the
   higher layer, then top, right, bottom, left in that order.
3. During a drag, distinguish the winning anchor and outline the target alongside the ghost.
   Suppress the target outline on invalid input and explain the rejection in the badge.

Dropping a terminal on its original target and anchor preserves manual offset and standoff without
issuing a command. A different snap uses one `hang`; free space uses `setEndpointPoint` at the
indicated coordinates. Either kind of endpoint can become the other in a single step.

## Creation tools

Select is the default. Box, Line, and Connector require an active, unlocked session. Selecting a
creation tool gives it the primary gesture even over existing objects. It suppresses move, resize,
terminal editing, and double-click text editing. Use the same drag threshold, preview, and release
discipline as [pointer edits](#pointer-edits).

| Tool      | Short click                           | Drag                                                                                                |
| --------- | ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Box       | Place an 11×3 box at the cell.        | Span the press and current cells in any quadrant, at least 2×2.                                     |
| Line      | Place a vertical line of length five. | Use the dominant axis, horizontal on ties, and include both ends.                                   |
| Connector | Do nothing.                           | Resolve From at the press and To at the current cell using [connector targets](#connector-targets). |

Boxes start with text `Box`. All three use light strokes. A line starts at the lesser coordinate on
its axis and has length at least one. Keep positions and lengths within their signed and unsigned
16-bit ranges; centered `Enter` boxes currently clamp to non-negative coordinates (`0` upward). Show
`W × H`, `len N`, or `from … → to …` as the drag changes.

For Connector, infer free exits from the dominant axis of the effective vector after snapping,
horizontal on ties. From points along the vector and To points back. Start with an arm at From and a
solid tip at To. Reject the same target and anchor at both ends with
`Same anchor — pick another target`.

While idle in Connector, preview nearby anchors before the first press even without a selection.
Show 3-pixel rings and a 5-pixel winning ring without a drag badge or target outline. Skip work for
the same cell and geometry and avoid repainting identical rings. Clear on leave, Space or pan, blur,
lock, tool switch, camera or metric change, and press. A drag uses the hovered snap as its start.
After release wait for the next pointer move to show rings again.

An applied creation records one `add` and selects the new shape. **Keep the tool active** after
drag, click, centered insertion, Connector click without a drag, or invalid release. Repeated Enter
presses can place successive boxes or lines. Exit to Select with V, Select, Escape at the
appropriate layer, right-click or context menu, cancellation of the creation gesture, blur,
New/Clear, document replacement, or generation start.

## Commands and history

Route edits through `runUserMutation`. For `applied`, repaint from the session, refresh Undo and
Redo availability, [persist the draft and clear the share fragment](workspace-and-io.md#autosave),
and clear [generation telemetry](ai-generation.md#telemetry). A silent `noop` skips these effects.
Report `invalid` reasons and thrown errors visibly. Controlled inputs revert to the session's value
on a rejected or unchanged edit. A failed repaint is an error, separate from whether the session
already accepted the command.

- Keep selection for moves, resizes, rotation, properties, endpoint edits, and layer changes. Bring
  forward, Send backward, Bring to front, and Send to back act on the selected ID. Reaching an
  existing layer boundary is a silent no-op.
- Duplicate a box, line, or connector with two free ends. Copy its properties, shift by `(+2, +1)`
  with signed coordinate limits, and select the copy. Disable for no selection or any attached end.
- Delete removes the selected ID and resets the text editor. Undo restores the shape and selects it;
  Redo drops that selection. For history in general, follow a returned ID only if still present.
  Clear selection for an absent or unreadable ID or a whole-diagram step.
- Clear records a single whole-diagram change on a nonempty session. Reset the editor, selection,
  and generation state. Undo restores the diagram. See
  [file actions](workspace-and-io.md#file-actions) for how New and Open differ.

### Stroke and box text

Stroke reflects the current selection. Offer Light, Light round, Heavy, Double, and ASCII in that
order. Show any unknown imported stroke verbatim as a selected, disabled fallback. Dispatch
`setStroke` on change.

Edit text is available for boxes. Double-clicking a box selects it and opens the same dialog. Focus
the textarea with current text or an empty string. Plain Enter inserts a newline. Save or
Ctrl/Cmd+Enter sends `setText` with an empty string mapped to `null`. Skip the shortcut during
composition. Close on success or no change. Keep the draft and show an inline alert on failure.
Cancel and Escape discard the draft. On normal close, restore prior focus if connected.

## Connector editor

For a selected connector only, Properties shows `ConnectorEndpointEditor` after Stroke. Swap ends
exchanges the two tips with `invertTerminals`. From and To are tabs over one labeled panel. Start on
From for a newly selected connector. Left and Right focus and activate From and To. Show a summary
of the current endpoint and the following controls:

- **Free point:** choose Up, Right, Down, or Left for the exit; use four directional buttons to move
  the point one cell at a time.
- **Attached:** choose Top, Right, Bottom, or Left on the same target with one `hang`. Show the
  offset and standoff. Directional buttons step the offset; Out − and Out + step the standoff.
  Disable decrement at zero. Enable Reset only for nonzero offset or standoff. Make free point
  detaches the end. To attach or change targets, [drag the terminal](#connector-targets). There is
  no target picker or separate pick mode.
- **Either kind:** choose None / Arm, Solid, Outline, Arrow, ASCII, Solid pointer, Small solid,
  Small outline, or Custom glyph. Preserve unknown symbols as selected disabled options. Choosing
  Custom glyph starts a draft. Require one grapheme using `Intl.Segmenter` with a code point
  fallback. Show an inline error for invalid drafts. Enter or Apply glyph commits a valid draft.
  Scope drafts to the connector and current terminal values so selection and history changes display
  session values.

Each accepted control change is one step under [commands and history](#commands-and-history).
Disable writes during generation. A rejected change leaves the editor synchronized with the session.

## Keyboard routing

`workspace/shortcut-bindings.ts` matches letters by lowercased key and brackets, zoom symbols, and
zero by physical code, including numeric keypad alternatives for zoom. Dispatch through
`workspace/shortcut-dispatch.ts` with the target checks in `src/shortcuts.ts`. Prevent browser
defaults on consumed shortcuts, including the bookmark shortcut even without a duplicate target.
Expose corresponding titles and accessible shortcut hints on controls.

| Keys                                   | Action                                                                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| V, B, L, C                             | Select, Box, Line, Connector                                                                                                                                                               |
| Enter                                  | In Select, edit box text. In Box or Line, insert the default shape centered in the current window (Box currently clamps to non-negative coordinates). Connector has no keyboard insertion. |
| Arrows                                 | Move one cell in Select.                                                                                                                                                                   |
| Shift+arrows                           | In Select, shrink with Left/Up or grow with Right/Down by one cell. Lines accept only their axis; connectors ignore resize.                                                                |
| Delete or Backspace                    | Remove selection in Select.                                                                                                                                                                |
| R, X                                   | In Select, rotate a line or swap connector tips, respectively.                                                                                                                             |
| PageUp, PageDown, Home, End            | In Select, move forward, backward, to front, or to back. Aliases: `]`, `[`, `Shift+]`, `Shift+[`.                                                                                          |
| Ctrl/Cmd+D                             | Duplicate an eligible selection.                                                                                                                                                           |
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y | Undo, Redo.                                                                                                                                                                                |
| `+` or `=`, `-`, `0`, F, G             | Zoom in, zoom out, reset zoom, center view, toggle Grid & Rulers.                                                                                                                          |
| Ctrl/Cmd+J, Ctrl/Cmd+Shift+M           | Open the [AI prompt](ai-generation.md#prompt) or [copy Markdown](workspace-and-io.md#file-actions).                                                                                        |

Ignore handled events and composition, including key code 229. Except for Escape, defer to open
modals and editable targets, including descendants. Preserve native Enter on interactive controls.
History checks availability and the mutation lock before About focus checks. Suppress other canvas
and workspace shortcuts inside About or while mobile About is open. Ignore repeats for Escape, tool
letters, R, X, and G.

Tab and Shift+Tab wrap through session shape order, including offscreen shapes. With no current
selection, start at the first or last shape respectively. Require a nonempty diagram and focus in
the viewport outside editable fields; otherwise leave Tab to normal focus navigation.

Escape handles one layer per press: cancel a pointer edit, dismiss the active modal (generation in
flight keeps its modal open), close mobile About, leave a creation tool, deselect, close desktop
About, then release canvas focus when there is nothing left to dismiss.
