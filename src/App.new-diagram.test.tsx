import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import {
  clickDiagramCell,
  panViewportByWheel,
  readRenderedOffsetPx,
  readRenderedOrigin,
} from "./test/support/stage-hit-test.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function newButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "New" }) as unknown as HTMLButtonElement;
}

function typeText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  return screen.getByTestId("status-selection").textContent ?? "";
}

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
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
        size: { width: 10, height: 3 },
        stroke: "light",
        text: "Login",
      },
    ],
  });
}

function disabled(name: string): boolean {
  return screen.getByRole("button", { name }).hasAttribute("disabled");
}

describe("App new and clear canvas (specs 0026 and 0049)", () => {
  it("0026-A1 0049-A7: File → New is live even without a session and retires the ghost tools and old modal trigger", () => {
    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    render(<App openSession={failingOpen} />);

    const button = newButton();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("title")).toBe("Clear the canvas (undo restores it)");
    expect(button.querySelector('svg[data-icon="new"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: "New diagram" })).toBeNull();
    expect(document.querySelector(".tool-btn-ghost")).toBeNull();
    expect(document.querySelector(".toolbar-section-ghost")).toBeNull();
  });

  it("0049-A8 0026-A2: File → New clears directly in one undoable clear step without a modal and shows Canvas cleared", () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    render(<App openSession={openSampleSession} />);
    const original = typeText();
    clickCell(0, 0);
    expect(selectedText()).toContain("#1 ·");

    fireEvent.click(newButton());

    const clearCalls = performSpy.mock.calls.filter(
      ([command]) => (command as { kind: string }).kind === "clear",
    );
    expect(clearCalls).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(typeText().trim()).toBe("");
    expect(selectedText()).toBe("Empty canvas");
    expect(screen.getByRole("status").textContent).toBe("Canvas cleared");
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: /Center view/i }));
    expect(typeText()).toBe(original);
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(typeText().trim()).toBe("");
  });

  it("0049-A8: File → New on an already-empty canvas is a silent no-op", () => {
    render(<App openSession={openSampleSession} />);
    fireEvent.click(newButton());
    expect(screen.getByRole("status").textContent).toBe("Canvas cleared");
    cleanup();

    render(
      <App openSession={() => new FakeSession({ description: { next_id: 1, shapes: [] } })} />,
    );
    fireEvent.click(newButton());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(typeText().trim()).toBe("");
  });

  it("0026-A2: activating New with no session opens an empty session directly", () => {
    let calls = 0;
    const openSession: OpenSession = (desc) => {
      calls += 1;
      if (calls === 1) {
        throw new Error("startup refused");
      }
      return openSampleSession(desc);
    };
    render(<App openSession={openSession} />);
    expect(screen.getByRole("alert").textContent).toContain("startup refused");

    fireEvent.click(newButton());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(typeText().trim()).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0026-A2 0042-A6: clearing resets camera to (0, 0) and clears selection, alert, hash and history", async () => {
    window.history.replaceState(null, "", "#d=invalid");
    render(<App openSession={openSampleSession} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Invalid shared diagram link");
    clickCell(0, 0);
    expect(selectedText()).toContain("#1 ·");

    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    act(() => {
      panViewportByWheel(viewport, 120, 80);
    });

    fireEvent.click(newButton());

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(typeText().trim()).toBe("");
    expect(selectedText()).toBe("Empty canvas");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.location.hash).toBe("");
    expect(readRenderedOrigin()).toEqual({ x: 0, y: 0 });
    expect(readRenderedOffsetPx()).toEqual({ x: 0, y: 0 });
  });

  it("0026-A2: clearing closes the text editor, clears generation telemetry and cancels the active creation tool", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      ),
    );
    const { container } = render(<App openSession={openSampleSession} />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    const form = container.querySelector("form.prompt-bar");
    fireEvent.submit(form as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Edit text" }));
    expect(screen.getByRole("dialog", { name: "Edit box text" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Connector" }));
    expect(screen.getByRole("button", { name: "Connector" }).getAttribute("aria-pressed")).toBe(
      "true",
    );

    fireEvent.click(newButton());

    expect(typeText().trim()).toBe("");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Edit box text" })).toBeNull();
    expect(screen.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("0026-A3: New no longer opens a modal or makes the app shell inert behind it", () => {
    const twoBoxes: Description = {
      next_id: 3,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 2, at: { x: 8, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    const owners = (window: WindowRect): (number | null)[][] =>
      Array.from({ length: window.height }, (_, row) =>
        Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 1 : null)),
      );
    const fake = new FakeSession({
      description: twoBoxes,
      owners,
      canUndo: true,
      canRedo: true,
      onPerform: (command) =>
        command.kind === "clear" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(selectedText()).toContain("#1 ·");

    fireEvent.click(newButton());

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelector(".studio-shell")?.hasAttribute("inert")).toBe(false);
    expect(fake.commands).toEqual([{ kind: "clear" }]);
    // FakeSession keeps its description, so clearing selection falls back to the shape count.
    expect(selectedText()).toBe("2 shapes");
  });

  it("0026-A4: a throwing empty-session open on New keeps the alert and leaves the canvas empty", () => {
    let calls = 0;
    const openSession: OpenSession = () => {
      calls += 1;
      if (calls === 1) {
        throw new Error("startup refused");
      }
      throw new Error("new open failed for test");
    };
    render(<App openSession={openSession} />);
    fireEvent.click(newButton());

    expect(screen.getByRole("alert").textContent).toContain("new open failed for test");
    expect(screen.queryByTestId("diagram-output")).toBeNull();
  });

  it("0026-A4: a refused empty-session render on New shows the alert and keeps the canvas empty", () => {
    let calls = 0;
    const openSession: OpenSession = () => {
      calls += 1;
      if (calls === 1) {
        throw new Error("startup refused");
      }
      return new FakeSession({
        onRender: () => {
          throw new Error("render refused for test");
        },
      });
    };
    render(<App openSession={openSession} />);
    fireEvent.click(newButton());

    expect(screen.getByRole("alert").textContent).toContain("render refused for test");
    expect(screen.queryByTestId("diagram-output")).toBeNull();
  });
});
