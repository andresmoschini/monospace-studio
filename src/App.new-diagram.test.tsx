import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import { COMING_NEXT_TOOLS } from "./workspace/tools.ts";
import type { OpenSession } from "./session/diagram-session.ts";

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
});
