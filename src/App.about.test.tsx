import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import {
  ENGINEERING_DOCS_URL,
  MONOSPACE_SITE_URL,
  REPO_URL,
  ROADMAP_URL,
  STUDIO_REPO_URL,
} from "./config.ts";
import {
  ABOUT_DESCRIPTION,
  ABOUT_ENGINEERING_LINK_LABEL,
  ABOUT_ENGINEERING_PARAGRAPHS,
  ABOUT_VIEW_ON_GITHUB_LABEL,
} from "./about/about-content.ts";
import { ABOUT_ROADMAP_OPEN_STORAGE_KEY } from "./workspace/about-roadmap-storage.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import { openSampleSession } from "./test/support/sample-session.ts";

isolateDiagramStorage();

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

function normalizeWhitespace(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function aboutDrawer(): HTMLElement {
  return screen.getByTestId("about-drawer");
}

function isClosed(drawer: HTMLElement): boolean {
  return drawer.hasAttribute("inert") && drawer.classList.contains("is-closed");
}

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
  "Browser-native diagram rendering and direct editing via monospace-wasm: empty-canvas startup, autosave, free pan and cursor-centered zoom, synchronized rulers and grid, direct drag create with sticky creation tools, move, 8-handle box resize with semantic cursors, and connector editing with anchor hover/snap feedback and auto-orienting lines, all with Undo/Redo.",
  "AI generation and editing: unified Ask AI and New from AI modal with Create, Replace, Modify, and Add below modes, contextual examples, and server-enforced profiles.",
  "Fine controls and styling: compact sidebar with section dividers and clear interactive feedback, stroke selection, box text editing, Z-order controls, connector endpoint tuning with tabs and swap, duplicate, and delete.",
  "Export, share, and keyboard parity: Copy as Markdown, compressed #d= URLs, JSON and plain-text import/export, canvas Tab cycling, layered Escape dismissal, and shortcut parity.",
] as const;

const EXPECTED_NEXT_ITEMS = [
  "Multi-selection and alignment helpers: select, move, delete, and align multiple shapes.",
  "Text labels on connectors (requires monospace core support).",
  "Export diagrams as SVG and PNG images.",
] as const;

const EXPECTED_LATER_ITEMS = [
  "Freehand and direct keyboard-cursor ASCII drawing mode (Professional Write style).",
  "Multi-language interface (i18n).",
  "Richer diagram primitives (box fills, standalone text labels, and custom connector waypoints — requires monospace core extensions).",
  "Cloud diagram library, real-time collaboration, and generation latency and resilience improvements.",
] as const;

describe("App About panel", () => {
  it("0053-A2 0051-A1: renders the About copy, links, stages and engineering summary", () => {
    render(<App openSession={openSampleSession} />);
    const drawer = aboutDrawer();
    expect(within(drawer).getByRole("heading", { name: "About" })).toBeTruthy();

    const close = within(drawer).getByRole("button", { name: "Close About panel" });
    expect(close.textContent).toBe("×");
    expect(close.getAttribute("title")).toBe("Close About panel");

    const viewOnGithub = within(drawer).getByRole("link", {
      name: ABOUT_VIEW_ON_GITHUB_LABEL,
    });
    expect(viewOnGithub.getAttribute("href")).toBe(STUDIO_REPO_URL);
    const ctaIcon = viewOnGithub.querySelector("svg");
    expect(ctaIcon?.getAttribute("width")).toBe("16");
    expect(ctaIcon?.getAttribute("height")).toBe("16");
    expect(ctaIcon?.getAttribute("data-icon")).toBe("github");
    expect(ctaIcon?.getAttribute("stroke")).toBe("currentColor");

    expect(drawer.textContent).toContain(ABOUT_DESCRIPTION);
    const monospaceHeading = within(drawer).getByRole("heading", { name: "PART OF MONOSPACE" });
    expect(monospaceHeading).toBeTruthy();
    const description = drawer.querySelector(".about-description");
    expect(description).not.toBeNull();
    for (const following of [description as Node, monospaceHeading]) {
      expect(
        viewOnGithub.compareDocumentPosition(following) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    const monospaceLink = within(drawer).getByRole("link", { name: "Monospace" });
    expect(monospaceLink.getAttribute("href")).toBe(REPO_URL);
    expect(drawer.querySelector(".about-stages")?.textContent).toBe(
      "✓ Core · ✓ CLI · ✓ TUI · ✓ WASM · ● Web (WIP)",
    );
    const roadmapLink = within(drawer).getByRole("link", { name: "Read the roadmap →" });
    expect(roadmapLink.getAttribute("href")).toBe(ROADMAP_URL);
    expect(roadmapLink.getAttribute("href")).toBe(`${STUDIO_REPO_URL}#roadmap`);

    expect(within(drawer).getByRole("heading", { name: "HOW IT'S BUILT" })).toBeTruthy();
    for (const paragraph of ABOUT_ENGINEERING_PARAGRAPHS) {
      expect(drawer.textContent).toContain(paragraph);
    }
    const engineeringLink = within(drawer).getByRole("link", {
      name: ABOUT_ENGINEERING_LINK_LABEL,
    });
    expect(engineeringLink.getAttribute("href")).toBe(ENGINEERING_DOCS_URL);

    for (const retired of ["Now", "Next", "Later"] as const) {
      expect(within(drawer).queryByRole("heading", { name: retired })).toBeNull();
    }
    expect(within(drawer).queryByRole("link", { name: "Docs" })).toBeNull();
    expect(drawer.textContent).not.toContain("andresmoschini");
    expect(drawer.querySelector("[data-testid='roadmap-now']")).toBeNull();
  });

  it("0053-A3 0049-A6: stays mounted with inert and is-closed, toggling backdrop and tab", () => {
    render(<App openSession={openSampleSession} />);
    const drawer = aboutDrawer();
    expect(within(drawer).getByRole("heading", { name: "About" })).toBeTruthy();
    expect(drawer.hasAttribute("inert")).toBe(false);
    expect(drawer.classList.contains("about-drawer")).toBe(true);
    expect(drawer.classList.contains("is-closed")).toBe(false);
    expect(document.querySelector(".drawer-backdrop")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "About ◂" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close About panel" }));
    expect(aboutDrawer()).toBe(drawer);
    expect(drawer.classList.contains("about-drawer")).toBe(true);
    expect(isClosed(drawer)).toBe(true);
    expect(document.querySelector(".drawer-backdrop")).toBeNull();
    const reopenTab = screen.getByRole("button", { name: "About ◂" });
    expect(reopenTab.textContent).toBe("About ◂");
    expect(reopenTab.getAttribute("aria-controls")).toBe("about-drawer");
    expect(reopenTab.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(reopenTab);
    expect(drawer.classList.contains("about-drawer")).toBe(true);
    expect(isClosed(drawer)).toBe(false);
    expect(document.querySelector(".drawer-backdrop")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "About ◂" })).toBeNull();
  });

  it("0053-A3 0049-A6: persists the open and closed choices across reloads", () => {
    const first = render(<App openSession={openSampleSession} />);
    expect(isClosed(aboutDrawer())).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close About panel" }));
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("false");
    first.unmount();

    const second = render(<App openSession={openSampleSession} />);
    expect(isClosed(aboutDrawer())).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "About ◂" }));
    expect(window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY)).toBe("true");
    second.unmount();

    render(<App openSession={openSampleSession} />);
    expect(isClosed(aboutDrawer())).toBe(false);
  });

  it("0053-A3 0049-A6: opens closed on mobile first visit with inert drawer and reopen tab", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(max-width: 767px)",
        media: query,
      })),
    );
    render(<App openSession={openSampleSession} />);

    expect(isClosed(aboutDrawer())).toBe(true);
    expect(document.querySelector(".drawer-backdrop")).toBeNull();
    const reopenTab = screen.getByRole("button", { name: "About ◂" });
    fireEvent.click(reopenTab);
    expect(isClosed(aboutDrawer())).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close About panel" }));
    expect(isClosed(aboutDrawer())).toBe(true);
    expect(screen.getByRole("button", { name: "About ◂" })).toBeTruthy();
  });

  it("0053-A3 0049-A6: stays usable without alerting when storage reads and writes fail", () => {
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
    expect(isClosed(aboutDrawer())).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close About panel" }));
    expect(isClosed(aboutDrawer())).toBe(true);
    expect(screen.getByRole("button", { name: "About ◂" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0053-A3 0051-A3: does not steal focus on mount and moves focus on open and close transitions", () => {
    render(<App openSession={openSampleSession} />);
    const closeButton = screen.getByRole("button", { name: "Close About panel" });
    expect(document.activeElement).not.toBe(closeButton);

    fireEvent.click(closeButton);
    const reopenTab = screen.getByRole("button", { name: "About ◂" });
    expect(document.activeElement).toBe(reopenTab);

    fireEvent.click(reopenTab);
    expect(document.activeElement).toBe(closeButton);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(isClosed(aboutDrawer())).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "About ◂" }));

    fireEvent.click(screen.getByRole("button", { name: "About ◂" }));
    const backdrop = document.querySelector(".drawer-backdrop");
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as Element);
    expect(isClosed(aboutDrawer())).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "About ◂" }));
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

    fireEvent.click(screen.getByRole("button", { name: "Close About panel" }));
    expect(screen.getByTestId("about-drawer").hasAttribute("inert")).toBe(true);
    expect(within(toolbar).getByRole("link", { name: "Part of Monospace" })).toBeTruthy();
  });

  it("0053-A3: hides the closed drawer with the clip pattern and scopes the mobile rule", () => {
    const aboutCss = readFileSync(join(process.cwd(), "src/styles/about.css"), "utf8");
    const closedRule = /\.about-drawer\.is-closed\s*\{([^}]*)\}/u.exec(aboutCss);
    expect(closedRule).not.toBeNull();
    expect(closedRule?.[1]).toContain("clip-path: inset(50%);");
    expect(closedRule?.[1]).not.toContain("display: none");

    const responsiveCss = readFileSync(join(process.cwd(), "src/styles/responsive.css"), "utf8");
    expect(responsiveCss).toContain(".about-drawer:not(.is-closed) {");
    expect(responsiveCss).not.toMatch(/\n {2}\.about-drawer \{/u);
  });

  it("0053-A2: gives the About panel a gradient CTA, tray stages, and distinct card accents", () => {
    render(<App openSession={openSampleSession} />);
    const drawer = aboutDrawer();
    expect(drawer.querySelector(".about-brand-mark")?.getAttribute("aria-hidden")).toBe("true");
    expect(drawer.querySelector(".about-cta-arrow")?.getAttribute("aria-hidden")).toBe("true");
    expect(drawer.querySelector(".about-stages")?.textContent).toBe(
      "✓ Core · ✓ CLI · ✓ TUI · ✓ WASM · ● Web (WIP)",
    );
    expect(drawer.querySelector(".about-section-suite")).not.toBeNull();
    expect(drawer.querySelector(".about-section-engineering")).not.toBeNull();

    const aboutCss = readFileSync(join(process.cwd(), "src/styles/about.css"), "utf8");
    expect(aboutCss).toMatch(/\.about-drawer\s*\{[\s\S]*?radial-gradient/u);
    expect(aboutCss).toMatch(/\.about-cta\s*\{[\s\S]*?linear-gradient/u);
    expect(aboutCss).toMatch(/\.about-cta:hover\s*\{[\s\S]*?0 0 20px rgba\(56, 189, 248, 0\.22\)/u);
    expect(aboutCss).toMatch(/\.about-section-suite\s*\{[\s\S]*?rgba\(56, 189, 248, 0\.55\)/u);
    expect(aboutCss).toMatch(
      /\.about-section-engineering\s*\{[\s\S]*?rgba\(167, 139, 250, 0\.55\)/u,
    );
    expect(aboutCss).toMatch(/\.about-section-link\s*\{[\s\S]*?border-top/u);
  });

  it("0053-A4 0051-A4: README.md keeps the roadmap in sync and documents how it's built", () => {
    const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
    const roadmapStart = readme.indexOf("## Roadmap");
    const howStart = readme.indexOf("## How it's built");
    const runItStart = readme.indexOf("## Run it");
    expect(roadmapStart).toBeGreaterThanOrEqual(0);
    expect(howStart).toBeGreaterThan(roadmapStart);
    expect(runItStart).toBeGreaterThan(howStart);

    const roadmapSection = readme.slice(roadmapStart, howStart);
    expectStagesInOrder(roadmapSection);
    expect(roadmapSection).toContain("Monospace Studio is the beginning of this stage");
    expect(roadmapSection).toContain("https://github.com/andresmoschini/monospace");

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
    expect(nowNormalized).not.toContain("Export diagrams as SVG and PNG");
    expect(nowNormalized).not.toContain("Cloud diagram library");

    expect(nextNormalized).toContain("not yet available");
    for (const item of EXPECTED_NEXT_ITEMS) {
      expect(nextNormalized).toContain(item);
    }
    expect(nextNormalized).not.toContain("sticky creation tools");
    expect(nextNormalized).not.toContain("8 box resize handles");
    expect(nextNormalized).not.toContain("Undo/Redo");

    for (const item of EXPECTED_LATER_ITEMS) {
      expect(laterNormalized).toContain(item);
    }
    expect(laterNormalized).not.toContain("Undo/Redo");

    const howSection = readme.slice(howStart, runItStart);
    expect(normalizeWhitespace(howSection)).toContain("mechanical guardrails");
    for (const link of [
      "CONTRIBUTING.md",
      "AGENTS.md",
      "docs/architecture.md",
      "docs/test-audits/",
      "https://github.com/andresmoschini/monospace/blob/main/docs/workflow.md",
    ]) {
      expect(howSection).toContain(link);
    }
  });
});
