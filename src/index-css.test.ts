// cspell:ignore JetBrainsMonoNL woff2 liga calt
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function readRepoFile(...segments: string[]): string {
  return readFileSync(join(process.cwd(), ...segments), "utf8");
}

function ruleBodiesForSelector(css: string, selector: string): string[] {
  const bodies: string[] = [];
  const rulePattern = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null = rulePattern.exec(css);
  while (match !== null) {
    const selectors = (match[1] ?? "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(",")
      .map((part) => part.trim());
    if (selectors.includes(selector)) {
      bodies.push(match[2] ?? "");
    }
    match = rulePattern.exec(css);
  }
  return bodies;
}

describe("self-hosted canvas webfont", () => {
  it("ships the prebuilt JetBrains Mono NL woff2 and its license under public/fonts", () => {
    const fontPath = join(process.cwd(), "public", "fonts", "JetBrainsMonoNL-Regular-v2.304.woff2");
    expect(statSync(fontPath).size).toBe(72_016);

    const license = readRepoFile("public", "fonts", "OFL-JetBrainsMono.txt");
    expect(license).toContain("SIL OPEN FONT LICENSE");
  });

  it("preloads the same font URL as the stylesheet with CORS and font metadata", () => {
    const html = readRepoFile("index.html");
    expect(html).toMatch(
      /<link[^>]*rel="preload"[^>]*href="\/fonts\/JetBrainsMonoNL-Regular-v2\.304\.woff2"[^>]*as="font"[^>]*type="font\/woff2"[^>]*crossorigin[^>]*\/>/,
    );
  });

  it("declares the @font-face and puts JetBrains Mono NL first in the mono stack", () => {
    const baseCss = readRepoFile("src", "styles", "base.css");
    expect(baseCss).toMatch(
      /@font-face\s*\{[^}]*font-family:\s*"JetBrains Mono NL"[^}]*src:\s*url\("\/fonts\/JetBrainsMonoNL-Regular-v2\.304\.woff2"\)\s*format\("woff2"\)[^}]*font-weight:\s*400[^}]*font-style:\s*normal[^}]*font-display:\s*swap[^}]*\}/,
    );
    expect(baseCss).toMatch(/--font-mono:\s*"JetBrains Mono NL",/);
  });

  it("disables ligatures, kerning, and text size adjustment on the canvas probe, drawing, and rulers", () => {
    const canvasCss = readRepoFile("src", "styles", "canvas.css");
    const requiredDeclarations = [
      /font-variant-ligatures:\s*none/,
      /font-feature-settings:\s*"liga" 0,\s*"calt" 0/,
      /font-kerning:\s*none/,
      /-webkit-text-size-adjust:\s*100%/,
      /text-size-adjust:\s*100%/,
    ];
    for (const selector of [
      ".canvas-metrics-probe",
      "pre.diagram-canvas",
      ".ruler-x",
      ".ruler-y",
    ]) {
      const bodies = ruleBodiesForSelector(canvasCss, selector);
      expect(bodies.length, selector).toBeGreaterThan(0);
      for (const declaration of requiredDeclarations) {
        expect(
          bodies.some((body) => declaration.test(body)),
          `${selector} ${declaration}`,
        ).toBe(true);
      }
    }
  });
});

describe("global stylesheet entry", () => {
  it("0010-A9: index.css imports the feature stylesheets in the documented cascade order", () => {
    const css = readFileSync(join(process.cwd(), "src", "index.css"), "utf8");
    const imports = css
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("@import"));

    expect(imports).toEqual([
      '@import "./styles/base.css";',
      '@import "./styles/layout.css";',
      '@import "./styles/toolbar.css";',
      '@import "./styles/prompt.css";',
      '@import "./styles/canvas.css";',
      '@import "./styles/roadmap.css";',
      '@import "./styles/status-bar.css";',
      '@import "./styles/text-editor.css";',
      '@import "./styles/responsive.css";',
    ]);
  });
});
