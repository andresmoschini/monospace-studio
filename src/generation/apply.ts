import { freeDiagramSession } from "../session/diagram-session.ts";
import type { DiagramSession, PerformResult } from "../session/diagram-session.ts";

export type CandidateStepResult = PerformResult;

// One import of the candidate description into the active session. The candidate session is
// freed exactly once after the transfer, whether the import applied, was a noop, returned
// invalid, or threw.
export function importCandidate(
  session: DiagramSession,
  candidate: DiagramSession,
): CandidateStepResult {
  try {
    return session.perform({ kind: "import", diagram: candidate.describe() });
  } finally {
    freeDiagramSession(candidate);
  }
}

// Replaces the active session's picture as one atomic batch (`clear` then `import`), recording a
// single Undo/Redo step. If `batch` returns `invalid` or throws, monospace-wasm leaves the prior
// diagram and history untouched. The candidate session is freed exactly once on every path.
export function replaceWithCandidate(
  session: DiagramSession,
  candidate: DiagramSession,
): CandidateStepResult {
  try {
    return session.perform({
      kind: "batch",
      commands: [{ kind: "clear" }, { kind: "import", diagram: candidate.describe() }],
    });
  } finally {
    freeDiagramSession(candidate);
  }
}
