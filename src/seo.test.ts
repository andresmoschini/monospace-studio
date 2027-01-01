import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  IndexHtmlTransformContext,
  IndexHtmlTransformHook,
  MinimalPluginContextWithoutEnvironment,
} from "vite";
import { describe, expect, it } from "vitest";
import { aboutPreRenderPlugin } from "../vite.config.ts";
import { renderAboutPreRenderHtml } from "./about/about-content.ts";
import {
  ENGINEERING_DOCS_URL,
  LIVE_URL,
  REPO_URL,
  ROADMAP_URL,
  STUDIO_REPO_URL,
} from "./config.ts";

function read(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

function aboutPreRenderHook(): IndexHtmlTransformHook {
  const transform = aboutPreRenderPlugin().transformIndexHtml;
  if (typeof transform === "function") {
    return transform;
  }
  if (transform !== undefined) {
    return transform.handler;
  }
  throw new Error("aboutPreRenderPlugin() has no transformIndexHtml hook");
}

describe("Lightweight SEO (spec 0053)", () => {
  it("0053-A5: index.html carries dual metadata, Open Graph, Twitter Card, and JSON-LD", () => {
    const html = read("index.html");
    const compact = html.replace(/\s+/gu, " ");
    const description =
      'content="Interactive web studio for ASCII and Unicode box-drawing diagrams powered by Monospace WebAssembly. Open-source AI engineering lab governed by automated harnesses and quality gates."';
    const title =
      "<title>Monospace Studio — Browser ASCII &amp; Unicode Box-Drawing Diagram Editor</title>";

    expect(compact).toContain(title);
    expect(compact).toContain(description);
    expect(compact).toContain(`<link rel="canonical" href="${LIVE_URL}" />`);
    expect(compact).toContain('<meta property="og:type" content="website" />');
    expect(compact).toContain(`<meta property="og:url" content="${LIVE_URL}" />`);
    expect(compact).toContain(`<meta property="og:title" content="Monospace Studio`);
    expect(compact).toContain(`<meta property="og:description" ${description}`);
    expect(compact).toContain(
      '<meta property="og:image" content="https://monospace-studio.andresmoschini.workers.dev/og-image.png" />',
    );
    expect(compact).toContain('<meta property="og:image:width" content="1200" />');
    expect(compact).toContain('<meta property="og:image:height" content="630" />');
    expect(compact).toContain('<meta property="og:image:alt" content="Monospace Studio');
    expect(compact).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(compact).toContain('<meta name="twitter:title" content="Monospace Studio');
    expect(compact).toContain(`<meta name="twitter:description" ${description}`);
    expect(compact).toContain(
      '<meta name="twitter:image" content="https://monospace-studio.andresmoschini.workers.dev/og-image.png" />',
    );

    const jsonLdMatch = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/u.exec(html);
    expect(jsonLdMatch).not.toBeNull();
    const structuredData = JSON.parse(jsonLdMatch?.[1] ?? "{}") as Record<string, unknown>;
    expect(structuredData["@context"]).toBe("https://schema.org");
    expect(structuredData["@type"]).toBe("SoftwareApplication");
    expect(structuredData.name).toBe("Monospace Studio");
    expect(structuredData.applicationCategory).toBe("DeveloperApplication");
    expect(structuredData.operatingSystem).toBe("Web");
    expect(structuredData.url).toBe(LIVE_URL);
    expect(structuredData.codeRepository).toBe(STUDIO_REPO_URL);
    expect(structuredData.isPartOf).toEqual({
      "@type": "SoftwareApplication",
      name: "Monospace",
      url: REPO_URL,
    });
    expect(String(structuredData.keywords)).toContain("ASCII diagram editor");
    expect(String(structuredData.keywords)).toContain("quality gates");
  });

  it("0053-A5: the Vite plugin injects the pre-rendered About HTML inside #root", async () => {
    const indexHtml = read("index.html");
    expect(indexHtml).toContain('<div id="root"></div>');

    const context: IndexHtmlTransformContext = {
      path: "/index.html",
      filename: join(process.cwd(), "index.html"),
    };
    const built = await aboutPreRenderHook().call(
      {} as MinimalPluginContextWithoutEnvironment,
      indexHtml,
      context,
    );
    if (typeof built !== "string") {
      throw new Error("aboutPreRenderPlugin transformIndexHtml must return a string");
    }
    const html = built;
    expect(html).toContain(`<div id="root">\n${renderAboutPreRenderHtml()}\n    </div>`);
    expect(html).toContain(STUDIO_REPO_URL);
    expect(html).toContain(REPO_URL);
    expect(html).toContain(ROADMAP_URL);
    expect(html).toContain(ENGINEERING_DOCS_URL);
  });

  it("0053-A6: ships crawl files, the 1200x630 OG image, and empty ratchet baselines", () => {
    const robots = read("public/robots.txt");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
    expect(robots).toContain(`Sitemap: ${LIVE_URL}sitemap.xml`);

    const sitemap = read("public/sitemap.xml");
    expect(sitemap).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(sitemap).toContain(`<loc>${LIVE_URL}</loc>`);
    expect(sitemap).toContain("</urlset>");

    const png = readFileSync(join(process.cwd(), "public/og-image.png"));
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.toString("ascii", 12, 16)).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);

    expect(read("docs/og-image.svg")).toContain("<svg");

    const architectureBaseline = JSON.parse(read("tools/architecture-baseline.json")) as {
      complexity: Record<string, number>;
      fanOut: Record<string, number>;
      hooks: Record<string, number>;
      layerViolations: string[];
    };
    expect(architectureBaseline.complexity).toEqual({});
    expect(architectureBaseline.fanOut).toEqual({});
    expect(architectureBaseline.hooks).toEqual({});
    expect(architectureBaseline.layerViolations).toEqual([]);

    const crapBaseline = JSON.parse(read("tools/crap-baseline.json")) as {
      functions: Record<string, number>;
    };
    expect(crapBaseline.functions).toEqual({});
  });
});
