import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { moveMouseToDiagramCell } from "./test/support/stage-hit-test.ts";

vi.mock("./canvas/measure.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas/measure.ts")>();
  return {
    ...actual,
    measureCellMetrics: (_probeEl: HTMLElement, zoomScale: number) => ({
      charWidth: 10 * zoomScale,
      lineHeight: 20 * zoomScale,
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
          const localRow = 0 - window.y;
          const localCol = 0 - window.x;
          const row = owners[localRow];
          if (row !== undefined && localCol >= 0 && localCol < window.width) {
            row[localCol] = 1;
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
    const pre = screen.getByTestId("diagram-output");
    const before = pre.textContent;

    moveMouseToDiagramCell(0, 0);
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
    expect(fake.commands).toEqual([]);
    expect(pre.textContent).toBe(before);

    moveMouseToDiagramCell(0, 5);
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);

    moveMouseToDiagramCell(0, 0);
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
    expect(fake.commands).toEqual([{ kind: "clear" }]);
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
  });
});
