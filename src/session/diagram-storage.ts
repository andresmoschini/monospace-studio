import type { DiagramSession } from "./diagram-session.ts";

// Spec 0027: one versioned localStorage key holds exactly the active diagram's serialized
// description. Every operation is best-effort and never throws: a denied or full storage must
// leave the editor fully usable with no alert.
export const DIAGRAM_STORAGE_KEY = "monospace-studio.diagram.v1";

export function readDiagramDraft(): string | null {
  try {
    return window.localStorage.getItem(DIAGRAM_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeDiagramDraft(serialized: string): void {
  try {
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, serialized);
  } catch {
    // Best effort: quota, private-mode denial or missing storage never breaks editing.
  }
}

export function removeDiagramDraft(): void {
  try {
    window.localStorage.removeItem(DIAGRAM_STORAGE_KEY);
  } catch {
    // Best effort cleanup.
  }
}

// Spec 0027: write exactly `session.serialize()` after a successful visible change. The storage
// helper swallows storage failures; a serialize throw also stays silent.
export function persistSessionDraft(session: DiagramSession): void {
  let serialized: string;
  try {
    serialized = session.serialize();
  } catch {
    return;
  }
  writeDiagramDraft(serialized);
}
