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

// Replaces the active session's picture as two recorded steps: clear, then import (migrated to
// atomic `batch([clear, import])` in the subsequent commit). On an already-empty canvas the clear
// answers `noop` and only the import is recorded. If the import returns `invalid` or throws after
// `clear` applied, the clear is undone; the candidate session is freed exactly once either way.
export function replaceWithCandidate(
  session: DiagramSession,
  candidate: DiagramSession,
): CandidateStepResult {
  let cleared: PerformResult;
  try {
    cleared = session.perform({ kind: "clear" });
  } catch (error) {
    freeDiagramSession(candidate);
    throw error;
  }
  if (cleared.kind === "invalid") {
    freeDiagramSession(candidate);
    return cleared;
  }
  try {
    const imported = importCandidate(session, candidate);
    if (imported.kind === "invalid") {
      if (cleared.kind === "applied") {
        session.undo();
      }
      return imported;
    }
    if (imported.kind === "noop" && cleared.kind === "applied") {
      return cleared;
    }
    return imported;
  } catch (error) {
    // Only a recorded clear is rolled back; an already-empty canvas answered `noop` and recorded
    // no step, so undoing would revert an earlier history entry. A throwing rollback propagates
    // its own error instead of `error`.
    if (cleared.kind === "applied") {
      session.undo();
    }
    throw error;
  }
}
