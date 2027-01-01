import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { openWasmSession } from "./session/wasm-session.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { clickDiagramCell } from "./test/support/stage-hit-test.ts";
import { drawing } from "./drawing.ts";
import { formatDiagramAsMarkdown, renderCompleteDiagramText } from "./canvas/complete-text.ts";
import { openAiModal } from "./test/support/ai-modal.ts";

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
  it("0049-A6: toggles the About panel from its close control and floating reopen tab", () => {
    render(<App openSession={openSampleSession} />);

    expect(screen.getByTestId("about-drawer").hasAttribute("inert")).toBe(false);

    const closeButton = screen.getByRole("button", { name: "Close About panel" });
    fireEvent.click(closeButton);
    expect(screen.getByTestId("about-drawer").hasAttribute("inert")).toBe(true);

    const toggleButton = screen.getByRole("button", { name: "About ◂" });
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggleButton);

    expect(screen.getByTestId("about-drawer").hasAttribute("inert")).toBe(false);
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
    openAiModal();
    expect(screen.getByLabelText(/Describe a diagram/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /AI Prompt Generator/i })).toBeNull();
  });

  it("0049-A3: StatusBar shows active tool, selection summary, dimensions, and CameraControls without engine jargon", () => {
    render(<App openSession={openSampleSession} />);
    const status = screen.getByRole("contentinfo");

    expect(within(status).getByTestId("status-tool").textContent).toBe("Select [V]");
    expect(within(status).getByTestId("status-selection").textContent).toBe("27 shapes");
    expect(within(status).getByTestId("canvas-dimensions").textContent).toMatch(/^\d+ × \d+$/);
    expect(within(status).getByRole("button", { name: "Zoom out" })).toBeTruthy();
    expect(within(status).getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();
    expect(within(status).getByRole("button", { name: "Zoom in" })).toBeTruthy();
    expect(within(status).getByRole("button", { name: /Center view/i })).toBeTruthy();
    expect(within(status).getByRole("button", { name: /Grid & Rulers/i })).toBeTruthy();

    const statusText = status.textContent ?? "";
    expect(statusText).not.toContain("Owners tracked");
    expect(statusText).not.toContain("Engine: monospace-wasm");
    expect(statusText).not.toContain("github.com");
    expect(statusText).not.toMatch(/\(\d+,\s*\d+\)/);

    const creationTools = screen.getByRole("group", { name: "Creation tools" });
    fireEvent.click(within(creationTools).getByRole("button", { name: "Box" }));
    expect(within(status).getByTestId("status-tool").textContent).toBe("Box [B]");

    fireEvent.click(within(creationTools).getByRole("button", { name: "Select" }));
    clickDiagramCell(0, 0);
    expect(within(status).getByTestId("status-selection").textContent).toBe("#1 · Box · 4×3");
  });

  it("0049-A4: removes Canvas from Toolbar and places Copy as Markdown under File with camera controls in StatusBar", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });

    expect(within(toolbar).queryByText("Canvas")).toBeNull();
    const copyButton = within(toolbar).getByRole("button", { name: /Copy as Markdown/i });
    const fileSection = copyButton.closest(".toolbar-section");
    expect(fileSection).not.toBeNull();
    expect(within(fileSection as HTMLElement).getByText("File")).toBeTruthy();

    const status = screen.getByRole("contentinfo");
    expect(within(status).getByRole("button", { name: "Zoom out" })).toBeTruthy();
    expect(within(status).getByRole("button", { name: "Zoom in" })).toBeTruthy();
    expect(within(status).getByRole("button", { name: /Center view/i })).toBeTruthy();
    expect(within(status).getByRole("button", { name: /Grid & Rulers/i })).toBeTruthy();

    const mobile = readFileSync(join(process.cwd(), "src/styles/responsive.css"), "utf8");
    expect(mobile).toContain("flex-wrap: nowrap;");
    expect(mobile).toContain("overflow-x: auto;");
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

  it("0049-A5: removes TopBar, renders the brand in Toolbar, and moves Share under File", () => {
    render(<App openSession={openSampleSession} />);

    expect(document.querySelector(".top-bar")).toBeNull();
    expect(screen.queryByText(/Merry Shipmas/)).toBeNull();
    expect(screen.queryByText(/WASM (Live|Error)/)).toBeNull();

    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });
    const brandHeading = within(toolbar).getByRole("heading", { name: "Monospace Studio" });
    const brandHeader = brandHeading.closest(".toolbar-brand");
    expect(brandHeader).not.toBeNull();
    expect(brandHeader?.textContent).toContain("┌┐");

    const shareButton = within(toolbar).getByRole("button", { name: "Share" });
    const fileSection = shareButton.closest(".toolbar-section");
    expect(fileSection).not.toBeNull();
    expect(within(fileSection as HTMLElement).getByText("File")).toBeTruthy();

    const base = readFileSync(join(process.cwd(), "src/styles/base.css"), "utf8");
    expect(base).toContain("grid-template-rows: minmax(0, 1fr) 30px;");
    const mobile = readFileSync(join(process.cwd(), "src/styles/responsive.css"), "utf8");
    expect(mobile).toContain("grid-template-rows: minmax(0, 1fr) 28px;");
  });

  it("0051-A5: groups File into four rows and Tools into a 2x2 grid with accessible names", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });
    const fileSection = within(toolbar).getByText("File").closest(".toolbar-section");
    expect(fileSection).not.toBeNull();
    const rows = Array.from((fileSection as HTMLElement).querySelectorAll(":scope > .toolbar-row"));
    expect(rows).toHaveLength(4);
    const rowLabels = rows.map((row) =>
      Array.from(row.querySelectorAll("button")).map((button) =>
        (button.querySelector(".tool-label")?.textContent ?? "").trim(),
      ),
    );
    expect(rowLabels).toEqual([
      ["New from AI"],
      ["New", "Open"],
      ["Save", "Share"],
      ["Export .txt", "Copy MD"],
    ]);

    const exportButton = within(fileSection as HTMLElement).getByRole("button", {
      name: "Export as text",
    });
    expect(exportButton.textContent).toBe("Export .txt");
    expect(exportButton.getAttribute("title")).toContain("plain text");
    const copyButton = within(fileSection as HTMLElement).getByRole("button", {
      name: "Copy as Markdown",
    });
    expect(copyButton.textContent).toBe("Copy MD");
    expect(copyButton.getAttribute("title")).toContain("Markdown");

    const tools = within(toolbar).getByRole("group", { name: "Creation tools" });
    expect(tools.classList.contains("tool-palette-grid")).toBe(true);
    expect(
      Array.from(tools.querySelectorAll(".tool-label")).map((label) => label.textContent),
    ).toEqual(["Select", "Box", "Line", "Connector"]);

    const css = readFileSync(join(process.cwd(), "src/styles", "toolbar.css"), "utf8");
    expect(css).toMatch(/\.tool-palette-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2/u);
    const mobile = readFileSync(join(process.cwd(), "src/styles", "responsive.css"), "utf8");
    expect(mobile).toMatch(/\.toolbar-row\s*\{[^}]*display:\s*flex/u);
  });

  it("0051-A6: applies the golden sparkles accent to AI controls without recoloring the SVG", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });
    const newFromAi = within(toolbar).getByRole("button", { name: "New from AI" });
    const toolbarSparkle = newFromAi.querySelector('svg.ai-sparkles-icon[data-icon="sparkles"]');
    expect(toolbarSparkle).not.toBeNull();
    expect(toolbarSparkle?.getAttribute("stroke")).toBe("currentColor");
    expect(toolbarSparkle?.getAttribute("fill")).toBe("none");

    const pill = screen.getByTestId("ai-floating-pill");
    expect(pill.querySelector('svg.ai-sparkles-icon[data-icon="sparkles"]')).not.toBeNull();

    const modal = openAiModal();
    expect(modal.querySelector('svg.ai-sparkles-icon[data-icon="sparkles"]')).not.toBeNull();

    const promptCss = readFileSync(join(process.cwd(), "src/styles", "prompt.css"), "utf8");
    expect(promptCss).toMatch(/\.ai-sparkles-icon\s*\{[^}]*color:\s*#fbbf24/u);
  });

  it("0051-A7: applies balanced chrome brightness and a decorative emerald status dot", () => {
    render(<App openSession={openSampleSession} />);
    expect(document.querySelector(".brand-mark")).not.toBeNull();
    const statusBar = document.querySelector(".status-bar");
    expect(statusBar).not.toBeNull();
    const dot = (statusBar as Element).querySelector(".status-live-dot");
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    expect(dot?.textContent).toBe("");
    expect((statusBar as Element).textContent).not.toContain("WASM Live");
    expect((statusBar as Element).textContent).not.toContain("github.com");

    const toolbarCss = readFileSync(join(process.cwd(), "src/styles", "toolbar.css"), "utf8");
    expect(toolbarCss).toContain("box-shadow: 0 0 12px rgba(56, 189, 248, 0.18);");
    expect(toolbarCss).toMatch(/\.tool-btn\.is-active\s*\{[^}]*rgba\(56, 189, 248, 0\.7\)/u);
    const aboutCss = readFileSync(join(process.cwd(), "src/styles", "about.css"), "utf8");
    expect(aboutCss).toMatch(/\.about-reopen-tab\s*\{[\s\S]*?linear-gradient/u);
    const promptCss = readFileSync(join(process.cwd(), "src/styles", "prompt.css"), "utf8");
    expect(promptCss).toMatch(/\.ai-floating-pill\s*\{[\s\S]*?linear-gradient/u);
    const statusCss = readFileSync(join(process.cwd(), "src/styles", "status-bar.css"), "utf8");
    expect(statusCss).toMatch(/\.status-live-dot\s*\{[^}]*width:\s*6px/u);
  });

  it("0052-A1: left-aligns sidebar icon-label buttons and keeps Order icon-only buttons centered", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });

    const newFromAi = within(toolbar).getByRole("button", { name: "New from AI" });
    expect(newFromAi.querySelector(".tool-label")?.textContent).toBe("New from AI");
    const creationTools = within(toolbar).getByRole("group", { name: "Creation tools" });
    expect(creationTools.querySelectorAll(".tool-btn").length).toBe(4);
    const orderRow = toolbar.querySelector(".toolbar-row-order");
    expect(orderRow).not.toBeNull();
    const orderButtons = Array.from((orderRow as HTMLElement).querySelectorAll(".tool-btn"));
    expect(orderButtons).toHaveLength(4);
    expect(orderButtons.every((button) => button.querySelector(".tool-label") === null)).toBe(true);

    const css = readFileSync(join(process.cwd(), "src/styles", "toolbar.css"), "utf8");
    expect(css).toMatch(
      /\.toolbar-row \.tool-btn\s*\{[^}]*justify-content:\s*flex-start;[^}]*text-align:\s*left;/u,
    );
    expect(css).toMatch(
      /\.tool-palette-grid \.tool-btn\s*\{[^}]*justify-content:\s*flex-start;[^}]*text-align:\s*left;/u,
    );
    expect(css).toMatch(/\.tool-palette-grid \.tool-label\s*\{[^}]*flex:\s*0 1 auto;/u);
    expect(css).toMatch(
      /\.toolbar-row-order \.tool-btn\s*\{[^}]*justify-content:\s*center;[^}]*text-align:\s*center;/u,
    );
  });

  it("0052-A2: separates toolbar sections with a CSS-only desktop divider cleared on mobile", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });
    expect(toolbar.querySelectorAll("hr")).toHaveLength(0);
    expect(toolbar.querySelectorAll(".toolbar-section + .toolbar-section").length).toBeGreaterThan(
      0,
    );

    const css = readFileSync(join(process.cwd(), "src/styles", "toolbar.css"), "utf8");
    expect(css).toMatch(
      /\.toolbar-section \+ \.toolbar-section\s*\{[^}]*border-top:\s*1px solid rgba\(48, 57, 77, 0\.45\);[^}]*padding-top:\s*0\.6rem;/u,
    );
    const mobile = readFileSync(join(process.cwd(), "src/styles", "responsive.css"), "utf8");
    expect(mobile).toMatch(
      /@media \(max-width: 767px\)[\s\S]*\.toolbar-section \+ \.toolbar-section\s*\{[^}]*border-top:\s*0;[^}]*padding-top:\s*0;/u,
    );
  });

  it("0052-A3: sharpens enabled-only hover, focus-visible, and click-down feedback across toolbar buttons", () => {
    const css = readFileSync(join(process.cwd(), "src/styles", "toolbar.css"), "utf8");
    expect(css).toMatch(
      /\.tool-btn:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)\s*\{[^}]*background:\s*var\(--bg-surface-hover\);[^}]*border-color:\s*var\(--border-strong\);[^}]*color:\s*#f0f6fc;/u,
    );
    expect(css).toMatch(
      /\.tool-btn-ai:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)\s*\{[^}]*linear-gradient\(135deg, rgba\(56, 189, 248, 0\.24\), rgba\(129, 140, 248, 0\.24\)\)/u,
    );
    expect(css).toMatch(
      /\.tool-btn\.is-active:hover:not\(:disabled\):not\(\[aria-disabled="true"\]\)\s*\{[^}]*background:\s*var\(--accent-sky-soft\);/u,
    );
    expect(css).toMatch(
      /\.tool-btn:focus-visible\s*\{[^}]*outline:\s*2px solid rgba\(56, 189, 248, 0\.55\);/u,
    );
    for (const selector of [
      '\\.tool-btn:active:not\\(:disabled\\):not\\(\\[aria-disabled="true"\\]\\)',
      '\\.tool-btn-ai:active:not\\(:disabled\\):not\\(\\[aria-disabled="true"\\]\\)',
      "\\.zoom-step-btn:active:not\\(:disabled\\)",
      "\\.zoom-reset-btn:active:not\\(:disabled\\)",
      "\\.connector-button:active:not\\(:disabled\\)",
    ]) {
      expect(css).toMatch(
        new RegExp(`${selector}\\s*[^{}]*\\{[^}]*transform:\\s*translateY\\(1px\\);`, "u"),
      );
    }
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?transform:\s*none;/u);

    const baseActive = css.match(/\.tool-btn\.is-active\s*\{[^}]*\}/u)?.[0] ?? "";
    expect(baseActive).toContain("rgba(56, 189, 248, 0.7)");
    expect(css).toContain("box-shadow: 0 0 12px rgba(56, 189, 248, 0.18);");
    expect(css).toMatch(/\.tool-btn:disabled,\s*\n\.tool-btn\[aria-disabled="true"\]\s*\{/u);
  });
});
