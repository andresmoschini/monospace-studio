import type { ReactElement } from "react";
import { REPO_URL } from "../config.ts";

export interface RoadmapDrawerProps {
  open: boolean;
  highlightedHorizon: "next" | "later" | null;
  onClose: () => void;
}

export function RoadmapDrawer({
  open,
  highlightedHorizon,
  onClose,
}: RoadmapDrawerProps): ReactElement | null {
  if (!open) {
    return null;
  }

  return (
    <>
      <div className="drawer-backdrop" aria-hidden="true" onClick={onClose} />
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
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="roadmap-scroll">
          <ol className="roadmap-stages">
            <li className="stage-done">
              <span className="stage-num">1.</span>
              <div>
                <strong>core</strong> <span className="stage-check">✓</span> — the foundation that
                every later stage builds on
              </div>
            </li>
            <li className="stage-done">
              <span className="stage-num">2.</span>
              <div>
                <strong>CLI</strong> <span className="stage-check">✓</span> — the command-line tools
              </div>
            </li>
            <li className="stage-done">
              <span className="stage-num">3.</span>
              <div>
                <strong>terminal editor</strong> <span className="stage-check">✓</span> — editing in
                a terminal
              </div>
            </li>
            <li className="stage-done">
              <span className="stage-num">4.</span>
              <div>
                <strong>WebAssembly</strong> <span className="stage-check">✓</span> — the renderer
                compiled for the browser
              </div>
            </li>
            <li className="stage-current">
              <span className="stage-num">5.</span>
              <div>
                <strong>web app</strong>{" "}
                <span className="stage-current-pill">Current Stage 🚀</span> — Monospace Studio is
                the beginning of this stage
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
                <li>Rendering and editing diagrams in the browser through monospace-wasm.</li>
                <li>
                  Starting a new empty diagram with automatic browser autosave and draft recovery.
                </li>
                <li>
                  Generating and iteratively editing diagrams from a written prompt through the
                  Worker with Modify, Add, and Replace modes, starter prompt chips, and
                  Enter-to-submit.
                </li>
                <li>
                  Choosing a server-enforced generation profile (Luna · medium, Luna · low, Mini ·
                  low) and showing profile and effort in telemetry.
                </li>
                <li>Undo and redo a generation or edit.</li>
                <li>Clear the canvas (undo restores it).</li>
                <li>
                  Selecting, moving, adding boxes and connectors, duplicating, editing box text, and
                  deleting shapes directly on the canvas, with undo and redo.
                </li>
                <li>Changing the selected shape&apos;s stroke from the toolbar.</li>
                <li>
                  Editing a selected connector&apos;s endpoint anchors, exit directions, terminal
                  tips, custom glyph and swapped ends.
                </li>
                <li>
                  Essential keyboard shortcuts (Arrow move, Enter edit text, Delete/Backspace,
                  Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape).
                </li>
                <li>Highlight the selection on the canvas.</li>
                <li>
                  Negative-coordinate rendering and scrolling, with minimal auto-scroll after an
                  accepted generation.
                </li>
                <li>
                  Copy diagrams as Markdown fenced code blocks and share diagram links via
                  compressed URL hashes.
                </li>
                <li>Opening and saving JSON and plain-text files.</li>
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
                <li>Drag shapes to move them (#39).</li>
                <li>Drag shapes to resize them (#40).</li>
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
                <li>
                  Remaining editing commands (#41): z-order, rotate line, reset/move endpoint, and
                  more.
                </li>
                <li>Keyboard parity with the terminal editor.</li>
                <li>Latency measurement improvements (#21).</li>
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
  );
}
