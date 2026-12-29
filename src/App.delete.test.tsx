import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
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

function deleteButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Delete" }) as unknown as HTMLButtonElement;
}

function installAnimationFrame(): () => void {
  const callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    callbacks.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    callbacks.delete(id);
  });
  return () => {
    const pending = Array.from(callbacks.values());
    callbacks.clear();
    act(() => {
      for (const callback of pending) {
        callback(0);
      }
    });
  };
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
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).toBe(deleted);
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(false);
  });

  it("0019-A2: deleting the last shape disables Clear, Undo re-enables it, and Redo disables it again", () => {
    render(<App openSession={() => openWasmSession(ONE_BOX)} />);
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(false);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(deleteButton());
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByRole("button", { name: "Clear" }).hasAttribute("disabled")).toBe(true);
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

  it("0019-A4: a recorded deletion preserves a non-zero viewport window origin and scroll", () => {
    const flushFrames = installAnimationFrame();
    const fake = new FakeSession({
      description: TWO_BOXES,
      footprint: { min: { x: 0, y: 0 }, max: { x: 300, y: 150 } },
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "remove" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    const { container } = render(<App openSession={() => fake} />);
    const viewport = container.querySelector("main.canvas-viewport");
    if (!(viewport instanceof HTMLElement)) {
      throw new Error("canvas viewport not found");
    }
    viewport.scrollLeft = 100;
    viewport.scrollTop = 90;
    fireEvent.scroll(viewport);
    flushFrames();

    clickCell(0, 0);
    const beforeWindow = fake.renderCalls[fake.renderCalls.length - 1];
    expect(beforeWindow).toBeDefined();
    expect((beforeWindow?.x ?? 0) > 0 && (beforeWindow?.y ?? 0) > 0).toBe(true);
    const beforeScrollLeft = viewport.scrollLeft;
    const beforeScrollTop = viewport.scrollTop;
    expect(beforeScrollLeft).toBeGreaterThan(0);
    expect(beforeScrollTop).toBeGreaterThan(0);

    fireEvent.click(deleteButton());

    const afterWindow = fake.renderCalls[fake.renderCalls.length - 1];
    expect(afterWindow).toBeDefined();
    expect(afterWindow?.x).toBe(beforeWindow?.x);
    expect(afterWindow?.y).toBe(beforeWindow?.y);
    expect(viewport.scrollLeft).toBe(beforeScrollLeft);
    expect(viewport.scrollTop).toBe(beforeScrollTop);
  });

  it("0019-A1: the delete-shape ghost tool is retired", () => {
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByRole("button", { name: /Delete shape/i })).toBeNull();
  });
});
