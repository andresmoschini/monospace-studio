import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactElement } from "react";
import { MonospaceSession } from "monospace-wasm";
import type { Description, RenderedPicture } from "monospace-wasm";
import { drawing } from "./drawing.ts";
import { generateFromPrompt, RENDER_WINDOW as WINDOW } from "./generate.ts";
import type { GenerationTelemetry } from "./generate.ts";
const ZOOM_LEVELS = [75, 100, 125, 150] as const;
const REPO_URL = "https://github.com/andresmoschini/monospace";
const STUDIO_REPO_URL = "https://github.com/andresmoschini/monospace-studio";
const DOCS_URL = "https://github.com/andresmoschini/monospace-studio#readme";
const LIVE_URL = "https://monospace-studio.andresmoschini.workers.dev/";
const SHIPMAS_URL = "https://merryshipmas.com/";

interface RenderOutcome {
  picture: RenderedPicture | null;
  error: string | null;
  // `owners[row][column]` is the id of the shape that decided that cell, kept as delivered for the
  // increments that interact with the drawing. Empty cells are `null`, as typed (the boundary
  // serialize-as-null fix for andresmoschini/monospace#464 landed in v0.1.10).
  owners: RenderedPicture["owners"];
}

function freeSession(session: MonospaceSession | null): void {
  if (session !== null) {
    session.free();
  }
}

// Opens a description as a session and renders it into the current window. A refusal becomes
// the visible notice the page shows instead of a blank screen: the received error, converted
// to a string, with no picture, no owners and no live session to report.
function openSession(description: Description): {
  session: MonospaceSession | null;
  outcome: RenderOutcome;
} {
  let session: MonospaceSession | null = null;
  try {
    session = MonospaceSession.open(description);
    const picture = session.render(WINDOW);
    return { session, outcome: { picture, error: null, owners: picture.owners } };
  } catch (error) {
    freeSession(session);
    return { session: null, outcome: { picture: null, error: String(error), owners: [] } };
  }
}

function isMobileViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 767px)").matches
  );
}

function buildColumnRuler(width: number): { labels: string; ticks: string } {
  const labelChars = Array.from({ length: width }, () => " ");
  const tickChars = Array.from({ length: width }, (_, index) => {
    if (index % 10 === 0) return "|";
    if (index % 5 === 0) return ":";
    return ".";
  });

  for (let col = 0; col < width; col += 10) {
    const text = String(col);
    for (let i = 0; i < text.length && col + i < width; i += 1) {
      labelChars[col + i] = text[i] ?? " ";
    }
  }

  const endLabel = String(width);
  const endStart = Math.max(0, width - endLabel.length);
  for (let i = 0; i < endLabel.length; i += 1) {
    labelChars[endStart + i] = endLabel[i] ?? " ";
  }
  tickChars[width - 1] = "|";

  return { labels: labelChars.join(""), ticks: tickChars.join("") };
}

function buildRowRuler(height: number): string {
  const lines: string[] = [];
  for (let row = 0; row < height; row += 1) {
    if (row % 5 === 0) {
      lines.push(`${String(row).padStart(2, " ")} -`);
    } else if (row === height - 1) {
      lines.push(`${String(height).padStart(2, " ")} -`);
    } else {
      lines.push("   .");
    }
  }
  return lines.join("\n");
}

const COLUMN_RULER = buildColumnRuler(WINDOW.width);
const ROW_RULER = buildRowRuler(WINDOW.height);

interface GhostTool {
  id: string;
  icon: string;
  label: string;
  badge: "NEXT" | "LATER";
  horizon: "next" | "later";
  hint: string;
}

const COMING_NEXT_TOOLS: readonly GhostTool[] = [
  {
    id: "open-save",
    icon: "📂",
    label: "Open/Save JSON / TXT",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: open and save JSON and plain-text diagram files.",
  },
  {
    id: "select-move",
    icon: "⬈",
    label: "Select & Move",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: select and move shapes directly on the canvas.",
  },
  {
    id: "undo-redo",
    icon: "⤺",
    label: "Undo / ⤻ Redo",
    badge: "NEXT",
    horizon: "next",
    hint: "Planned next: step backward and forward through edits.",
  },
];

const LATER_TOOLS: readonly GhostTool[] = [
  {
    id: "draw-shape",
    icon: "✏",
    label: "Draw Shape",
    badge: "LATER",
    horizon: "later",
    hint: "Longer-term goal: richer shape editing controls.",
  },
  {
    id: "text-tool",
    icon: "T",
    label: "Text Tool",
    badge: "LATER",
    horizon: "later",
    hint: "Longer-term goal: direct text placement with keyboard parity.",
  },
];

export default function App(): ReactElement {
  // The active session is held in a ref as the single owner of the diagram. It is opened by the
  // layout effect below — never in a state initializer, whose double invocation under StrictMode
  // would open a session nothing frees — and freed on unmount or replacement (see replaceSession).
  const sessionRef = useRef<MonospaceSession | null>(null);
  const mountedRef = useRef<boolean>(false);
  const [outcome, setOutcome] = useState<RenderOutcome>({ picture: null, error: null, owners: [] });
  const [prompt, setPrompt] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<GenerationTelemetry | null>(null);
  const [roadmapOpen, setRoadmapOpen] = useState<boolean>(() => !isMobileViewport());
  const [zoomIndex, setZoomIndex] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [shareCopied, setShareCopied] = useState<boolean>(false);
  const [diagramCopied, setDiagramCopied] = useState<boolean>(false);
  const [highlightedHorizon, setHighlightedHorizon] = useState<"next" | "later" | null>(null);

  const shareTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const zoomPercent = ZOOM_LEVELS[zoomIndex] ?? 100;
  const zoomScale = zoomPercent / 100;
  const rowCount = outcome.owners.length || WINDOW.height;
  const colCount = outcome.owners[0]?.length ?? WINDOW.width;

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Opens the initial session before the first paint, so the picture (or the error notice) is
  // already in place when the page shows. The cleanup frees the active session; under
  // StrictMode the simulated unmount frees the first session and the remount effect finds the
  // ref empty and reopens, so every open is matched by exactly one free and no call ever
  // lands on a freed instance.
  useLayoutEffect(() => {
    mountedRef.current = true;
    if (sessionRef.current === null) {
      const opened = openSession(drawing);
      sessionRef.current = opened.session;
      setOutcome(opened.outcome);
    }
    return () => {
      mountedRef.current = false;
      freeSession(sessionRef.current);
      sessionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!roadmapOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setRoadmapOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [roadmapOpen]);

  function handleCycleZoom(): void {
    setZoomIndex((current) => (current + 1) % ZOOM_LEVELS.length);
  }

  function handleGhostToolClick(horizon: "next" | "later"): void {
    setRoadmapOpen(true);
    setHighlightedHorizon(horizon);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedHorizon(null);
    }, 1800);
  }

  // Single session-replacement path, and atomic: the new session is rendered first, and only
  // a successful render swaps it in — the previous session is freed, the stored picture is
  // replaced, and session-scoped UI resets (any active alert clears and the generation
  // telemetry badge drops, unless the caller sets its own right after). A render refusal
  // frees the failed session and keeps the previous session, picture and badge untouched,
  // showing the error as the alert instead; it answers false so the caller can tell.
  function replaceSession(next: MonospaceSession): boolean {
    const previous = sessionRef.current;
    let picture: RenderedPicture;
    try {
      picture = next.render(WINDOW);
    } catch (error) {
      if (previous !== next) {
        freeSession(next);
      }
      setOutcome((current) => ({ ...current, error: String(error) }));
      return false;
    }
    if (previous !== next) {
      sessionRef.current = next;
      freeSession(previous);
    }
    setOutcome({ picture, error: null, owners: picture.owners });
    setGenerationError(null);
    setTelemetry(null);
    return true;
  }

  async function handleGenerateSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isGenerating) {
      return;
    }
    if (prompt.trim().length === 0) {
      setGenerationError("Prompt must be 1 to 1000 characters");
      return;
    }

    setIsGenerating(true);
    setGenerationError(null);
    try {
      const result = await generateFromPrompt(prompt);
      if (!mountedRef.current) {
        // Unmounted while the generation was in flight: no cleanup will run again for the
        // accepted session, so free it here instead of storing it on a dead component.
        if (result.status === "success") {
          freeSession(result.session);
        }
        return;
      }
      if (result.status === "success") {
        if (replaceSession(result.session)) {
          setTelemetry(result.telemetry);
        }
      } else {
        // A8/A7: the previous picture and telemetry badge stay untouched on any failure.
        setGenerationError(result.error);
      }
    } catch (error) {
      if (mountedRef.current) {
        setGenerationError(String(error));
      }
    } finally {
      if (mountedRef.current) {
        setIsGenerating(false);
      }
    }
  }

  function handleShare(): void {
    const shareUrl =
      typeof window !== "undefined" && window.location.protocol.startsWith("http")
        ? window.location.href
        : LIVE_URL;

    const markCopied = (): void => {
      setShareCopied(true);
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
      shareTimerRef.current = window.setTimeout(() => {
        setShareCopied(false);
      }, 2000);
    };

    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(shareUrl).then(markCopied, markCopied);
      return;
    }
    markCopied();
  }

  function handleCopyDiagram(): void {
    if (outcome.picture === null) return;
    const text = outcome.picture.text;

    const markCopied = (): void => {
      setDiagramCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setDiagramCopied(false);
      }, 2000);
    };

    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(text).then(markCopied, markCopied);
      return;
    }
    markCopied();
  }

  const canvasStyle = {
    "--zoom": String(zoomScale),
  } as CSSProperties;

  return (
    <div className="studio-shell">
      <header className="top-bar">
        <div className="top-bar-left">
          <span className="brand-mark" aria-hidden="true">
            ┌┐
          </span>
          <h1 className="brand-title">Monospace Studio</h1>
          <a className="shipmas-badge" href={SHIPMAS_URL} target="_blank" rel="noreferrer">
            Merry Shipmas &apos;26
          </a>
          <span
            className={`status-pill ${outcome.error !== null ? "status-pill-error" : "status-pill-live"}`}
          >
            <span className="status-dot" aria-hidden="true">
              ●
            </span>{" "}
            {outcome.error !== null ? "WASM Error" : "WASM Live"}
          </span>
        </div>

        <div className="top-bar-right">
          <button
            type="button"
            className={`roadmap-toggle ${roadmapOpen ? "is-open" : ""}`}
            aria-expanded={roadmapOpen}
            aria-controls="roadmap-drawer"
            onClick={() => setRoadmapOpen((open) => !open)}
          >
            <span className="roadmap-toggle-full">Roadmap · Next: Open/Save ➔</span>
            <span className="roadmap-toggle-compact">Roadmap</span>
            <span className="roadmap-chevron" aria-hidden="true">
              {roadmapOpen ? "▾" : "▸"}
            </span>
          </button>

          <div className="top-bar-links">
            <button
              type="button"
              className="top-action-btn"
              title="Copy Monospace Studio URL to share the web app"
              onClick={handleShare}
            >
              {shareCopied ? "Studio link copied" : "Share studio"}
            </button>
            <a className="text-link top-bar-link" href={DOCS_URL} target="_blank" rel="noreferrer">
              Docs
            </a>
            <a
              className="text-link text-link-mono top-bar-link"
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
            >
              andresmoschini/monospace
            </a>
          </div>
        </div>
      </header>

      <div className="studio-body">
        <nav className="toolbar" aria-label="Editor tools">
          <div className="toolbar-section">
            <p className="toolbar-heading">Canvas</p>
            <button
              type="button"
              className={`tool-btn ${diagramCopied ? "is-active" : ""}`}
              disabled={outcome.picture === null}
              onClick={handleCopyDiagram}
              title="Copy diagram as text"
            >
              <span className="tool-icon" aria-hidden="true">
                ⧉
              </span>
              <span className="tool-label">
                {diagramCopied ? "Copied as text" : "Copy diagram as text"}
              </span>
            </button>

            <button
              type="button"
              className="tool-btn"
              onClick={handleCycleZoom}
              title="Cycle canvas zoom level (75%, 100%, 125%, 150%)"
            >
              <span className="tool-icon" aria-hidden="true">
                ⊕
              </span>
              <span className="tool-label">Zoom ({zoomPercent}%)</span>
            </button>

            <button
              type="button"
              className={`tool-btn ${showGrid ? "is-active" : ""}`}
              aria-pressed={showGrid}
              onClick={() => setShowGrid((visible) => !visible)}
              title="Toggle drafting dot grid and cell rulers"
            >
              <span className="tool-icon" aria-hidden="true">
                ⊞
              </span>
              <span className="tool-label">Grid &amp; Rulers</span>
            </button>
          </div>

          <div className="toolbar-section toolbar-section-ghost">
            <p className="toolbar-heading">Coming Next</p>
            {COMING_NEXT_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="tool-btn tool-btn-ghost"
                aria-disabled="true"
                title={tool.hint}
                onClick={() => handleGhostToolClick(tool.horizon)}
              >
                <span className="tool-icon" aria-hidden="true">
                  {tool.icon}
                </span>
                <span className="tool-label">{tool.label}</span>
                <span className="tool-badge tool-badge-next">{tool.badge}</span>
              </button>
            ))}
          </div>

          <div className="toolbar-section toolbar-section-ghost">
            <p className="toolbar-heading">Later</p>
            {LATER_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="tool-btn tool-btn-ghost tool-btn-later"
                aria-disabled="true"
                title={tool.hint}
                onClick={() => handleGhostToolClick(tool.horizon)}
              >
                <span className="tool-icon" aria-hidden="true">
                  {tool.icon}
                </span>
                <span className="tool-label">{tool.label}</span>
                <span className="tool-badge tool-badge-later">{tool.badge}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="canvas-column">
          <form
            className="prompt-bar"
            onSubmit={(event) => {
              void handleGenerateSubmit(event);
            }}
            aria-busy={isGenerating}
          >
            <div className="prompt-bar-main">
              <label className="prompt-label" htmlFor="diagram-prompt">
                ✨ Describe a diagram
              </label>
              <textarea
                id="diagram-prompt"
                className="prompt-input"
                rows={2}
                maxLength={1000}
                disabled={isGenerating}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="A login box with a field above a button, both inside a frame"
              />
              <button type="submit" className="prompt-submit" disabled={isGenerating}>
                {isGenerating ? "Generating…" : "Generate diagram"}
              </button>
              {telemetry !== null ? (
                <span className="generation-telemetry" data-testid="generation-telemetry">
                  ✨ {telemetry.model} · {telemetry.latencyMs} ms ·{" "}
                  {telemetry.tokensPerSec === null
                    ? "tokens/s n/a"
                    : `${String(telemetry.tokensPerSec)} tokens/s`}
                </span>
              ) : null}
            </div>
            {isGenerating ? (
              <p className="prompt-loading" role="status">
                Generating your diagram…
              </p>
            ) : null}
            {generationError !== null ? (
              <p className="prompt-error" role="alert">
                {generationError}
              </p>
            ) : null}
          </form>

          <main className={`canvas-viewport ${showGrid ? "has-grid" : ""}`}>
            {outcome.error !== null ? (
              <div className="canvas-error-wrap">
                <p className="render-error" role="alert">
                  {outcome.error}
                </p>
              </div>
            ) : null}

            {outcome.picture !== null ? (
              <div
                className={`canvas-grid ${showGrid ? "show-rulers" : "hide-rulers"}`}
                style={canvasStyle}
              >
                {showGrid ? (
                  <>
                    <div className="ruler-corner" aria-hidden="true">
                      0,0
                    </div>
                    <div className="ruler-x" aria-hidden="true">
                      <div>{COLUMN_RULER.labels}</div>
                      <div className="ruler-x-ticks">{COLUMN_RULER.ticks}</div>
                    </div>
                    <div className="ruler-y" aria-hidden="true">
                      {ROW_RULER}
                    </div>
                  </>
                ) : null}

                <div className="diagram-surface">
                  <pre className="diagram-canvas" data-testid="diagram-output">
                    {outcome.picture.text}
                  </pre>
                </div>
              </div>
            ) : null}
          </main>
        </div>

        {roadmapOpen ? (
          <>
            <div
              className="drawer-backdrop"
              aria-hidden="true"
              onClick={() => setRoadmapOpen(false)}
            />
            <aside
              id="roadmap-drawer"
              className="roadmap-drawer"
              data-testid="roadmap"
              aria-labelledby="roadmap-heading"
            >
              <div className="roadmap-header">
                <div>
                  <h2 id="roadmap-heading">Roadmap</h2>
                  <p className="roadmap-subtitle">
                    Monospace Studio belongs to the{" "}
                    <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
                      monospace project
                    </a>
                    , whose stages run in order:
                  </p>
                </div>
                <button
                  type="button"
                  className="drawer-close-btn"
                  aria-label="Close roadmap"
                  onClick={() => setRoadmapOpen(false)}
                >
                  ×
                </button>
              </div>

              <div className="roadmap-scroll">
                <ol className="roadmap-stages">
                  <li className="stage-done">
                    <span className="stage-num">1.</span>
                    <div>
                      <strong>core</strong> <span className="stage-check">✓</span> — the foundation
                      that every later stage builds on
                    </div>
                  </li>
                  <li className="stage-done">
                    <span className="stage-num">2.</span>
                    <div>
                      <strong>CLI</strong> <span className="stage-check">✓</span> — the command-line
                      tools
                    </div>
                  </li>
                  <li className="stage-done">
                    <span className="stage-num">3.</span>
                    <div>
                      <strong>terminal editor</strong> <span className="stage-check">✓</span> —
                      editing in a terminal
                    </div>
                  </li>
                  <li className="stage-done">
                    <span className="stage-num">4.</span>
                    <div>
                      <strong>WebAssembly</strong> <span className="stage-check">✓</span> — the
                      renderer compiled for the browser
                    </div>
                  </li>
                  <li className="stage-current">
                    <span className="stage-num">5.</span>
                    <div>
                      <strong>web app</strong>{" "}
                      <span className="stage-current-pill">Current Stage 🚀</span> — Monospace
                      Studio is the beginning of this stage
                    </div>
                  </li>
                </ol>

                <div className="roadmap-horizons">
                  <section className="roadmap-horizon horizon-now" data-testid="roadmap-now">
                    <div className="horizon-head">
                      <h3>Now</h3>
                      <span className="horizon-tag horizon-tag-now">Live</span>
                    </div>
                    <ul>
                      <li>
                        Rendering the initial typed diagram in the browser through monospace-wasm.
                      </li>
                      <li>Generating a diagram from a written prompt through the Worker.</li>
                    </ul>
                  </section>

                  <section
                    className={`roadmap-horizon horizon-next ${highlightedHorizon === "next" ? "is-highlighted" : ""}`}
                    data-testid="roadmap-next"
                  >
                    <div className="horizon-head">
                      <h3>Next</h3>
                      <span className="horizon-tag horizon-tag-next">Up next</span>
                    </div>
                    <p className="horizon-note">Planned next, not yet available:</p>
                    <ul>
                      <li>Opening and saving JSON and plain-text files.</li>
                      <li>Interactive editing: select and move shapes, with undo and redo.</li>
                    </ul>
                  </section>

                  <section
                    className={`roadmap-horizon horizon-later ${highlightedHorizon === "later" ? "is-highlighted" : ""}`}
                    data-testid="roadmap-later"
                  >
                    <div className="horizon-head">
                      <h3>Later</h3>
                      <span className="horizon-tag horizon-tag-later">Future</span>
                    </div>
                    <p className="horizon-note">Longer-term goals:</p>
                    <ul>
                      <li>Richer shape editing controls.</li>
                      <li>Keyboard parity with the terminal editor.</li>
                    </ul>
                  </section>
                </div>

                <p className="roadmap-repo-link">
                  Follow the project in the{" "}
                  <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
                    monospace repository on GitHub
                  </a>
                  .
                </p>
              </div>
            </aside>
          </>
        ) : null}
      </div>

      <footer className="status-bar">
        <div className="status-bar-left">
          {outcome.picture !== null ? (
            <span className="status-item" data-testid="owners-summary">
              Owners tracked: {outcome.owners.length} rows x {outcome.owners[0]?.length ?? 0}{" "}
              columns.
            </span>
          ) : (
            <span className="status-item">No rendered diagram</span>
          )}
          <span className="status-sep" aria-hidden="true">
            |
          </span>
          <span className="status-item status-mono">
            {rowCount} × {colCount}
          </span>
        </div>

        <div className="status-bar-right">
          <span className="status-item status-engine">
            Engine: monospace-wasm ({outcome.error !== null ? "error" : "active"})
          </span>
          <span className="status-sep" aria-hidden="true">
            |
          </span>
          <a
            className="text-link text-link-mono status-bar-link"
            href={STUDIO_REPO_URL}
            target="_blank"
            rel="noreferrer"
          >
            andresmoschini/monospace-studio
          </a>
        </div>
      </footer>
    </div>
  );
}
