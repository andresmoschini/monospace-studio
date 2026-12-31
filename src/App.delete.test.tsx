import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import {
  clickDiagramCell,
  panViewportByWheel,
  readRenderedOffsetPx,
  readRenderedOrigin,
} from "./test/support/stage-hit-test.ts";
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

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function deleteButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Delete" }) as unknown as HTMLButtonElement;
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

const ONE_BOX: Description = {
  next_id: 2,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

const TWO_BOXES: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 8, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

function successResponse(): Response {
  return new Response(
    JSON.stringify({
      candidate: JSON.stringify({
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 16, height: 3 },
            stroke: "light",
            text: "Login",
          },
        ],
      }),
      telemetry: {
        model: "test-model",
        latencyMs: 123,
        tokensPerSec: 45,
        profile: "luna-medium",
        effort: "medium",
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

describe("App delete selected shape (spec 0019)", () => {
  it("0019-A1: Delete is disabled without an active session or selection and removes the selected shape", () => {
    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    const first = render(<App openSession={failingOpen} />);
    expect(deleteButton().disabled).toBe(true);
    first.unmount();

    render(<App openSession={openSampleSession} />);
    expect(deleteButton().disabled).toBe(true);
    const original = pictureText();
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(deleteButton().disabled).toBe(false);

    fireEvent.click(deleteButton());

    expect(pictureText()).not.toBe(original);
    expect(selectedText()).toBe("No shape selected");
    expect(deleteButton().disabled).toBe(true);
  });

  it("0019-A2: Undo restores the deleted shape with selection and Redo removes it again", () => {
    render(<App openSession={openSampleSession} />);
    clickCell(0, 0);
    const original = pictureText();

    fireEvent.click(deleteButton());
    const deleted = pictureText();
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).toBe(original);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).toBe(deleted);
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("0019-A2: deleting the last shape empties the status summary, Undo restores it, and Redo empties it again", () => {
    render(<App openSession={() => openWasmSession(ONE_BOX)} />);
    expect(screen.getByTestId("status-selection").textContent).toBe("1 shape");

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(deleteButton());
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByTestId("status-selection").textContent).toBe("Empty canvas");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByTestId("status-selection").textContent).toBe("Empty canvas");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0019-A3: a null remove is a silent no-op", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      onPerform: () => ({ kind: "noop" }),
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const before = pictureText();
    const rendersBefore = fake.renderCalls.length;

    fireEvent.click(deleteButton());

    expect(fake.commands).toEqual([{ kind: "remove", id: 1 }]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toBe(before);
    expect(fake.renderCalls).toHaveLength(rendersBefore);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0019-A3: a throwing remove shows an alert and leaves picture, selection and availability unchanged", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
      onPerform: () => {
        throw new Error("remove refused for test");
      },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const before = pictureText();

    fireEvent.click(deleteButton());

    expect(screen.getByRole("alert").textContent).toContain("remove refused for test");
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0019-A4: a recorded deletion clears the telemetry badge", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse()));
    render(<App openSession={openSampleSession} />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    clickCell(0, 0);
    expect(selectedText()).not.toBe("No shape selected");
    fireEvent.click(deleteButton());

    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });

  it("0019-A4 0042-A7: a recorded deletion preserves a non-zero camera pan and window origin", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      footprint: { min: { x: 0, y: 0 }, max: { x: 300, y: 150 } },
      owners: (window) =>
        Array.from({ length: window.height }, (_, localRow) =>
          Array.from({ length: window.width }, (_, localColumn) =>
            window.y + localRow === 10 && window.x + localColumn === 15 ? 1 : null,
          ),
        ),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "remove" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    const { container } = render(<App openSession={() => fake} />);
    const viewport = container.querySelector("main.canvas-viewport");
    if (!(viewport instanceof HTMLElement)) {
      throw new Error("canvas viewport not found");
    }
    act(() => {
      panViewportByWheel(viewport, 100, 90);
    });

    clickCell(10, 15);
    const beforeOrigin = readRenderedOrigin();
    const beforeOffset = readRenderedOffsetPx();
    expect(beforeOrigin.x).toBeGreaterThan(0);
    expect(beforeOrigin.y).toBeGreaterThan(0);

    fireEvent.click(deleteButton());

    expect(readRenderedOrigin()).toEqual(beforeOrigin);
    expect(readRenderedOffsetPx()).toEqual(beforeOffset);
  });

  it("0019-A1: the delete-shape ghost tool is retired", () => {
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByRole("button", { name: /Delete shape/i })).toBeNull();
  });
});
