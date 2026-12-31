import { fireEvent, screen } from "@testing-library/react";

export const DEFAULT_STAGE_RECT = {
  x: 100,
  y: 100,
  left: 100,
  top: 100,
  width: 1000,
  height: 600,
  right: 1100,
  bottom: 700,
  toJSON: () => ({}),
} as unknown as DOMRect;

export function stubStageRect(rect: DOMRect = DEFAULT_STAGE_RECT): HTMLElement {
  const stage = screen.getByTestId("diagram-stage");
  Object.defineProperty(stage, "getBoundingClientRect", {
    configurable: true,
    value: () => rect,
  });
  return stage;
}

function parseOriginAttribute(value: string | null): number | null {
  if (value === null || !/^-?\d+$/.test(value)) {
    return null;
  }
  return Number(value);
}

export function readRenderedOrigin(): { x: number; y: number } {
  const stage = screen.getByTestId("diagram-stage");
  const originX = parseOriginAttribute(stage.getAttribute("data-origin-x"));
  const originY = parseOriginAttribute(stage.getAttribute("data-origin-y"));
  if (originX !== null && originY !== null) {
    return { x: originX, y: originY };
  }
  const summary = screen.queryByTestId("owners-summary")?.textContent ?? "";
  const match = /origin \((-?\d+),\s*(-?\d+)\)/.exec(summary);
  if (match === null) {
    return { x: 0, y: 0 };
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

export function readRenderedOffsetPx(): { x: number; y: number } {
  const pre = screen.getByTestId("diagram-output");
  const match = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px,\s*0(?:px)?\)/.exec(pre.style.transform);
  if (match === null) {
    return { x: 0, y: 0 };
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

export function readStageCellMetrics(): { charWidth: number; lineHeight: number } {
  const stage = screen.getByTestId("diagram-stage");
  const sizeMatch = /([\d.]+)px\s+([\d.]+)px/.exec(stage.style.backgroundSize);
  if (sizeMatch !== null) {
    return { charWidth: Number(sizeMatch[1]), lineHeight: Number(sizeMatch[2]) };
  }
  const grid = stage.closest<HTMLElement>(".canvas-grid");
  const zoomRaw = grid?.style.getPropertyValue("--zoom");
  const zoom = zoomRaw ? Number.parseFloat(zoomRaw) : 1;
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return { charWidth: 16 * 0.6 * scale, lineHeight: 16 * 1.15 * scale };
}

export function clientPointForCell(
  row: number,
  column: number,
  rect: DOMRect = DEFAULT_STAGE_RECT,
): { clientX: number; clientY: number } {
  const origin = readRenderedOrigin();
  const offset = readRenderedOffsetPx();
  const metrics = readStageCellMetrics();
  return {
    clientX: rect.left + offset.x + (column - origin.x) * metrics.charWidth + metrics.charWidth / 2,
    clientY: rect.top + offset.y + (row - origin.y) * metrics.lineHeight + metrics.lineHeight / 2,
  };
}

export function clickDiagramCell(row: number, column: number): void {
  const stage = stubStageRect();
  fireEvent.click(stage, clientPointForCell(row, column));
}

export function clickLocalCell(localRow: number, localColumn: number): void {
  const origin = readRenderedOrigin();
  clickDiagramCell(origin.y + localRow, origin.x + localColumn);
}

export function doubleClickDiagramCell(row: number, column: number): void {
  const stage = stubStageRect();
  fireEvent.doubleClick(stage, clientPointForCell(row, column));
}

export function moveMouseToDiagramCell(row: number, column: number): void {
  const stage = stubStageRect();
  fireEvent.mouseMove(stage, clientPointForCell(row, column));
}

export function panViewportByWheel(viewport: HTMLElement, deltaX: number, deltaY: number): void {
  viewport.dispatchEvent(
    new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX, deltaY }),
  );
}
