import { describe, expect, it } from "vitest";
import {
  ABOUT_DESCRIPTION,
  ABOUT_ENGINEERING_HEADING,
  ABOUT_ENGINEERING_LINK_LABEL,
  ABOUT_ENGINEERING_PARAGRAPHS,
  ABOUT_HEADING,
  ABOUT_LINKS,
  ABOUT_MONOSPACE_HEADING,
  ABOUT_ROADMAP_LINK_LABEL,
  ABOUT_STAGE_SEPARATOR,
  ABOUT_STAGES,
  ABOUT_STAGES_TEXT,
  ABOUT_VIEW_ON_GITHUB_LABEL,
  aboutStageText,
  escapeHtml,
  injectAboutPreRenderHtml,
  renderAboutPreRenderHtml,
} from "./about-content.ts";
import { ENGINEERING_DOCS_URL, REPO_URL, ROADMAP_URL, STUDIO_REPO_URL } from "../config.ts";

describe("About content (spec 0053)", () => {
  it("0053-A1: derives links from config and exposes the About copy and five stages", () => {
    expect(ABOUT_LINKS).toEqual({
      studioRepo: STUDIO_REPO_URL,
      monospaceRepo: REPO_URL,
      roadmap: ROADMAP_URL,
      engineeringDocs: ENGINEERING_DOCS_URL,
    });
    expect(STUDIO_REPO_URL).toBe("https://github.com/andresmoschini/monospace-studio");
    expect(REPO_URL).toBe("https://github.com/andresmoschini/monospace");
    expect(ROADMAP_URL).toBe(`${STUDIO_REPO_URL}#roadmap`);
    expect(ENGINEERING_DOCS_URL).toBe(`${STUDIO_REPO_URL}#how-its-built`);
    expect(ABOUT_STAGES).toEqual([
      { label: "Core", state: "shipped" },
      { label: "CLI", state: "shipped" },
      { label: "TUI", state: "shipped" },
      { label: "WASM", state: "shipped" },
      { label: "Web (WIP)", state: "active" },
    ]);
    expect(ABOUT_STAGES_TEXT).toBe(ABOUT_STAGES.map(aboutStageText).join(ABOUT_STAGE_SEPARATOR));
    expect(ABOUT_STAGES_TEXT).toBe("✓ Core · ✓ CLI · ✓ TUI · ✓ WASM · ● Web (WIP)");
    expect(ABOUT_HEADING).toBe("About");
    expect(ABOUT_MONOSPACE_HEADING).toBe("PART OF MONOSPACE");
    expect(ABOUT_ENGINEERING_HEADING).toBe("HOW IT'S BUILT");
    expect(ABOUT_ENGINEERING_PARAGRAPHS).toHaveLength(2);
  });

  it("0053-A1: renderAboutPreRenderHtml emits semantic HTML with the copy and all four links", () => {
    const html = renderAboutPreRenderHtml();

    expect(html.startsWith("    <main>")).toBe(true);
    expect(html).toContain("<article>");
    expect(html).toContain(`<h1>${ABOUT_HEADING}</h1>`);
    expect(html).toContain(`<h2>${ABOUT_MONOSPACE_HEADING}</h2>`);
    expect(html).toContain(`<h2>${escapeHtml(ABOUT_ENGINEERING_HEADING)}</h2>`);
    expect(html).toContain(escapeHtml(ABOUT_DESCRIPTION));
    expect(html).toContain(`<p class="about-stages">${ABOUT_STAGES_TEXT}</p>`);
    for (const paragraph of ABOUT_ENGINEERING_PARAGRAPHS) {
      expect(html).toContain(escapeHtml(paragraph));
    }
    expect(html).toContain(`<a href="${STUDIO_REPO_URL}">${ABOUT_VIEW_ON_GITHUB_LABEL}</a>`);
    expect(html).toContain(`<a href="${REPO_URL}">Monospace</a>`);
    expect(html).toContain(`<a href="${ROADMAP_URL}">${ABOUT_ROADMAP_LINK_LABEL}</a>`);
    expect(html).toContain(
      `<a href="${ENGINEERING_DOCS_URL}">${escapeHtml(ABOUT_ENGINEERING_LINK_LABEL)}</a>`,
    );
    expect(html).not.toContain("andresmoschini/monospace-studio<");
  });

  it("0053-A1: escapeHtml escapes markup characters and injectAboutPreRenderHtml fills #root", () => {
    expect(escapeHtml(`<a href="x">&`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;");

    const page = '<!doctype html><body><div id="root"></div><script></script></body>';
    const injected = injectAboutPreRenderHtml(page);
    expect(injected).toContain('<div id="root">\n    <main>');
    expect(injected).toContain("</article>\n    </main>\n    </div>");
    expect(injected).toContain("<script></script>");
    expect(() => injectAboutPreRenderHtml("<body></body>")).toThrow(
      'About pre-render failed: index.html is missing <div id="root"></div>',
    );
  });
});
