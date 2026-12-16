export interface ColumnRuler {
  labels: string;
  ticks: string;
}

// A7: the rulers label absolute diagram coordinates for the visible window, so scrolled
// windows show the cells actually on screen.
export function buildColumnRuler(originX: number, windowWidth: number): ColumnRuler {
  const labelChars = Array.from({ length: windowWidth }, () => " ");
  const tickChars = Array.from({ length: windowWidth }, (_, index) => {
    const column = originX + index;
    if (column % 10 === 0) return "|";
    if (column % 5 === 0) return ":";
    return ".";
  });

  const firstLabelColumn = Math.ceil(originX / 10) * 10;
  for (let column = firstLabelColumn; column < originX + windowWidth; column += 10) {
    const text = String(column);
    const start = column - originX;
    for (let i = 0; i < text.length && start + i < windowWidth; i += 1) {
      labelChars[start + i] = text[i] ?? " ";
    }
  }

  return { labels: labelChars.join(""), ticks: tickChars.join("") };
}

export function rowRulerDigitsFor(extentHeight: number): number {
  return Math.max(2, String(extentHeight).length);
}

// The row ruler's width is derived from the same inputs as its CSS: fixed digit count, the
// current cell width, the horizontal padding of `.ruler-y-slice` and its 1px right border under
// border-box sizing. Deriving it avoids a feedback loop through the previous DOM width.
export function rulerYWidthFor(
  extentHeight: number,
  charWidth: number,
  rootFontSize: number,
): number {
  const characters = rowRulerDigitsFor(extentHeight) + 2;
  return characters * charWidth + 0.84 * rootFontSize + 1;
}

// A7: the row-ruler width is fixed by the scrollable extent's digit count, so crossing a
// digit boundary (99 to 100) while scrolling never shifts the canvas width.
export function buildRowRuler(originY: number, windowHeight: number, extentHeight: number): string {
  const digits = rowRulerDigitsFor(extentHeight);
  const lines: string[] = [];
  for (let offset = 0; offset < windowHeight; offset += 1) {
    const row = originY + offset;
    if (row % 5 === 0) {
      lines.push(`${String(row).padStart(digits, " ")} -`);
    } else {
      lines.push(`${" ".repeat(digits)} .`);
    }
  }
  return lines.join("\n");
}
