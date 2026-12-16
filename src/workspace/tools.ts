export interface GhostTool {
  id: string;
  icon: string;
  label: string;
  badge: "NEXT" | "LATER";
  horizon: "next" | "later";
  hint: string;
}

// Every planned NEXT tool has landed (generation, open/save, select & move,
// undo/redo), so the Coming Next section renders only when a new ghost tool
// is planned here.
export const COMING_NEXT_TOOLS: readonly GhostTool[] = [];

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
