import type { WindowRect } from "../session/diagram-session.ts";

export interface PressedCell {
  row: number;
  column: number;
}

export interface SelectionRun {
  text: string;
  selected: boolean;
}

export type SelectionLine = SelectionRun[];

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

// Splits the rendered picture into contiguous selected/unselected runs per line, using the
// current window's owners grid. Returns null when nothing is selected or no cell in the window
// belongs to the selected shape, so the caller can render plain text with no highlight elements.
// Lines are split on "\n" and iterated by Unicode code point so columns stay 1:1 with owners;
// joining the run texts with "\n" reproduces pictureText exactly.
export function selectionLines(
  pictureText: string,
  owners: (number | null)[][],
  selectedShapeId: number | null,
): SelectionLine[] | null {
  if (selectedShapeId === null) {
    return null;
  }
  const lines = pictureText.split("\n");
  const hasSelectedCell = owners.some((row) => row.some((owner) => owner === selectedShapeId));
  if (!hasSelectedCell) {
    return null;
  }
  return lines.map((line, rowIndex) => {
    const row = owners[rowIndex];
    const runs: SelectionRun[] = [];
    for (const [columnIndex, character] of Array.from(line).entries()) {
      const selected = row?.[columnIndex] === selectedShapeId;
      const last = runs[runs.length - 1];
      if (last !== undefined && last.selected === selected) {
        last.text += character;
      } else {
        runs.push({ text: character, selected });
      }
    }
    return runs;
  });
}
