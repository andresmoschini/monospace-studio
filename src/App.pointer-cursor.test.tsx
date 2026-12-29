import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";

vi.mock("./canvas/measure.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas/measure.ts")>();
  return {
    ...actual,
    measureViewport: (input: { showGrid: boolean; zoomScale: number }) => ({
      viewportWidth: 1000,
      viewportHeight: 600,
      charWidth: 10 * input.zoomScale,
      lineHeight: 20 * input.zoomScale,
      paddingX: 20,
      paddingY: 20,
      rulerHeight: input.showGrid ? 30 : 0,
      rootFontSize: 16,
    }),
  };
});

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function emptyGrid(window: WindowRect): (number | null)[][] {
  return Array.from({ length: window.height }, () =>
    Array.from({ length: window.width }, () => null),
  );
}

function stubPreGeometry(): HTMLElement {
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
  return pre;
}

const TWO_BOXES: Description = {
  next_id: 2,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

describe("App pointer cursor (spec 0017)", () => {
  it("0017-A1 0017-A2 0017-A4 0017-A5: hover follows owners, clears after Clear, and changes no selection, command or text", () => {
    let cleared = false;
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: (window) => {
        const owners = emptyGrid(window);
        if (!cleared) {
          const row = owners[0];
          if (row !== undefined) {
            row[0] = 1;
          }
        }
        return owners;
      },
      renderText: (window) => (cleared ? "" : "AB").padEnd(window.width, " "),
      canUndo: true,
      onPerform: (command) => {
        if (command.kind === "clear") {
          cleared = true;
          return { kind: "applied", affected: "whole" };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => fake} />);
    const pre = stubPreGeometry();
    const before = pre.textContent;

    fireEvent.mouseMove(pre, { clientX: 104, clientY: 109 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
    expect(fake.commands).toEqual([]);
    expect(pre.textContent).toBe(before);

    fireEvent.mouseMove(pre, { clientX: 154, clientY: 109 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);

    fireEvent.mouseMove(pre, { clientX: 104, clientY: 109 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
    expect(fake.commands).toEqual([{ kind: "clear" }]);
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
  });
});
