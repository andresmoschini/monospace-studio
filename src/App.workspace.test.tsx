import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";

afterEach(() => {
  cleanup();
});

describe("App editor workspace", () => {
  it("toggles the roadmap drawer from the top bar and close button", () => {
    render(<App />);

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

  it("supports zoom and grid controls while keeping ghost tools planned", () => {
    render(<App />);

    expect(screen.queryByRole("button", { name: /Hand \/ Pan/i })).toBeNull();

    const zoomButton = screen.getByRole("button", { name: /Zoom \(100%\)/i });
    fireEvent.click(zoomButton);
    expect(screen.getByRole("button", { name: /Zoom \(125%\)/i })).toBeTruthy();

    const gridButton = screen.getByRole("button", { name: /Grid & Rulers/i });
    expect(gridButton.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(gridButton);
    expect(gridButton.getAttribute("aria-pressed")).toBe("false");

    // The AI prompt tool is live now, not a ghost preview.
    expect(screen.getByLabelText(/Describe a diagram/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /AI Prompt Generator/i })).toBeNull();
  });

  it("copies the rendered diagram as plain text and clarifies the studio share action", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<App />);

    const copyButton = screen.getByRole("button", { name: /Copy diagram as text/i });
    fireEvent.click(copyButton);

    const expectedText = screen.getByTestId("diagram-output").textContent ?? "";
    expect(writeText).toHaveBeenCalledWith(expectedText);
    expect(screen.getByRole("button", { name: "Share studio" })).toBeTruthy();
  });

  it("links the Merry Shipmas badge and the monospace project reference", () => {
    render(<App />);

    const shipmasLink = screen.getByRole("link", { name: "Merry Shipmas '26" });
    expect(shipmasLink.getAttribute("href")).toBe("https://merryshipmas.com/");

    const projectLink = screen.getByRole("link", { name: "monospace project" });
    expect(projectLink.getAttribute("href")).toBe("https://github.com/andresmoschini/monospace");
  });
});
