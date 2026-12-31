import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import {
  clickDiagramCell,
  clientPointForCell,
  stubStageRect,
} from "./test/support/stage-hit-test.ts";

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
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 8, y: 2 }, size: { width: 6, height: 3 }, stroke: "light" },
  ],
};

function hoverOutline(): Element | null {
  return screen.getByTestId("canvas-overlay").querySelector("[data-hover-outline]");
}

describe("App pointer cursor and hover outline", () => {
  setupPointerEventsSupport();

  it("0017-A1 0017-A2 0017-A4 0017-A5 0050-A3: hover follows owners, clears after Clear, and changes no selection, command or text", () => {
    let cleared = false;
    const fake = new FakeSession({
      description: TWO_BOXES,
      geometry: [
        { id: 1, kind: "box", bounds: { x: 0, y: 0, width: 4, height: 3 }, anchors: [] as never },
      ],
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
    const stage = stubStageRect();
    const pre = screen.getByTestId("diagram-output");
    const before = pre.textContent;

    fireEvent.pointerMove(stage, clientPointForCell(0, 0));
    expect(stage.style.cursor).toBe("move");
    expect(hoverOutline()?.getAttribute("data-hover-outline")).toBe("1");
    expect(hoverOutline()?.getAttribute("stroke-dasharray")).toBe("3 3");
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
    expect(fake.commands).toEqual([]);
    expect(pre.textContent).toBe(before);

    fireEvent.pointerMove(stage, clientPointForCell(0, 5));
    expect(stage.style.cursor).toBe("default");
    expect(hoverOutline()).toBeNull();

    fireEvent.pointerMove(stage, clientPointForCell(0, 0));
    expect(hoverOutline()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(stage.style.cursor).toBe("default");
    expect(screen.getByTestId("diagram-stage").querySelector("[data-hover-outline]")).toBeNull();
    expect(fake.commands).toEqual([{ kind: "clear" }]);
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
  });

  it("0017-A3 0050-A3: outlines only the unselected owner and clears on leave, outside stage, and tool change", () => {
    render(<App openSession={() => openWasmSession(TWO_BOXES)} />);
    const stage = stubStageRect();
    clickDiagramCell(0, 0);
    const selected = screen.getByTestId("status-selection").textContent;
    const mark = screen.getByTestId("diagram-output").querySelector("mark.diagram-selection");
    const before = mark?.textContent;

    fireEvent.pointerMove(stage, clientPointForCell(0, 0));
    expect(hoverOutline()).toBeNull();
    fireEvent.pointerMove(stage, clientPointForCell(2, 9));
    expect(hoverOutline()?.getAttribute("data-hover-outline")).toBe("2");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(hoverOutline()).toBeNull();
    fireEvent.pointerMove(stage, clientPointForCell(2, 9));
    expect(hoverOutline()?.getAttribute("data-hover-outline")).toBe("2");
    fireEvent.pointerOut(stage, { relatedTarget: document.body });
    expect(hoverOutline()).toBeNull();
    expect(stage.style.cursor).toBe("default");

    fireEvent.pointerMove(stage, clientPointForCell(2, 9));
    fireEvent.pointerMove(stage, { clientX: -10, clientY: -10 });
    expect(hoverOutline()).toBeNull();
    fireEvent.pointerMove(stage, clientPointForCell(2, 9));
    fireEvent.click(screen.getByRole("button", { name: "Box" }));
    expect(stage.style.cursor).toBe("crosshair");
    expect(hoverOutline()).toBeNull();
    fireEvent.pointerMove(stage, clientPointForCell(2, 9));
    expect(hoverOutline()).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(hoverOutline()).toBeNull();
    expect(screen.getByTestId("status-selection").textContent).toBe(selected);
    expect(mark?.textContent).toBe(before);
  });
});
