import { freeDiagramSession } from "../session/diagram-session.ts";
import type { DiagramSession } from "../session/diagram-session.ts";

export type CandidateStepResult = number | "whole" | null;

// One import of the candidate description into the active session. The candidate session is
// freed exactly once after the transfer, whether the import succeeded, returned null (empty
// candidate) or threw.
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

// Replaces the active session's picture as two recorded steps: clear, then import. On an
// already-empty canvas the clear answers null (no step) and only the import is recorded. If the
// import throws after clear ran, the clear is undone and the import error rethrown; a throwing
// rollback rethrows the rollback error instead. The candidate session is freed exactly once
// either way.
export function replaceWithCandidate(
  session: DiagramSession,
  candidate: DiagramSession,
): CandidateStepResult {
  let cleared: CandidateStepResult | undefined;
  try {
    cleared = session.perform({ kind: "clear" });
  } catch (error) {
    freeDiagramSession(candidate);
    throw error;
  }
  try {
    return importCandidate(session, candidate);
  } catch (error) {
    // Only a recorded clear is rolled back; an already-empty canvas answered null and recorded
    // no step, so undoing would revert an earlier history entry. A throwing rollback propagates
    // its own error instead of `error`.
    if (cleared !== null && cleared !== undefined) {
      session.undo();
    }
    throw error;
  }
}
