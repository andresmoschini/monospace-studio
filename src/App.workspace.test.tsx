import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { openWasmSession } from "./session/wasm-session.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { drawing } from "./drawing.ts";
import { formatDiagramAsMarkdown, renderCompleteDiagramText } from "./canvas/complete-text.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("App editor workspace", () => {
  it("toggles the roadmap drawer from the top bar and close button", () => {
    render(<App openSession={openSampleSession} />);

    expect(screen.getByTestId("roadmap")).toBeTruthy();

    const closeButton = screen.getByRole("button", { name: "Close roadmap" });
    fireEvent.click(closeButton);
    expect(screen.queryByTestId("roadmap")).toBeNull();

    const toggleButton = screen.getByRole("button", { name: /Roadmap/i });
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggleButton);

    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
  });

  it("0042-A4: supports discrete zoom controls, Center view, and grid controls while keeping ghost tools planned", () => {
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByRole("button", { name: /Hand \/ Pan/i })).toBeNull();

    expect(screen.getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: "Reset zoom (115%)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset zoom (115%)" }));
    expect(screen.getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Center view/i })).toBeTruthy();

    const gridButton = screen.getByRole("button", { name: /Grid & Rulers/i });
    expect(gridButton.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(gridButton);
    expect(gridButton.getAttribute("aria-pressed")).toBe("false");

    // The AI prompt tool is live now, not a ghost preview.
    expect(screen.getByLabelText(/Describe a diagram/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /AI Prompt Generator/i })).toBeNull();
  });

  it("0009-A9: copies the complete diagram over its footprint as plain text and clarifies the studio share action", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<App openSession={openSampleSession} />);

    const copyButton = screen.getByRole("button", { name: /Copy as Markdown/i });
    fireEvent.click(copyButton);

    const session = openWasmSession(drawing);
    let expectedText: string;
    try {
      expectedText = renderCompleteDiagramText(session);
    } finally {
      session.free();
    }
    expect(writeText).toHaveBeenCalledWith(formatDiagramAsMarkdown(expectedText));
    expect(expectedText).toContain("Hello");
    expect(writeText.mock.calls[0]?.[0]).not.toBe(
      screen.getByTestId("diagram-output").textContent ?? "",
    );
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });

  it("makes the scrollable canvas viewport keyboard focusable", () => {
    render(<App openSession={openSampleSession} />);

    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    expect(viewport.tabIndex).toBe(0);
    viewport.focus();
    expect(document.activeElement).toBe(viewport);
  });

  it("links the Merry Shipmas badge and the monospace project reference", () => {
    render(<App openSession={openSampleSession} />);

    const shipmasLink = screen.getByRole("link", { name: "Merry Shipmas '26" });
    expect(shipmasLink.getAttribute("href")).toBe("https://merryshipmas.com/");

    const projectLink = screen.getByRole("link", { name: "monospace project" });
    expect(projectLink.getAttribute("href")).toBe("https://github.com/andresmoschini/monospace");
  });

  it("shows a linked Merry Shipmas '26 badge at the top of README.md", () => {
    const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
    const badgeLine =
      readme.split("\n").find((line) => line.startsWith("[![Merry Shipmas '26](")) ?? "";
    expect(badgeLine).toContain("](https://merryshipmas.com/)");
  });
});
