import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { renderDescription } from "monospace-wasm";
import type { Description } from "monospace-wasm";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App.tsx";
import { drawing } from "./drawing.ts";

// Cleanup is manual because Vitest globals are off: without it the first render is still in
// the document when the second test asks its questions, and every query finds both.
afterEach(() => {
  cleanup();
});

describe("App", () => {
  it("0002-A1: renders the complete initial drawing without trimming", () => {
    const { container } = render(<App />);

    expect(screen.getByRole("heading", { name: "Monospace Studio" })).toBeTruthy();

    const output = screen.getByTestId("diagram-output");
    const text = output.textContent ?? "";
    const rows = text.split("\n");

    // 29 window rows plus the empty part after the final newline the renderer emits.
    expect(rows).toHaveLength(30);
    expect(rows[0]).toHaveLength(98);
    expect(text).toContain("Hello");
    expect(text).toContain("World!");
    expect(container.querySelector("pre")).toBe(output);
  });

  it("0002-A2: keeps the drawing as a typed literal, never as JSON text", () => {
    const root = process.cwd();
    const drawingSource = readFileSync(join(root, "src", "drawing.ts"), "utf8");
    const appSource = readFileSync(join(root, "src", "App.tsx"), "utf8");

    expect(drawingSource).toContain("export const drawing: Description");
    expect(drawingSource).not.toContain("JSON.");
    expect(appSource).not.toContain("JSON.");
    expect(drawing.next_id).toBe(28);
    expect(drawing.shapes).toHaveLength(27);
  });

  it("0002-A3: stores owners in state sized to the 98 by 29 window", () => {
    render(<App />);

    expect(screen.getByTestId("owners-summary").textContent).toContain("29 rows x 98 columns");
  });

  it("0002-A5: renders a small drawing to its exact expected text", () => {
    const small: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    };

    const picture = renderDescription(small, { x: 0, y: 0, width: 4, height: 3 });

    expect(picture.text).toBe("┌──┐\n│  │\n└──┘\n");
    // Empty cells are typed `null` but arrive as `undefined` across the wasm-bindgen boundary
    // (they serialize to `null` in JSON), so they are normalized before comparing. Tracked upstream
    // as andresmoschini/monospace#464; the normalization can go once a release fixes it.
    expect(picture.owners.map((row) => row.map((cell) => cell ?? null))).toEqual([
      [1, 1, 1, 1],
      [1, null, null, 1],
      [1, 1, 1, 1],
    ]);
  });

  it("0002-A6: marks the front shape in an overlapped cell", () => {
    const overlapping: Description = {
      next_id: 3,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
        {
          kind: "box",
          id: 2,
          at: { x: 2, y: 1 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    };

    const picture = renderDescription(overlapping, { x: 0, y: 0, width: 6, height: 4 });

    // Row 2 crosses both boxes: the later shape (2) decides the shared cells, the rest stay with 1.
    // Empty cells are normalized from the boundary `undefined` to the typed `null`, as above.
    expect(picture.owners[2]?.map((cell) => cell ?? null)).toEqual([1, 1, 2, 1, null, 2]);
    expect(picture.text).toBe("┌──┐  \n│ ┌┼─┐\n└─┼┘ │\n  └──┘\n");
  });
});
