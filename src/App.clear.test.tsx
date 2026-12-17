import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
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

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    for (const [row, column, id] of assignments) {
      const cells = owners[row];
      if (cells !== undefined) {
        cells[column] = id;
      }
    }
    return owners;
  };
}

const TWO_BOXES: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 8, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

describe("App clear canvas (spec 0012)", () => {
  it("0012-A3: Clear is disabled without an active session or shapes, and Undo/Redo follow canUndo/canRedo", () => {
    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    const first = render(<App openSession={failingOpen} />);
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
    first.unmount();

    const empty = new FakeSession({
      description: { next_id: 1, shapes: [] },
      canUndo: true,
      canRedo: true,
    });
    const emptyRender = render(<App openSession={() => empty} />);
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);
    emptyRender.unmount();

    const filled = new FakeSession({
      description: TWO_BOXES,
      canUndo: false,
      canRedo: true,
    });
    render(<App openSession={() => filled} />);
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);
  });

  it("0012-A7: undo answering whole clears the selection and re-renders the picture", () => {
    let label = "before undo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canUndo: true,
      onUndo: () => {
        label = "after undo";
        return "whole";
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toContain("before undo");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(fake.undoCalls).toBe(1);
    expect(pictureText()).toContain("after undo");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0012-A7: redo answering whole clears the selection and re-renders the picture", () => {
    let label = "before redo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canRedo: true,
      onRedo: () => {
        label = "after redo";
        return "whole";
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toContain("before redo");

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));

    expect(fake.redoCalls).toBe(1);
    expect(pictureText()).toContain("after redo");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
