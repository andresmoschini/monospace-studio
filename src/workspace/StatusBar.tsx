import type { ReactElement } from "react";
import { STUDIO_REPO_URL } from "../config.ts";

export interface OwnersSummary {
  rows: number;
  columns: number;
  originX: number;
  originY: number;
}

export interface StatusBarProps {
  ownersSummary: OwnersSummary | null;
  rowCount: number;
  colCount: number;
  originX: number;
  originY: number;
  hasError: boolean;
}

export function StatusBar({
  ownersSummary,
  rowCount,
  colCount,
  originX,
  originY,
  hasError,
}: StatusBarProps): ReactElement {
  return (
    <footer className="status-bar">
      <div className="status-bar-left">
        {ownersSummary !== null ? (
          <span className="status-item" data-testid="owners-summary">
            Owners tracked: {ownersSummary.rows} rows x {ownersSummary.columns} columns at origin (
            {ownersSummary.originX}, {ownersSummary.originY}).
          </span>
        ) : (
          <span className="status-item">No rendered diagram</span>
        )}
        <span className="status-sep" aria-hidden="true">
          |
        </span>
        <span className="status-item status-mono">
          {rowCount} × {colCount} @ ({originX}, {originY})
        </span>
      </div>

      <div className="status-bar-right">
        <span className="status-item status-engine">
          Engine: monospace-wasm ({hasError ? "error" : "active"})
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
  );
}
