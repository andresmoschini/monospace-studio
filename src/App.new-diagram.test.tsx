import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { COMING_NEXT_TOOLS } from "./workspace/tools.ts";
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

function newDiagramButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "New diagram" }) as unknown as HTMLButtonElement;
}

function typeText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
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

describe("App new empty diagram (spec 0026)", () => {
  it("0026-A1: New diagram is live even without a session and the ghost tool is gone", () => {
    expect(COMING_NEXT_TOOLS.some((tool) => tool.id === "new-diagram")).toBe(false);

    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    render(<App openSession={failingOpen} />);

    const button = newDiagramButton();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("title")).toBe("Start a new empty diagram");
    expect(button.textContent).toContain("✦");
    expect(button.classList.contains("tool-btn-ghost")).toBe(false);
  });

  it("0026-A1: with shapes it opens an accessible confirmation modal and Cancel restores focus without changes", () => {
    render(<App openSession={openSampleSession} />);
    const trigger = newDiagramButton();
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "New empty diagram" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBe("new-diagram-title");
    expect(dialog.textContent).toContain(
      "Replace the current diagram with an empty canvas? This discards the current drawing and its undo history.",
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancel);
    expect(screen.getByRole("button", { name: "Start empty diagram" })).toBeTruthy();

    fireEvent.click(cancel);

    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(typeText()).toContain("Hello");
  });

  it("0026-A1: Escape cancels the modal and restores focus to the trigger", () => {
    render(<App openSession={openSampleSession} />);
    const trigger = newDiagramButton();
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "New empty diagram" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(typeText()).toContain("Hello");
  });

  it("0026-A2: confirming adopts a fresh empty session and clears selection, alert, hash and history", async () => {
    window.history.replaceState(null, "", "#d=invalid");
    const { container } = render(<App openSession={openSampleSession} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Invalid shared diagram link");
    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    viewport.scrollLeft = 120;
    viewport.scrollTop = 80;

    clickCell(0, 0);
    expect(selectedText()).toContain("Selected shape: 1");

    fireEvent.click(newDiagramButton());
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));

    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(typeText().trim()).toBe("");
    expect(typeText()).not.toContain("Hello");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.location.hash).toBe("");
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");

    // An already-empty canvas skips the modal on the next New diagram click.
    fireEvent.click(newDiagramButton());
    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(typeText().trim()).toBe("");

    // Suppress unused container lint by rendering through it.
    expect(container.querySelector("form.prompt-bar")).not.toBeNull();
  });

  it("0026-A2: confirming clears generation telemetry and the text editor/pick mode", async () => {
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

    fireEvent.click(newDiagramButton());
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));

    expect(typeText().trim()).toBe("");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Edit box text" })).toBeNull();
  });

  it("0026-A2: confirming clears connector pick mode", () => {
    render(<App openSession={openSampleSession} />);
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));
    expect(screen.getByRole("status").textContent).toContain("Click source box");

    fireEvent.click(newDiagramButton());
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("0026-A2: activating New diagram with no session opens an empty session directly", () => {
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

    fireEvent.click(newDiagramButton());
    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(typeText().trim()).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0026-A3: the modal owns Escape and blocks canvas shortcuts behind it", () => {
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
        command.kind === "remove" ? { kind: "applied", affected: command.id } : { kind: "noop" },
      onUndo: () => 1,
      onRedo: () => 1,
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(selectedText()).toContain("Selected shape: 1");

    fireEvent.click(newDiagramButton());
    expect(screen.getByRole("dialog", { name: "New empty diagram" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Delete" });
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });

    expect(fake.commands).toEqual([]);
    expect(fake.undoCalls).toBe(0);
    expect(fake.redoCalls).toBe(0);
    expect(screen.queryByRole("dialog", { name: "Edit box text" })).toBeNull();
    expect(selectedText()).toContain("Selected shape: 1");
    expect(screen.getByRole("dialog", { name: "New empty diagram" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(selectedText()).toContain("Selected shape: 1");
  });

  it("0026-A3: Cancel restores focus to the trigger only after the shell is no longer inert", () => {
    render(<App openSession={openSampleSession} />);
    const trigger = newDiagramButton();
    const shell = document.querySelector(".studio-shell");
    trigger.focus();
    fireEvent.click(trigger);
    expect(shell?.hasAttribute("inert")).toBe(true);

    const originalFocus = HTMLElement.prototype.focus.bind(trigger);
    let inertWhenFocused: boolean | null = null;
    const focusSpy = vi.spyOn(trigger, "focus").mockImplementation(() => {
      inertWhenFocused = shell?.hasAttribute("inert") ?? null;
      originalFocus();
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(inertWhenFocused).toBe(false);
    expect(shell?.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it("0026-A3: the modal traps Tab focus and makes the app shell inert behind it", () => {
    render(<App openSession={openSampleSession} />);
    fireEvent.click(newDiagramButton());
    const dialog = screen.getByRole("dialog", { name: "New empty diagram" });
    const shell = document.querySelector(".studio-shell");
    expect(shell?.hasAttribute("inert")).toBe(true);
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const start = screen.getByRole("button", { name: "Start empty diagram" });
    expect(document.activeElement).toBe(cancel);

    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(start);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(start);
    expect(dialog.contains(document.activeElement)).toBe(true);

    const clearButton = screen.getByRole("button", { name: "Clear" });
    expect(clearButton.closest("[inert]")).toBe(shell);
    expect(fireEvent.keyDown(clearButton, { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(clearButton, { key: " " })).toBe(false);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(shell?.hasAttribute("inert")).toBe(false);
  });

  it("0026-A4: a throwing open keeps the previous session, picture and selection and shows the alert", () => {
    let calls = 0;
    const openSession: OpenSession = (desc) => {
      calls += 1;
      if (calls === 1) {
        return openSampleSession(desc);
      }
      throw new Error("new open failed for test");
    };
    render(<App openSession={openSession} />);
    clickCell(0, 0);
    expect(selectedText()).toContain("Selected shape: 1");

    fireEvent.click(newDiagramButton());
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));

    expect(screen.queryByRole("dialog", { name: "New empty diagram" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("new open failed for test");
    expect(typeText()).toContain("Hello");
    expect(selectedText()).toContain("Selected shape: 1");
  });

  it("0026-A4: a refused replacement render keeps the previous session and shows the alert", () => {
    let calls = 0;
    const openSession: OpenSession = (desc) => {
      calls += 1;
      if (calls === 1) {
        return openSampleSession(desc);
      }
      return new FakeSession({
        onRender: () => {
          throw new Error("render refused for test");
        },
      });
    };
    render(<App openSession={openSession} />);
    clickCell(0, 0);

    fireEvent.click(newDiagramButton());
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));

    expect(screen.getByRole("alert").textContent).toContain("render refused for test");
    expect(typeText()).toContain("Hello");
    expect(selectedText()).toContain("Selected shape: 1");
  });
});
