export interface GhostTool {
  id: string;
  icon: string;
  label: string;
  badge: "NEXT" | "LATER";
  horizon: "next" | "later";
  hint: string;
}

export const COMING_NEXT_TOOLS: readonly GhostTool[] = [
  {
    id: "open-save",
    icon: "📂",
    label: "Open/Save JSON / TXT",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: open and save JSON and plain-text diagram files.",
  },
  {
    id: "select-move",
    icon: "⬈",
    label: "Select & Move",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: select and move shapes directly on the canvas.",
  },
  {
    id: "undo-redo",
    icon: "⤺",
    label: "Undo / ⤻ Redo",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: step backward and forward through edits.",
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
