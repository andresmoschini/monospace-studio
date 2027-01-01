// Spec 0053: single source of truth for the About panel copy and the build-time pre-rendered HTML.
// Pure module: no React, DOM or network access, so Vite can import it without a browser runtime.
import { ENGINEERING_DOCS_URL, REPO_URL, ROADMAP_URL, STUDIO_REPO_URL } from "../config.ts";

export const ABOUT_HEADING = "About";
export const ABOUT_CLOSE_LABEL = "Close About panel";
export const ABOUT_REOPEN_LABEL = "About ◂";
export const ABOUT_VIEW_ON_GITHUB_LABEL = "View on GitHub";
export const ABOUT_DESCRIPTION =
  "Monospace Studio is an interactive browser drafting environment powered by the Monospace layout engine compiled to WebAssembly. Every box, line, and connector is rendered deterministically in plain Unicode text directly in the client, pairing direct canvas manipulation with optional AI-assisted drafting.";

export const ABOUT_MONOSPACE_HEADING = "PART OF MONOSPACE";
export const ABOUT_MONOSPACE_INTRO_PREFIX = "Built on ";
export const ABOUT_MONOSPACE_INTRO_SUFFIX =
  " — a plain-text diagramming suite progressing from engine to browser:";
export const ABOUT_MONOSPACE_LINK_LABEL = "Monospace";
export type AboutStageState = "shipped" | "active";

export interface AboutStage {
  readonly label: string;
  readonly state: AboutStageState;
}

export const ABOUT_STAGES: readonly AboutStage[] = [
  { label: "Core", state: "shipped" },
  { label: "CLI", state: "shipped" },
  { label: "TUI", state: "shipped" },
  { label: "WASM", state: "shipped" },
  { label: "Web (WIP)", state: "active" },
];
export const ABOUT_STAGE_SEPARATOR = " · ";

export function aboutStageText(stage: AboutStage): string {
  return `${stage.state === "shipped" ? "✓" : "●"} ${stage.label}`;
}

export const ABOUT_STAGES_TEXT = ABOUT_STAGES.map(aboutStageText).join(ABOUT_STAGE_SEPARATOR);
export const ABOUT_ROADMAP_NOTE_PREFIX = "Active work in progress. ";
export const ABOUT_ROADMAP_LINK_LABEL = "Read the roadmap →";

export const ABOUT_ENGINEERING_HEADING = "HOW IT'S BUILT";
export const ABOUT_ENGINEERING_PARAGRAPHS = [
  "Both Monospace and Studio are built with AI and automated harnesses, at different degrees of autonomy. Studio pushes that approach to the extreme: the codebase evolves without reading the code by hand, relying on harnesses and quality gates instead of human code-review bottlenecks.",
  "It started as a fast, single-file hackathon prototype carrying heavy structural debt. Through automated tests, CRAP metrics, and mutation testing, its architecture and maintainability have improved substantially — though pushing it all the way to effortless readability is still an open challenge.",
] as const;
export const ABOUT_ENGINEERING_LINK_LABEL = "Explore the harness & engineering docs →";

export const ABOUT_LINKS: Readonly<
  Record<"studioRepo" | "monospaceRepo" | "roadmap" | "engineeringDocs", string>
> = {
  studioRepo: STUDIO_REPO_URL,
  monospaceRepo: REPO_URL,
  roadmap: ROADMAP_URL,
  engineeringDocs: ENGINEERING_DOCS_URL,
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function htmlLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

export function renderAboutPreRenderHtml(): string {
  const engineeringParagraphs = ABOUT_ENGINEERING_PARAGRAPHS.map(
    (paragraph) => `        <p>${escapeHtml(paragraph)}</p>`,
  ).join("\n");
  const lines = [
    "    <main>",
    "      <article>",
    `        <h1>${escapeHtml(ABOUT_HEADING)}</h1>`,
    `        <p class="about-cta">${htmlLink(ABOUT_LINKS.studioRepo, ABOUT_VIEW_ON_GITHUB_LABEL)}</p>`,
    `        <p>${escapeHtml(ABOUT_DESCRIPTION)}</p>`,
    `        <h2>${escapeHtml(ABOUT_MONOSPACE_HEADING)}</h2>`,
    `        <p>${escapeHtml(ABOUT_MONOSPACE_INTRO_PREFIX)}${htmlLink(ABOUT_LINKS.monospaceRepo, ABOUT_MONOSPACE_LINK_LABEL)}${escapeHtml(ABOUT_MONOSPACE_INTRO_SUFFIX)}</p>`,
    `        <p class="about-stages">${escapeHtml(ABOUT_STAGES_TEXT)}</p>`,
    `        <p>${escapeHtml(ABOUT_ROADMAP_NOTE_PREFIX)}${htmlLink(ABOUT_LINKS.roadmap, ABOUT_ROADMAP_LINK_LABEL)}</p>`,
    `        <h2>${escapeHtml(ABOUT_ENGINEERING_HEADING)}</h2>`,
    engineeringParagraphs,
    `        <p>${htmlLink(ABOUT_LINKS.engineeringDocs, ABOUT_ENGINEERING_LINK_LABEL)}</p>`,
    "      </article>",
    "    </main>",
  ];
  return lines.join("\n");
}

export function injectAboutPreRenderHtml(html: string): string {
  const rootDiv = '<div id="root"></div>';
  if (!html.includes(rootDiv)) {
    throw new Error(`About pre-render failed: index.html is missing ${rootDiv}`);
  }
  const withRoot = `<div id="root">\n${renderAboutPreRenderHtml()}\n    </div>`;
  return html.replace(rootDiv, withRoot);
}
