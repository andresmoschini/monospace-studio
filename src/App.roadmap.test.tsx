import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { MONOSPACE_SITE_URL, REPO_URL, STUDIO_REPO_URL } from "./config.ts";
import { ABOUT_ROADMAP_OPEN_STORAGE_KEY } from "./workspace/about-roadmap-storage.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { drawing } from "./drawing.ts";
import {
  DEFAULT_CAMERA_ZOOM_INDEX,
  centerCameraOnFootprint,
  windowRectForCamera,
} from "./canvas/camera.ts";

const CHAR_WIDTH = 16 * 0.6;
const LINE_HEIGHT = 16 * 1.15;
const EXPECTED_WINDOW = (() => {
  const session = openWasmSession(drawing);
  try {
    const metrics = { charWidth: CHAR_WIDTH, lineHeight: LINE_HEIGHT };
    const stageSize = { width: 1000, height: 600 };
    const camera = centerCameraOnFootprint(
      session.footprint(),
      stageSize,
      metrics,
      DEFAULT_CAMERA_ZOOM_INDEX,
    );
    return windowRectForCamera(camera, stageSize, metrics).window;
  } finally {
    session.free();
  }
})();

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

const EXPECTED_NOW_ITEMS = [
  "Browser-native diagram rendering and editing via monospace-wasm, with empty-canvas startup, automatic local autosave, and draft recovery.",
  "Prompt-based diagram generation and iterative editing (Modify, Add, and Replace modes) with starter prompt chips, server-enforced profiles (Luna · medium, Luna · low, Mini · low), and telemetry.",
  "Full manual editing across the editing commands: add boxes, lines, and connectors; select, highlight, move, resize, rotate lines, duplicate, edit box text, change stroke, reorder Z-layers, clear, and delete — all with Undo/Redo.",
  "Connector endpoint editing: attach free ends or retarget attached ends on boxes and lines, pick anchors and exit directions, adjust endpoint positions, offsets, and standoffs, reset endpoints, customize terminal tips/glyphs, and swap ends.",
  "Keyboard shortcuts for editing and history (Arrow move, Shift+Arrow resize, R rotate line, PageUp/PageDown/Home/End layers, Enter edit text, Delete/Backspace, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape).",
  "Negative-coordinate canvas rendering and scrolling with minimal auto-scroll after accepted generations.",
  "Copy diagrams as Markdown fenced code blocks, share compressed URL links (#d=), and open or save JSON and plain-text files.",
] as const;

const EXPECTED_NEXT_ITEMS = [
  "Drag shapes to move them directly on the canvas (#39).",
  "Drag handles to resize boxes and lines (#40).",
  "Drag connector endpoints to attach, retarget, or adjust offsets on the canvas.",
  "Keyboard ergonomics and terminal parity (Tab/Shift+Tab selection cycling, single-key shortcuts for duplicate and swap, and an in-app shortcut cheat sheet).",
  "Canvas UX polish (pan by dragging and alignment helpers).",
] as const;

const EXPECTED_LATER_ITEMS = [
  "Multi-selection and batch actions (move, delete, align, and group shapes).",
  "Richer diagram primitives (box fills, standalone text labels, and custom connector waypoints — requires monospace core extensions).",
  "Export diagrams as SVG and PNG images.",
  "Generation latency measurement and Worker resilience improvements (#21).",
  "Cloud diagram library and real-time collaboration.",
] as const;

function normalizeWhitespace(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

describe("App roadmap", () => {
  it("0004-A1: renders an English roadmap with Now, Next and Later horizons", () => {
    render(<App openSession={openSampleSession} />);

    const roadmap = screen.getByTestId("roadmap");
    expect(screen.getByRole("heading", { name: "About & Roadmap" })).toBeTruthy();

    for (const horizon of ["Now", "Next", "Later"] as const) {
      expect(within(roadmap).getByRole("heading", { name: horizon })).toBeTruthy();
    }
    expect(screen.getByTestId("roadmap-now").querySelectorAll("li")).toHaveLength(
      EXPECTED_NOW_ITEMS.length,
    );
    expect(screen.getByTestId("roadmap-next").querySelectorAll("li")).toHaveLength(
      EXPECTED_NEXT_ITEMS.length,
    );
    expect(screen.getByTestId("roadmap-later").querySelectorAll("li")).toHaveLength(
      EXPECTED_LATER_ITEMS.length,
    );

    const indexHtml = readFileSync(join(process.cwd(), "index.html"), "utf8");
    expect(indexHtml).toContain('<html lang="en">');
    expect(indexHtml).not.toContain('<html lang="es">');
  });

  it("0004-A2: names the monospace stages in order and links to its repository", () => {
    render(<App openSession={openSampleSession} />);

    const roadmap = screen.getByTestId("roadmap");
    expectStagesInOrder(roadmap.textContent ?? "");
    expect(roadmap.textContent ?? "").toContain("Monospace Studio is the beginning of this stage");

    const link = within(roadmap).getByRole("link", { name: "andresmoschini/monospace" });
    expect(link.getAttribute("href")).toBe("https://github.com/andresmoschini/monospace");
  });

  it("0004-A3: names the planned milestones under Next and Later without claiming they work now", () => {
    render(<App openSession={openSampleSession} />);

    const nowText = normalizeWhitespace(screen.getByTestId("roadmap-now").textContent);
    const nextText = normalizeWhitespace(screen.getByTestId("roadmap-next").textContent);
    const laterText = normalizeWhitespace(screen.getByTestId("roadmap-later").textContent);

    for (const item of EXPECTED_NOW_ITEMS) {
      expect(nowText).toContain(item);
    }
    expect(nowText).not.toContain("Drag shapes to move");
    expect(nowText).not.toContain("Drag handles to resize");
    expect(nowText).not.toContain("Multi-selection and batch actions");
    expect(nowText).not.toContain("Export diagrams as SVG and PNG");
    expect(nowText).not.toContain("Cloud diagram library");

    expect(nextText).toContain("not yet available");
    for (const item of EXPECTED_NEXT_ITEMS) {
      expect(nextText).toContain(item);
    }
    expect(nextText).not.toContain("Remaining editing commands (#41)");
    expect(nextText).not.toContain("Prompt-based diagram generation");
    expect(nextText).not.toContain("Opening and saving JSON and plain-text files");
    expect(nextText).not.toContain("Full manual editing");
    expect(nextText).not.toContain("Undo/Redo");
    expect(nextText).not.toContain("resize, rotate lines");
    expect(nextText).not.toContain("reorder Z-layers");

    for (const item of EXPECTED_LATER_ITEMS) {
      expect(laterText).toContain(item);
    }
    expect(laterText).not.toContain("Remaining editing commands (#41)");
    expect(laterText).not.toContain("Highlight the selection on the canvas");
    expect(laterText).not.toContain("Drag shapes to move");
    expect(laterText).not.toContain("Drag handles to resize");
    expect(laterText).not.toContain("Modify, Add, and Replace");
    expect(laterText).not.toContain("Undo/Redo");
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

  it("0049-A6: opens by default on desktop, hides with Hide ▸, and mirrors the choice in the floating tab", () => {
    render(<App openSession={openSampleSession} />);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "About & Roadmap ◂" })).toBeNull();

    const hideButton = screen.getByRole("button", { name: "Hide ▸" });
    fireEvent.click(hideButton);
    expect(screen.queryByTestId("roadmap")).toBeNull();
    const reopenTab = screen.getByRole("button", { name: "About & Roadmap ◂" });
    expect(reopenTab.textContent).toBe("About & Roadmap ◂");

    fireEvent.click(reopenTab);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "About & Roadmap ◂" })).toBeNull();
  });

  it("0051-A1: places Monospace and View on GitHub links above the fold with inline links", () => {
    render(<App openSession={openSampleSession} />);
    const roadmap = screen.getByTestId("roadmap");

    const monospaceLinks = within(roadmap).getAllByRole("link", {
      name: "andresmoschini/monospace",
    });
    expect(monospaceLinks).toHaveLength(1);
    const monospaceLink = monospaceLinks[0];
    expect(monospaceLink.getAttribute("href")).toBe(REPO_URL);
    const monospaceIcon = monospaceLink.querySelector("svg");
    expect(monospaceIcon?.getAttribute("width")).toBe("16");
    expect(monospaceIcon?.getAttribute("height")).toBe("16");
    expect(monospaceIcon?.getAttribute("data-icon")).toBe("github");
    expect(monospaceIcon?.getAttribute("stroke")).toBe("currentColor");

    const viewOnGithub = within(roadmap).getByRole("link", { name: "View on GitHub" });
    expect(viewOnGithub.getAttribute("href")).toBe(STUDIO_REPO_URL);
    expect(viewOnGithub.querySelector('svg[data-icon="github"]')).not.toBeNull();
    expect(within(roadmap).queryByRole("link", { name: "Docs" })).toBeNull();

    const stages = roadmap.querySelector(".roadmap-stages");
    expect(stages).not.toBeNull();
    expect(
      monospaceLink.compareDocumentPosition(stages as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      viewOnGithub.compareDocumentPosition(stages as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    expect(
      within(roadmap).getByRole("link", { name: "Monospace project" }).getAttribute("href"),
    ).toBe(MONOSPACE_SITE_URL);
    expect(within(roadmap).getByRole("link", { name: "monospace core" }).getAttribute("href")).toBe(
      REPO_URL,
    );
  });

  it("0051-A2: renders a Part of Monospace link under the sidebar brand even when collapsed", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });
    const parentLink = within(toolbar).getByRole("link", { name: "Part of Monospace" });
    expect(parentLink.getAttribute("href")).toBe(MONOSPACE_SITE_URL);
    const brand = within(toolbar)
      .getByRole("heading", { name: "Monospace Studio" })
      .closest(".toolbar-brand");
    expect(brand?.contains(parentLink)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Hide ▸" }));
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(within(toolbar).getByRole("link", { name: "Part of Monospace" })).toBeTruthy();
  });

  it("0051-A3: does not steal focus on mount and moves focus on open and close transitions", () => {
    render(<App openSession={openSampleSession} />);
    const hideButton = screen.getByRole("button", { name: "Hide ▸" });
    expect(document.activeElement).not.toBe(hideButton);

    fireEvent.click(hideButton);
    const reopenTab = screen.getByRole("button", { name: "About & Roadmap ◂" });
    expect(document.activeElement).toBe(reopenTab);

    fireEvent.click(reopenTab);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hide ▸" }));

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "About & Roadmap ◂" }));

    fireEvent.click(screen.getByRole("button", { name: "About & Roadmap ◂" }));
    const backdrop = document.querySelector(".drawer-backdrop");
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as Element);
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "About & Roadmap ◂" }));
  });

  it("0049-A6: persists the open and closed choices across reloads", () => {
    const first = render(<App openSession={openSampleSession} />);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide ▸" }));
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("false");
    first.unmount();

    const second = render(<App openSession={openSampleSession} />);
    expect(screen.queryByTestId("roadmap")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "About & Roadmap ◂" }));
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("true");
    second.unmount();

    render(<App openSession={openSampleSession} />);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
  });

  it("0049-A6: opens closed on mobile first visit and exposes the floating reopen tab", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(max-width: 767px)",
        media: query,
      })),
    );
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByTestId("roadmap")).toBeNull();
    const reopenTab = screen.getByRole("button", { name: "About & Roadmap ◂" });
    fireEvent.click(reopenTab);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide ▸" }));
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(screen.getByRole("button", { name: "About & Roadmap ◂" })).toBeTruthy();
  });

  it("0049-A6: stays usable without alerting when storage reads and writes fail", () => {
    const storage = window.localStorage;
    const originalGetItem = storage.getItem.bind(storage);
    const originalSetItem = storage.setItem.bind(storage);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation((key: string) => {
      if (key === ABOUT_ROADMAP_OPEN_STORAGE_KEY) {
        throw new Error("storage denied");
      }
      return originalGetItem(key);
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation((key: string, value: string) => {
      if (key === ABOUT_ROADMAP_OPEN_STORAGE_KEY) {
        throw new Error("quota exceeded");
      }
      originalSetItem(key, value);
    });

    render(<App openSession={openSampleSession} />);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide ▸" }));
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(screen.getByRole("button", { name: "About & Roadmap ◂" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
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

    const nowNormalized = normalizeWhitespace(roadmapSection.slice(nowStart, nextStart));
    const nextNormalized = normalizeWhitespace(roadmapSection.slice(nextStart, laterStart));
    const laterNormalized = normalizeWhitespace(roadmapSection.slice(laterStart));

    for (const item of EXPECTED_NOW_ITEMS) {
      expect(nowNormalized).toContain(item);
    }
    expect(nowNormalized).not.toContain("Drag shapes to move");
    expect(nowNormalized).not.toContain("Drag handles to resize");
    expect(nowNormalized).not.toContain("Multi-selection and batch actions");
    expect(nowNormalized).not.toContain("Export diagrams as SVG and PNG");
    expect(nowNormalized).not.toContain("Cloud diagram library");

    expect(nextNormalized).toContain("not yet available");
    for (const item of EXPECTED_NEXT_ITEMS) {
      expect(nextNormalized).toContain(item);
    }
    expect(nextNormalized).not.toContain("Remaining editing commands (#41)");
    expect(nextNormalized).not.toContain("Prompt-based diagram generation");
    expect(nextNormalized).not.toContain("Opening and saving JSON and plain-text files");
    expect(nextNormalized).not.toContain("Full manual editing");
    expect(nextNormalized).not.toContain("Undo/Redo");
    expect(nextNormalized).not.toContain("resize, rotate lines");
    expect(nextNormalized).not.toContain("reorder Z-layers");

    for (const item of EXPECTED_LATER_ITEMS) {
      expect(laterNormalized).toContain(item);
    }
    expect(laterNormalized).not.toContain("Remaining editing commands (#41)");
    expect(laterNormalized).not.toContain("Highlight the selection on the canvas");
    expect(laterNormalized).not.toContain("Drag shapes to move");
    expect(laterNormalized).not.toContain("Drag handles to resize");
    expect(laterNormalized).not.toContain("Modify, Add, and Replace");
    expect(laterNormalized).not.toContain("Undo/Redo");
  });
});
