export interface ColumnRuler {
  labels: string;
  ticks: string;
}

// A7: the rulers label absolute diagram coordinates for the visible window, so scrolled
// windows show the cells actually on screen.
// 0030-A3: negative origins label the absolute columns actually on screen, and -0 normalizes to 0.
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

export function rowRulerDigitsFor(extentHeight: number): number {
  return Math.max(2, String(extentHeight).length);
}

// 0030-A3: the row ruler is sized for the widest signed label in [contentMinY, farY - 1], keeping
// the two-digit minimum and a stable width across zero while scrolling.
export function rowRulerDigitsForRange(contentMinY: number, farYExclusive: number): number {
  const minLabel = String(contentMinY === 0 ? 0 : contentMinY);
  const lastRow = farYExclusive - 1;
  const maxLabel = String(lastRow === 0 ? 0 : lastRow);
  return Math.max(2, minLabel.length, maxLabel.length);
}

// The row ruler's width is derived from the same inputs as its CSS: fixed digit count, the
// current cell width, the horizontal padding of `.ruler-y-slice` and its 1px right border under
// border-box sizing. Deriving it avoids a feedback loop through the previous DOM width.
export function rulerYWidthFor(
  extentHeight: number,
  charWidth: number,
  rootFontSize: number,
): number {
  return rulerYWidthForDigits(rowRulerDigitsFor(extentHeight), charWidth, rootFontSize);
}

export function rulerYWidthForDigits(
  digits: number,
  charWidth: number,
  rootFontSize: number,
): number {
  const characters = digits + 2;
  return characters * charWidth + 0.84 * rootFontSize + 1;
}

function buildRowRulerWithDigits(originY: number, windowHeight: number, digits: number): string {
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

// A7: the row-ruler width is fixed by the scrollable extent's digit count, so crossing a
// digit boundary (99 to 100) while scrolling never shifts the canvas width.
export function buildRowRuler(originY: number, windowHeight: number, extentHeight: number): string {
  return buildRowRulerWithDigits(originY, windowHeight, rowRulerDigitsFor(extentHeight));
}

// 0030-A3: signed row ruler sized by the whole coordinate range rather than extentCells.height.
export function buildRowRulerForRange(
  originY: number,
  windowHeight: number,
  contentMinY: number,
  farYExclusive: number,
): string {
  return buildRowRulerWithDigits(
    originY,
    windowHeight,
    rowRulerDigitsForRange(contentMinY, farYExclusive),
  );
}
