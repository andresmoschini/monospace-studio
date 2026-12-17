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
// already-empty canvas the clear answers null (no step) and only the import is recorded. The
// candidate session is freed exactly once either way.
export function replaceWithCandidate(
  session: DiagramSession,
  candidate: DiagramSession,
): CandidateStepResult {
  try {
    session.perform({ kind: "clear" });
  } catch (error) {
    freeDiagramSession(candidate);
    throw error;
  }
  return importCandidate(session, candidate);
}
