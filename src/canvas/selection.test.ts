import { describe, expect, it } from "vitest";
import { selectionLines, shapeIdAtCell } from "./selection.ts";

const OWNERS: (number | null)[][] = [
  [1, 1, null, 2],
  [1, null, null, 2],
];
const WINDOW = { x: 10, y: 20, width: 4, height: 2 };

describe("shapeIdAtCell", () => {
  it("0008-A1: returns the id that owns the pressed cell, offset by the window origin", () => {
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 20, column: 10 })).toBe(1);
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 21, column: 13 })).toBe(2);
  });

  it("0008-A1: returns null for an unowned cell, a press outside the window, and no window", () => {
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 20, column: 12 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 19, column: 10 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 20, column: 9 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, WINDOW, { row: 99, column: 99 })).toBeNull();
    expect(shapeIdAtCell(OWNERS, null, { row: 20, column: 10 })).toBeNull();
  });
});

describe("selectionLines", () => {
  it("0016-A1: returns null when nothing is selected or no visible cell belongs to the shape", () => {
    expect(selectionLines("abc\ndef", OWNERS, null)).toBeNull();
    expect(selectionLines("abc\ndef", OWNERS, 3)).toBeNull();
    expect(selectionLines("abc\ndef", [], 1)).toBeNull();
  });

  it("0016-A1: marks every owned cell of a filled box and preserves newlines", () => {
    const text = "┌──┐\n│Hi│\n└──┘";
    const owners: (number | null)[][] = [
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
    ];
    const lines = selectionLines(text, owners, 1);
    expect(lines).toEqual([
      [{ text: "┌──┐", selected: true }],
      [{ text: "│Hi│", selected: true }],
      [{ text: "└──┘", selected: true }],
    ]);
    expect(lines?.map((runs) => runs.map((run) => run.text).join("")).join("\n")).toBe(text);
  });

  it("0016-A1: splits a hollow box into border and interior runs", () => {
    const text = "┌──┐\n│  │\n└──┘";
    const owners: (number | null)[][] = [
      [1, 1, 1, 1],
      [1, null, null, 1],
      [1, 1, 1, 1],
    ];
    expect(selectionLines(text, owners, 1)).toEqual([
      [{ text: "┌──┐", selected: true }],
      [
        { text: "│", selected: true },
        { text: "  ", selected: false },
        { text: "│", selected: true },
      ],
      [{ text: "└──┘", selected: true }],
    ]);
  });

  it("0016-A1: highlights only the connector cells owned by the selected connector", () => {
    const text = "A───B";
    const owners: (number | null)[][] = [[null, 2, 2, 2, null]];
    expect(selectionLines(text, owners, 2)).toEqual([
      [
        { text: "A", selected: false },
        { text: "───", selected: true },
        { text: "B", selected: false },
      ],
    ]);
  });

  it("0016-A1: keeps Unicode code points aligned with owners columns", () => {
    const text = "A😀B";
    const owners: (number | null)[][] = [[1, null, 1]];
    expect(selectionLines(text, owners, 1)).toEqual([
      [
        { text: "A", selected: true },
        { text: "😀", selected: false },
        { text: "B", selected: true },
      ],
    ]);
  });
});
