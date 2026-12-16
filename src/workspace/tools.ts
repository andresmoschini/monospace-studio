export interface GhostTool {
  id: string;
  icon: string;
  label: string;
  badge: "NEXT" | "LATER";
  horizon: "next" | "later";
  hint: string;
}

// Ghost previews of the roadmap's Next items; each entry leaves this list
// when its feature lands (issues #33–#36).
export const COMING_NEXT_TOOLS: readonly GhostTool[] = [
  {
    id: "new-diagram",
    icon: "✦",
    label: "New diagram",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: start a new empty diagram, with confirmation.",
  },
  {
    id: "delete-shape",
    icon: "⌫",
    label: "Delete shape",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: delete the selected shape (one undo restores it).",
  },
  {
    id: "edit-text",
    icon: "✎",
    label: "Edit text",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: edit the selected shape's text.",
  },
  {
    id: "change-stroke",
    icon: "◐",
    label: "Change stroke",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: change the selected shape's stroke.",
  },
];

export const LATER_TOOLS: readonly GhostTool[] = [
  {
    id: "draw-shape",
    icon: "✏",
    label: "Draw Shape",
    badge: "LATER",
    horizon: "later",
    hint: "Longer-term goal: richer shape editing controls.",
  },
  {
    id: "text-tool",
    icon: "T",
    label: "Text Tool",
    badge: "LATER",
    horizon: "later",
    hint: "Longer-term goal: direct text placement with keyboard parity.",
  },
];
