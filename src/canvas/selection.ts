import type { WindowRect } from "../session/diagram-session.ts";

export interface PressedCell {
  row: number;
  column: number;
}

// The shape id that owns a pressed cell of the current render window, or null
// when the cell is unowned (or the press falls outside the window). Pressed
// coordinates are absolute window coordinates, as reported by `cellAtPoint`;
// `owners` is indexed relative to the window origin.
export function shapeIdAtCell(
  owners: (number | null)[][],
  window: WindowRect | null,
  cell: PressedCell,
): number | null {
  if (window === null) {
    return null;
  }
  const localRow = cell.row - window.y;
  const localColumn = cell.column - window.x;
  if (localRow < 0 || localColumn < 0) {
    return null;
  }
  return owners[localRow]?.[localColumn] ?? null;
}
