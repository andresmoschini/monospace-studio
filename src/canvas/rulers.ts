export interface ColumnRuler {
  labels: string;
  ticks: string;
}

// 0042-A3: labels absolute diagram columns for the visible window, including negative origins
// with -0 normalized to 0.
export function buildColumnRuler(originX: number, windowWidth: number): ColumnRuler {
  const normalizedOriginX = originX === 0 ? 0 : originX;
  const labelChars = Array.from({ length: windowWidth }, () => " ");
  const tickChars = Array.from({ length: windowWidth }, (_, index) => {
    const rawColumn = normalizedOriginX + index;
    const column = rawColumn === 0 ? 0 : rawColumn;
    if (column % 10 === 0) return "|";
    if (column % 5 === 0) return ":";
    return ".";
  });

  const rawFirst = Math.ceil(normalizedOriginX / 10) * 10;
  const firstLabelColumn = rawFirst === 0 ? 0 : rawFirst;
  for (
    let rawColumn = firstLabelColumn;
    rawColumn < normalizedOriginX + windowWidth;
    rawColumn += 10
  ) {
    const column = rawColumn === 0 ? 0 : rawColumn;
    const text = String(column);
    const start = column - normalizedOriginX;
    for (let i = 0; i < text.length && start + i < windowWidth; i += 1) {
      labelChars[start + i] = text[i] ?? " ";
    }
  }

  return { labels: labelChars.join(""), ticks: tickChars.join("") };
}

// The row ruler's width is derived from the same inputs as its CSS: digit count, current cell
// width, horizontal padding of `.ruler-y-slice` (0.42rem * 2 = 0.84rem), and its 1px right border.
export function rulerYWidthForDigits(
  digits: number,
  charWidth: number,
  rootFontSize: number,
): number {
  const characters = digits + 2;
  return characters * charWidth + 0.84 * rootFontSize + 1;
}

// 0042-A3: builds signed row-ruler lines for the visible window with fixed digit padding.
export function buildRowRulerForDigits(
  originY: number,
  windowHeight: number,
  digits: number,
): string {
  const lines: string[] = [];
  for (let offset = 0; offset < windowHeight; offset += 1) {
    const rawRow = originY + offset;
    const row = rawRow === 0 ? 0 : rawRow;
    if (row % 5 === 0) {
      lines.push(`${String(row).padStart(digits, " ")} -`);
    } else {
      lines.push(`${" ".repeat(digits)} .`);
    }
  }
  return lines.join("\n");
}
