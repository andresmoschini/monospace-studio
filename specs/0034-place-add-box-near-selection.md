---
id: 0034
title: Place Add box near the selected box
status: implemented
---

# 0034 — Place Add box near the selected box

## Scope

Extend manual box creation (spec 0025) so **Add box** stays near the user's current work instead of
always landing in the middle of the viewport, which can be far from a scrolled or zoomed drawing.

- **Pure placement helper (`src/editing/create-shape.ts`)**: add `buildAnchoredBox(box)` that builds
  the same `11×3` `"light"` box labeled `"Box"` as `buildCenteredBox` (spec 0025 A1), placed one
  empty row below the selected box with its left edge aligned to the selected box.
  - Clamp the new box to signed 16-bit diagram coordinates.
  - When the new box would cross the lower coordinate bound, place it one empty row above the
    selected box instead.
- **Selection-aware placement in `src/App.tsx`**: **Add box** uses `buildAnchoredBox` when the
  selected shape is a box; otherwise (nothing selected, or a non-box shape selected) it keeps
  `buildCenteredBox` behavior from spec 0025.
  - The new box is still selected, clears telemetry, and is undoable/redoable.
  - Placement reads the selected shape from the current rendered session, so a stale selection never
    anchors a box.

## Acceptance criteria

- A1: `buildAnchoredBox` builds an `11×3` `"light"` box labeled `"Box"` one empty row below the
  selected box, aligned to its left edge, clamped to signed 16-bit bounds, and flips above the
  selected box when the lower bound is reached.
- A2: In the app, **Add box** with a selected box places the new box below the selected box and
  selects it; with no selection or a non-box selection it places the box at the viewport center;
  both remain undoable and redoable.

## Out of scope

- Collision detection against other shapes or connectors.
- Placing relative to a selected line or connector.
- Drag-to-place or resizing the new box.
