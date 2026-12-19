import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { windowSizeFor } from "./canvas/geometry.ts";
import { rulerYWidthFor } from "./canvas/rulers.ts";

const CHAR_WIDTH = 16 * 0.6;
const LINE_HEIGHT = 16 * 1.15;
const PROVISIONAL_WINDOW = windowSizeFor({
  viewportWidth: 1000,
  viewportHeight: 600,
  charWidth: CHAR_WIDTH,
  lineHeight: LINE_HEIGHT,
  paddingX: 0,
  paddingY: 0,
  rulerWidth: 0,
  rulerHeight: 0,
});
const EXPECTED_WINDOW = windowSizeFor({
  viewportWidth: 1000,
  viewportHeight: 600,
  charWidth: CHAR_WIDTH,
  lineHeight: LINE_HEIGHT,
  paddingX: 0,
  paddingY: 0,
  rulerWidth: rulerYWidthFor(Math.max(PROVISIONAL_WINDOW.height, 29), CHAR_WIDTH, 16),
  rulerHeight: 0,
});

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

// Cleanup is manual because Vitest globals are off, as in App.test.tsx.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const STAGES = ["core", "CLI", "terminal editor", "WebAssembly", "web app"] as const;

function expectStagesInOrder(text: string): void {
  let previous = -1;
  for (const stage of STAGES) {
    const at = text.indexOf(stage);
    expect(at, `stage ${stage} should be named`).toBeGreaterThan(previous);
    previous = at;
  }
}

describe("App roadmap", () => {
  it("0004-A1: renders an English roadmap with Now, Next and Later horizons", () => {
    render(<App openSession={openSampleSession} />);

    const roadmap = screen.getByTestId("roadmap");
    expect(screen.getByRole("heading", { name: "Roadmap" })).toBeTruthy();

    for (const horizon of ["Now", "Next", "Later"] as const) {
      expect(within(roadmap).getByRole("heading", { name: horizon })).toBeTruthy();
    }
    for (const horizonTestId of ["roadmap-now", "roadmap-next", "roadmap-later"] as const) {
      const horizon = screen.getByTestId(horizonTestId);
      expect(horizon.querySelectorAll("li").length).toBeGreaterThanOrEqual(1);
    }

    const indexHtml = readFileSync(join(process.cwd(), "index.html"), "utf8");
    expect(indexHtml).toContain('<html lang="en">');
    expect(indexHtml).not.toContain('<html lang="es">');
  });

  it("0004-A2: names the monospace stages in order and links to its repository", () => {
    render(<App openSession={openSampleSession} />);

    const roadmap = screen.getByTestId("roadmap");
    expectStagesInOrder(roadmap.textContent ?? "");
    expect(roadmap.textContent ?? "").toContain("Monospace Studio is the beginning of this stage");

    const link = screen.getByRole("link", { name: /monospace repository on GitHub/i });
    expect(link.getAttribute("href")).toBe("https://github.com/andresmoschini/monospace");
  });

  it("0004-A3: names the planned milestones under Next without claiming they work now", () => {
    render(<App openSession={openSampleSession} />);

    const now = screen.getByTestId("roadmap-now");
    const next = screen.getByTestId("roadmap-next");

    expect(now.textContent).toContain("Rendering and editing diagrams in the browser");
    expect(now.textContent).toContain(
      "Starting a new empty diagram with automatic browser autosave and draft recovery",
    );
    expect(now.textContent).toContain(
      "Generating and iteratively editing diagrams from a written prompt",
    );
    expect(now.textContent).toContain("Modify, Add, and Replace modes");
    expect(now.textContent).toContain("starter prompt chips");
    expect(now.textContent).toContain(
      "Choosing a server-enforced generation profile (Luna · medium, Luna · low, Mini · low)",
    );
    expect(now.textContent).toContain("showing profile and effort in telemetry");
    expect(now.textContent).toContain("Undo and redo a generation or edit");
    expect(now.textContent).toContain("Clear the canvas (undo restores it)");
    expect(now.textContent).toContain(
      "Selecting, moving, adding boxes and connectors, duplicating, editing box text, and deleting shapes directly on the canvas",
    );
    expect(now.textContent).toContain("undo and redo");
    expect(now.textContent).toContain("Changing the selected shape's stroke from the toolbar");
    expect(now.textContent).toContain(
      "Editing a selected connector's endpoint anchors, exit directions, terminal tips, custom glyph and swapped ends",
    );
    expect(now.textContent).toContain(
      "Essential keyboard shortcuts (Arrow move, Enter edit text, Delete/Backspace, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape)",
    );
    expect(now.textContent).toContain("Highlight the selection on the canvas");
    expect(now.textContent).toContain(
      "Negative-coordinate rendering and scrolling, with minimal auto-scroll after an accepted generation",
    );
    expect(now.textContent).toContain("Copy diagrams as Markdown fenced code blocks");
    expect(now.textContent).toContain("share diagram links via compressed URL hashes");
    expect(now.textContent).toContain("Opening and saving JSON and plain-text files");

    expect(next.textContent).toContain("not yet available");
    expect(next.textContent).not.toContain("Prompt-based diagram generation");
    expect(next.textContent).not.toContain("Opening and saving JSON and plain-text files");
    expect(next.textContent).not.toContain("Interactive editing");
    expect(next.textContent).not.toContain("Start a new empty diagram");
    expect(next.textContent).not.toContain("Delete the selected shape");
    expect(next.textContent).not.toContain("Edit the selected shape's text");
    expect(next.textContent).not.toContain("Change the selected shape's stroke");
    expect(next.textContent).toContain("Drag shapes to move them (#39)");
    expect(next.textContent).toContain("Drag shapes to resize them (#40)");
    expect(next.textContent).not.toContain("Undo and redo a generation");

    const later = screen.getByTestId("roadmap-later").textContent;
    expect(later).not.toContain("Highlight the selection on the canvas");
    expect(later).not.toContain("Drag shapes to move them");
    expect(later).not.toContain("Drag shapes to resize them");
    expect(later).not.toContain("Undo and redo a generation");
    expect(later).not.toContain("Clear the canvas (undo restores it)");
    expect(later).not.toContain("Modify, Add, and Replace");
    expect(later).toContain(
      "Remaining editing commands (#41): z-order, rotate line, reset/move endpoint, and more",
    );
    expect(later).toContain("Keyboard parity with the terminal editor");
    expect(later).toContain("Latency measurement improvements (#21)");
    expect(later).not.toContain("Richer shape editing controls");
  });

  it("0004-A4: keeps the initial rendered diagram first with the same rendered text", () => {
    render(<App openSession={openSampleSession} />);

    const output = screen.getByTestId("diagram-output");
    const text = output.textContent ?? "";
    const rows = text.split("\n");

    expect(rows).toHaveLength(EXPECTED_WINDOW.height + 1);
    expect(rows[0]).toHaveLength(EXPECTED_WINDOW.width);
    expect(text).toContain("Hello");
    expect(text).toContain("World!");

    const roadmap = screen.getByTestId("roadmap");
    expect(output.compareDocumentPosition(roadmap) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("0004-A5: README.md names the stages, links to GitHub and summarizes the horizons", () => {
    const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
    const roadmapStart = readme.indexOf("## Roadmap");
    const runItStart = readme.indexOf("## Run it");
    expect(roadmapStart).toBeGreaterThanOrEqual(0);
    expect(runItStart).toBeGreaterThan(roadmapStart);
    const roadmapSection = readme.slice(roadmapStart, runItStart);

    expectStagesInOrder(roadmapSection);
    expect(roadmapSection).toContain("Monospace Studio is the beginning of this stage");
    expect(roadmapSection).toContain("https://github.com/andresmoschini/monospace");

    // Each horizon is checked inside its own subsection, as in 0004-A3 for the page: an
    // unimplemented item moved under "### Now" would fail here instead of passing silently
    // against the whole roadmap section.
    const nowStart = roadmapSection.indexOf("### Now");
    const nextStart = roadmapSection.indexOf("### Next");
    const laterStart = roadmapSection.indexOf("### Later");
    expect(nowStart).toBeGreaterThanOrEqual(0);
    expect(nextStart).toBeGreaterThan(nowStart);
    expect(laterStart).toBeGreaterThan(nextStart);

    const nowSection = roadmapSection.slice(nowStart, nextStart);
    const nextSection = roadmapSection.slice(nextStart, laterStart);
    const laterSection = roadmapSection.slice(laterStart);

    const nowNormalized = nowSection.replace(/\s+/g, " ");
    expect(nowSection).toContain("Rendering and editing diagrams in the browser");
    expect(nowNormalized).toContain(
      "Starting a new empty diagram with automatic browser autosave and draft recovery",
    );
    expect(nowSection).toContain(
      "Generating and iteratively editing diagrams from a written prompt",
    );
    expect(nowSection).toContain("Modify, Add, and Replace modes");
    expect(nowSection).toContain("starter prompt chips");
    expect(nowSection).toContain("Undo and redo a generation or edit");
    expect(nowSection).toContain("Clear the canvas (undo restores it)");
    expect(nowSection).toContain(
      "Interactive editing: select, move, add boxes and connectors, duplicate, edit box text, and delete",
    );
    expect(nowNormalized).toContain(
      "Choosing a server-enforced generation profile (Luna · medium, Luna · low, Mini · low) and showing profile and effort in telemetry",
    );
    expect(nowSection).toContain("Changing the selected shape's stroke from the toolbar");
    expect(nowNormalized).toContain(
      "Editing a selected connector's endpoint anchors, exit directions, terminal tips, custom glyph and swapped ends",
    );
    expect(nowNormalized).toContain(
      "Essential keyboard shortcuts (Arrow move, Enter edit text, Delete/Backspace, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape)",
    );
    expect(nowSection).toContain("Highlight the selection on the canvas");
    expect(nowNormalized).toContain(
      "Negative-coordinate rendering and scrolling, with minimal auto-scroll after an accepted generation",
    );
    expect(nowSection).toContain("Copy diagrams as Markdown fenced code blocks");
    expect(nowSection).toContain("share diagram links via compressed URL hashes");
    expect(nowSection).toContain("Opening and saving JSON and plain-text files");

    expect(nextSection).toContain("not yet available");
    expect(nextSection).not.toContain("Prompt-based diagram generation");
    expect(nextSection).not.toContain("Opening and saving JSON and plain-text files");
    expect(nextSection).not.toContain("Interactive editing");
    expect(nextSection).not.toContain("undo and redo");
    expect(nextSection).not.toContain("Start a new empty diagram");
    expect(nextSection).not.toContain("Delete the selected shape");
    expect(nextSection).not.toContain("Edit the selected shape's text");
    expect(nextSection).not.toContain("Change the selected shape's stroke");
    expect(nextSection).toContain("Drag shapes to move them (#39)");
    expect(nextSection).toContain("Drag shapes to resize them (#40)");

    expect(laterSection).not.toContain("Highlight the selection on the canvas");
    expect(laterSection).not.toContain("Drag shapes to move them");
    expect(laterSection).not.toContain("Drag shapes to resize them");
    expect(laterSection).not.toContain("Undo and redo a generation");
    expect(laterSection).not.toContain("Clear the canvas (undo restores it)");
    expect(laterSection).not.toContain("Modify, Add, and Replace");
    expect(laterSection).toContain(
      "Remaining editing commands (#41): z-order, rotate line, reset/move endpoint, and more",
    );
    expect(laterSection).toContain("Latency measurement improvements (#21)");
    expect(laterSection).toContain("Keyboard parity with the terminal editor");
    expect(laterSection).not.toContain("Richer shape editing controls");
  });
});
