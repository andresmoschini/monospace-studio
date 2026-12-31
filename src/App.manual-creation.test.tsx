import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DescriptionShape, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { clickDiagramCell } from "./test/support/stage-hit-test.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    for (const [row, column, id] of assignments) {
      const localRow = row - window.y;
      const localColumn = column - window.x;
      const cells = owners[localRow];
      if (cells !== undefined && localColumn >= 0 && localColumn < window.width) {
        cells[localColumn] = id;
      }
    }
    return owners;
  };
}

const BOX_ONE: DescriptionShape = {
  kind: "box",
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 6, height: 3 },
  stroke: "light",
  text: "One",
};
const BOX_TWO: DescriptionShape = {
  kind: "box",
  id: 2,
  at: { x: 0, y: 5 },
  size: { width: 6, height: 3 },
  stroke: "light",
  text: "Two",
};

function openJsonFile(contents: string): void {
  const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  const file = new File([contents], "diagram.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
}

describe("App carried-over manual editing guarantees (spec 0045)", () => {
  it("0045-A11: Duplicate clones a selected box shifted by (+2, +1), selects the clone, and is undoable/redoable", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    openJsonFile(
      JSON.stringify({
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 12, height: 3 },
            stroke: "light",
            text: "Single",
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(pictureText()).toContain("Single");
    });
    expect(button("Duplicate").disabled).toBe(true);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Duplicate").disabled).toBe(false);
    const before = pictureText();
    fireEvent.click(button("Duplicate"));

    expect(performSpy).toHaveBeenCalledWith({
      kind: "add",
      shape: {
        kind: "box",
        at: { x: 2, y: 1 },
        size: { width: 12, height: 3 },
        stroke: "light",
        text: "Single",
      },
    });
    expect(selectedText()).toBe("Selected shape: 2");
    expect(pictureText()).not.toBe(before);
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(true);

    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("No shape selected");
    expect(button("Redo").disabled).toBe(false);

    fireEvent.click(button("Redo"));
    expect(selectedText()).toBe("Selected shape: 2");
  });

  it("0045-A11: Duplicate clones a selected line and an unattached point connector shifted by (+2, +1)", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    openJsonFile(
      JSON.stringify({
        next_id: 3,
        shapes: [
          {
            kind: "line",
            id: 1,
            at: { x: 0, y: 0 },
            len: 5,
            orientation: "horizontal",
            stroke: "light",
          },
          {
            kind: "connector",
            id: 2,
            from: {
              at: { kind: "point", x: 0, y: 4 },
              leaving: "right",
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "point", x: 8, y: 4 },
              leaving: "left",
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
        ],
      }),
    );
    await waitFor(() => {
      expect(pictureText()).toContain("─────");
    });

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(button("Duplicate").disabled).toBe(false);
    fireEvent.click(button("Duplicate"));
    expect(performSpy).toHaveBeenCalledWith({
      kind: "add",
      shape: {
        kind: "line",
        at: { x: 2, y: 1 },
        len: 5,
        orientation: "horizontal",
        stroke: "light",
      },
    });
    expect(selectedText()).toBe("Selected shape: 3");

    clickCell(4, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(button("Duplicate").disabled).toBe(false);
    fireEvent.click(button("Duplicate"));
    expect(performSpy).toHaveBeenCalledWith({
      kind: "add",
      shape: {
        kind: "connector",
        from: {
          at: { kind: "point", x: 2, y: 5 },
          leaving: "right",
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 10, y: 5 },
          leaving: "left",
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      },
    });
    expect(selectedText()).toBe("Selected shape: 4");

    fireEvent.click(button("Undo"));
    expect(selectedText()).toBe("No shape selected");
    fireEvent.click(button("Redo"));
    expect(selectedText()).toBe("Selected shape: 4");
  });

  it("0045-A11: Duplicate is disabled when the selected shape is an attached or partially attached connector", () => {
    const attached = new FakeSession({
      description: {
        next_id: 5,
        shapes: [
          BOX_ONE,
          BOX_TWO,
          {
            kind: "connector",
            id: 3,
            from: {
              at: { kind: "reference", shape: 1, anchor: "right" },
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "reference", shape: 2, anchor: "left" },
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
          {
            kind: "connector",
            id: 4,
            from: {
              at: { kind: "point", x: 10, y: 0 },
              leaving: "right",
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "reference", shape: 2, anchor: "right" },
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
        ],
      },
      owners: ownersWith([
        [0, 0, 3],
        [0, 1, 4],
      ]),
      renderText: (window) => `${"attached".padEnd(window.width, " ")}\n`,
    });
    render(<App openSession={() => attached} />);
    expect(button("Duplicate").disabled).toBe(true);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(button("Duplicate").disabled).toBe(true);
    clickCell(0, 1);
    expect(selectedText()).toBe("Selected shape: 4");
    expect(button("Duplicate").disabled).toBe(true);
  });

  it("0045-A10: the draw-shape ghost tool is retired", () => {
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByRole("button", { name: /Draw Shape/i })).toBeNull();
  });
});
