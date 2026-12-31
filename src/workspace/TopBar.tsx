import type { ReactElement } from "react";
import { DOCS_URL, REPO_URL, SHIPMAS_URL } from "../config.ts";
import { ShareIcon } from "../ui/icons.tsx";

export interface TopBarProps {
  hasError: boolean;
  roadmapOpen: boolean;
  shareDisabled: boolean;
  onToggleRoadmap: () => void;
  onShare: () => void;
}

export function TopBar({
  hasError,
  roadmapOpen,
  shareDisabled,
  onToggleRoadmap,
  onShare,
}: TopBarProps): ReactElement {
  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <span className="brand-mark" aria-hidden="true">
          ┌┐
        </span>
        <h1 className="brand-title">Monospace Studio</h1>
        <a className="shipmas-badge" href={SHIPMAS_URL} target="_blank" rel="noreferrer">
          Merry Shipmas &apos;26
        </a>
        <span className={`status-pill ${hasError ? "status-pill-error" : "status-pill-live"}`}>
          <span className="status-dot" aria-hidden="true">
            ●
          </span>{" "}
          {hasError ? "WASM Error" : "WASM Live"}
        </span>
      </div>

      <div className="top-bar-right">
        <button
          type="button"
          className={`roadmap-toggle ${roadmapOpen ? "is-open" : ""}`}
          aria-expanded={roadmapOpen}
          aria-controls="roadmap-drawer"
          onClick={onToggleRoadmap}
        >
          <span className="roadmap-toggle-full">Roadmap · Next: more editing ➔</span>
          <span className="roadmap-toggle-compact">Roadmap</span>
          <span className="roadmap-chevron" aria-hidden="true">
            {roadmapOpen ? "▾" : "▸"}
          </span>
        </button>

        <div className="top-bar-links">
          <button
            type="button"
            className="top-action-btn"
            title="Copy a shareable link with the current diagram"
            disabled={shareDisabled}
            onClick={onShare}
          >
            <ShareIcon />
            <span>Share</span>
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
  );
}
