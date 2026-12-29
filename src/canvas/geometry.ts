import type { Footprint, WindowRect } from "../session/diagram-session.ts";

export interface CellMetrics {
  charWidth: number;
  lineHeight: number;
}

// Tight bounding box of the footprint in the coordinates WindowRect uses (for complete text export
// and candidate validation).
export function footprintRect(footprint: Footprint | null): WindowRect | null {
  if (footprint === null) {
    return null;
  }
  return {
    x: footprint.min.x,
    y: footprint.min.y,
    width: footprint.max.x - footprint.min.x + 1,
    height: footprint.max.y - footprint.min.y + 1,
  };
}
