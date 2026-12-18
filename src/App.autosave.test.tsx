import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import { isolateDiagramStorage, DIAGRAM_STORAGE_KEY } from "./test/support/storage-isolation.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import type { Description, WindowRect } from "./session/diagram-session.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stored(): string | null {
  return window.localStorage.getItem(DIAGRAM_STORAGE_KEY);
}

function storedDescription(): Description | null {
  const raw = stored();
  return raw === null ? null : (JSON.parse(raw) as Description);
}

function storedShape(id: number): Description["shapes"][number] | undefined {
  return storedDescription()?.shapes.find((shape) => shape.id === id);
}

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function validCandidate(): string {
  return JSON.stringify({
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
  });
}

function oneBox(): Description {
  return {
    next_id: 2,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    ],
  };
}

function ownersAtOrigin(): (window: WindowRect) => (number | null)[][] {
  return (window) =>
    Array.from({ length: window.height }, (_, row) =>
      Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 1 : null)),
    );
}

describe("App autosave in localStorage (spec 0027)", () => {
  it("0027-A1: persists after recorded mutations, Undo/Redo, Clear and generation applied to a live session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: { model: "test-model", latencyMs: 123, tokensPerSec: 45 },
        }),
      ),
    );
    render(<App openSession={openSampleSession} />);
    expect(stored()).toBeNull();

    // Selection, zoom and grid toggles do not write.
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: /Zoom \(100%\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /Grid & Rulers/i }));
    expect(stored()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 0, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(stored()).not.toBeNull();
    expect(storedDescription()?.shapes).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    // Generation applied to the live session also persists.
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    const form = document.querySelector("form.prompt-bar") as HTMLFormElement;
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(storedDescription()?.shapes).toHaveLength(1);
    expect(storedDescription()?.shapes[0]).toMatchObject({ kind: "box", text: "Login" });
  });

  it("0027-A1 0027-A5: null or throwing mutations do not write and throwing storage never alerts", () => {
    const noop = new FakeSession({
      description: oneBox(),
      owners: ownersAtOrigin(),
      onPerform: () => null,
    });
    const first = render(<App openSession={() => noop} />);
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    expect(stored()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();

    const failing = new FakeSession({
      description: oneBox(),
      owners: ownersAtOrigin(),
      onPerform: () => {
        throw new Error("mutation failed for test");
      },
    });
    const second = render(<App openSession={() => failing} />);
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    expect(stored()).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("mutation failed for test");
    second.unmount();

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    render(<App openSession={openSampleSession} />);
    clickCell(0, 0);
    expect(() => {
      fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    }).not.toThrow();
    expect(screen.queryByRole("alert")).toBeNull();
    setItem.mockRestore();
  });
});
