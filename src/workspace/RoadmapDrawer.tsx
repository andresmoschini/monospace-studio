import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import { MONOSPACE_SITE_URL, REPO_URL, STUDIO_REPO_URL } from "../config.ts";
import { GitHubIcon } from "../ui/icons.tsx";

export interface RoadmapDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
}

export function RoadmapDrawer({ open, onClose, onOpen }: RoadmapDrawerProps): ReactElement {
  const reopenTabRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevOpenRef = useRef(open);

  useEffect(() => {
    if (prevOpenRef.current === open) {
      return;
    }
    prevOpenRef.current = open;
    if (open) {
      closeBtnRef.current?.focus();
    } else {
      reopenTabRef.current?.focus();
    }
  }, [open]);

  if (!open) {
    return (
      <button
        ref={reopenTabRef}
        type="button"
        className="roadmap-reopen-tab"
        aria-controls="roadmap-drawer"
        aria-expanded={false}
        onClick={onOpen}
      >
        About &amp; Roadmap ◂
      </button>
    );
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
            <h2 id="roadmap-heading">About &amp; Roadmap</h2>
            <p className="roadmap-subtitle">
              Monospace Studio belongs to the{" "}
              <a className="text-link" href={MONOSPACE_SITE_URL} target="_blank" rel="noreferrer">
                Monospace project
              </a>
              , whose stages run in order:
            </p>
          </div>
          <button ref={closeBtnRef} type="button" className="drawer-close-btn" onClick={onClose}>
            Hide ▸
          </button>
        </div>

        <div className="roadmap-scroll">
          <nav className="roadmap-links roadmap-links-top" aria-label="External links">
            <a
              className="roadmap-link-card"
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              title="Open the monospace repository on GitHub"
            >
              <span className="roadmap-link-icon" aria-hidden="true">
                <GitHubIcon />
              </span>
              <span className="roadmap-link-text text-link-mono">andresmoschini/monospace</span>
            </a>
            <a
              className="roadmap-link-card roadmap-link-github"
              href={STUDIO_REPO_URL}
              target="_blank"
              rel="noreferrer"
              title="Open the monospace-studio repository on GitHub"
            >
              <span className="roadmap-link-icon" aria-hidden="true">
                <GitHubIcon />
              </span>
              <span className="roadmap-link-text">View on GitHub</span>
            </a>
          </nav>

          <ol className="roadmap-stages">
            <li className="stage-done">
              <span className="stage-num">1.</span>
              <div>
                <strong>
                  <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
                    monospace core
                  </a>
                </strong>{" "}
                <span className="stage-check">✓</span> — the foundation that every later stage
                builds on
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
                <li>
                  Browser-native diagram rendering and editing via monospace-wasm, with empty-canvas
                  startup, automatic local autosave, and draft recovery.
                </li>
                <li>
                  Prompt-based diagram generation and iterative editing (Modify, Add, and Replace
                  modes) with starter prompt chips, server-enforced profiles (Luna · medium, Luna ·
                  low, Mini · low), and telemetry.
                </li>
                <li>
                  Full manual editing across the editing commands: add boxes, lines, and connectors;
                  select, highlight, move, resize, rotate lines, duplicate, edit box text, change
                  stroke, reorder Z-layers, clear, and delete — all with Undo/Redo.
                </li>
                <li>
                  Connector endpoint editing: attach free ends or retarget attached ends on boxes
                  and lines, pick anchors and exit directions, adjust endpoint positions, offsets,
                  and standoffs, reset endpoints, customize terminal tips/glyphs, and swap ends.
                </li>
                <li>
                  Keyboard shortcuts for editing and history (Arrow move, Shift+Arrow resize, R
                  rotate line, PageUp/PageDown/Home/End layers, Enter edit text, Delete/Backspace,
                  Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl+Y redo, Escape).
                </li>
                <li>
                  Negative-coordinate canvas rendering and scrolling with minimal auto-scroll after
                  accepted generations.
                </li>
                <li>
                  Copy diagrams as Markdown fenced code blocks, share compressed URL links (#d=),
                  and open or save JSON and plain-text files.
                </li>
              </ul>
            </section>

            <section className="roadmap-horizon horizon-next" data-testid="roadmap-next">
              <div className="horizon-head">
                <h3>Next</h3>
                <span className="horizon-tag horizon-tag-next">Up next</span>
              </div>
              <p className="horizon-note">Planned next, not yet available:</p>
              <ul>
                <li>Drag shapes to move them directly on the canvas (#39).</li>
                <li>Drag handles to resize boxes and lines (#40).</li>
                <li>
                  Drag connector endpoints to attach, retarget, or adjust offsets on the canvas.
                </li>
                <li>
                  Keyboard ergonomics and terminal parity (Tab/Shift+Tab selection cycling,
                  single-key shortcuts for duplicate and swap, and an in-app shortcut cheat sheet).
                </li>
                <li>Canvas UX polish (pan by dragging and alignment helpers).</li>
              </ul>
            </section>

            <section className="roadmap-horizon horizon-later" data-testid="roadmap-later">
              <div className="horizon-head">
                <h3>Later</h3>
                <span className="horizon-tag horizon-tag-later">Future</span>
              </div>
              <p className="horizon-note">Longer-term goals:</p>
              <ul>
                <li>Multi-selection and batch actions (move, delete, align, and group shapes).</li>
                <li>
                  Richer diagram primitives (box fills, standalone text labels, and custom connector
                  waypoints — requires monospace core extensions).
                </li>
                <li>Export diagrams as SVG and PNG images.</li>
                <li>Generation latency measurement and Worker resilience improvements (#21).</li>
                <li>Cloud diagram library and real-time collaboration.</li>
              </ul>
            </section>
          </div>
        </div>
      </aside>
    </>
  );
}
