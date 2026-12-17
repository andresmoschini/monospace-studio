import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DescriptionShape, ShapeInput, WindowRect } from "./session/diagram-session.ts";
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

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function radio(name: string): HTMLInputElement {
  return screen.getByRole("radio", { name }) as unknown as HTMLInputElement;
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

const BOX_ONE: DescriptionShape = {
  kind: "box",
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 6, height: 3 },
  stroke: "light",
  text: "One",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App basic manual creation (spec 0025)", () => {
  it("0025-A1: Add box creates a centered 11x3 Box deterministically, selects it, clears telemetry, and is undoable/redoable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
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
          telemetry: { model: "test-model", latencyMs: 123, tokensPerSec: 45 },
        }),
      ),
    );
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.click(radio("Replace"));
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    performSpy.mockClear();
    const before = pictureText();

    expect(button("Add box").disabled).toBe(false);
    fireEvent.click(button("Add box"));

    const addIndex = performSpy.mock.calls.findIndex(
      ([command]) => (command as { kind: string }).kind === "add",
    );
    expect(addIndex).toBeGreaterThanOrEqual(0);
    const firstBox = (performSpy.mock.calls[addIndex]?.[0] as { kind: "add"; shape: ShapeInput })
      .shape;
    const firstId = performSpy.mock.results[addIndex]?.value as number;
    expect(typeof firstId).toBe("number");
    expect(firstBox).toMatchObject({
      kind: "box",
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    expect("id" in firstBox).toBe(false);
    expect(pictureText()).not.toBe(before);
    expect(selectedText()).toBe(`Selected shape: ${String(firstId)}`);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(button("Undo").disabled).toBe(false);

    fireEvent.click(button("Add box"));
    const secondAddIndex = performSpy.mock.calls.findIndex(
      ([command], index) => index > addIndex && (command as { kind: string }).kind === "add",
    );
    expect(secondAddIndex).toBeGreaterThan(addIndex);
    const secondAddCommand = performSpy.mock.calls[secondAddIndex]?.[0] as {
      kind: "add";
      shape: ShapeInput;
    };
    const secondId = performSpy.mock.results[secondAddIndex]?.value as number;
    expect(secondAddCommand.shape).toEqual(firstBox);
    expect(secondId).toBeGreaterThan(firstId);
    expect(selectedText()).toBe(`Selected shape: ${String(secondId)}`);

    fireEvent.click(button("Undo"));
    expect(selectedText()).toBe("No shape selected");
    fireEvent.click(button("Undo"));
    expect(pictureText()).toBe(before);
    expect(button("Redo").disabled).toBe(false);
    fireEvent.click(button("Redo"));
    expect(pictureText()).toContain("Box");
    expect(selectedText()).toBe(`Selected shape: ${String(firstId)}`);
  });

  it("0025-A1: Add box is disabled when no session is open", () => {
    render(
      <App
        openSession={() => {
          throw new Error("cannot open");
        }}
      />,
    );
    expect(button("Add box").disabled).toBe(true);
  });

  it("0025-A5: a null add is a silent no-op and a thrown add shows an alert without changing picture, selection, or history", () => {
    const noop = new FakeSession({
      description: { next_id: 2, shapes: [BOX_ONE] },
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      onPerform: () => null,
    });
    const first = render(<App openSession={() => noop} />);
    const before = pictureText();
    fireEvent.click(button("Add box"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("No shape selected");
    first.unmount();

    const throwing = new FakeSession({
      description: { next_id: 2, shapes: [BOX_ONE] },
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: false,
      canRedo: false,
      onPerform: () => {
        throw new Error("add refused for test");
      },
    });
    render(<App openSession={() => throwing} />);
    const beforeThrow = pictureText();
    fireEvent.click(button("Add box"));
    expect(screen.getByRole("alert").textContent).toContain("add refused for test");
    expect(pictureText()).toBe(beforeThrow);
    expect(selectedText()).toBe("No shape selected");
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(true);
  });

  it("0025-A1: the draw-shape ghost tool is retired", () => {
    render(<App />);
    expect(screen.queryByRole("button", { name: /Draw Shape/i })).toBeNull();
  });
});
