import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// jsdom has no layout: the <pre> rect is stubbed at (100, 100) with zero
// padding, and the measured metrics fall back to a 16px font, so cell
// (row, column) is clicked inside its first-cell bounds.
function clickCell(row: number, column: number): void {
  const pre = screen.getByTestId("diagram-output");
  const rect = {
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
  Object.defineProperty(pre, "getBoundingClientRect", { configurable: true, value: () => rect });
  fireEvent.click(pre, { clientX: 100 + column * 10 + 4, clientY: 100 + row * 20 + 9 });
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

describe("App selection and editing (spec 0008)", () => {
  it("0008-A1: clicking an owned cell selects its shape and displays its id; an unowned cell clears it", () => {
    render(<App />);

    expect(selectedText()).toBe("No shape selected");

    // The initial drawing's first box owns cell (0, 0).
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    // Cell (0, 10) belongs to no shape in the initial drawing.
    clickCell(0, 10);
    expect(selectedText()).toBe("No shape selected");
  });
});
