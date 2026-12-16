import type {
  Description,
  DiagramSession,
  Footprint,
  OpenSession,
  RenderedPicture,
  WindowRect,
} from "../session/diagram-session.ts";
import { freeDiagramSession } from "../session/diagram-session.ts";
import { footprintRect } from "../canvas/geometry.ts";
import { normalizeNextId, stripNullFields } from "./candidate.ts";
import { collectDiagnostics } from "./diagnostics.ts";

// On an accepted candidate the caller owns `session` and frees it when the session is replaced
// or the page unmounts; a refusal frees its session before returning, so none is handed out.
export type CandidateValidation =
  | { ok: true; description: Description; picture: RenderedPicture; session: DiagramSession }
  | { ok: false; refusedCandidate: string; error: string };

// WindowRect cannot hold more than u16::MAX cells on an axis, and a validation proof only needs to
// exercise the renderer without allocating a multi-billion-cell owners array for a hallucinated
// huge shape.
const MAX_WINDOW_AXIS_CELLS = 65_535;
const MAX_PROOF_CELLS = 4096;

export type ValidationProofRect = { ok: true; rect: WindowRect } | { ok: false; error: string };

// Picks a window over the footprint for the validation-only render: the whole tight box when it
// is small, a bounded sub-rect clipped to the footprint when it is large, and an explicit refusal
// when the footprint span exceeds what WindowRect accepts on an axis.
export function validationProofRect(footprint: Footprint | null): ValidationProofRect {
  if (footprint === null) {
    return { ok: true, rect: { x: 0, y: 0, width: 1, height: 1 } };
  }
  const tight = footprintRect(footprint);
  if (tight === null) {
    return { ok: true, rect: { x: 0, y: 0, width: 1, height: 1 } };
  }
  if (tight.width > MAX_WINDOW_AXIS_CELLS || tight.height > MAX_WINDOW_AXIS_CELLS) {
    return {
      ok: false,
      error: `Candidate footprint spans more than ${MAX_WINDOW_AXIS_CELLS} cells on an axis`,
    };
  }
  if (tight.width * tight.height <= MAX_PROOF_CELLS) {
    return { ok: true, rect: tight };
  }
  const width = Math.min(tight.width, MAX_PROOF_CELLS);
  const height = Math.min(tight.height, Math.max(1, Math.floor(MAX_PROOF_CELLS / width)));
  return { ok: true, rect: { x: tight.x, y: tight.y, width, height } };
}

// Parses, strips the strict-mode nulls the generation schema requires (restoring the format's
// absence), normalizes (A11), diagnoses (A10) and renders a candidate through a session opened
// from it over a bounded proof window of its footprint, only to prove that it renders (A1). The
// picture on screen is rendered when the session is adopted by the viewport window entry point.
// A refusal carries the candidate to send back: the serialized cleaned and normalized description
// when either step applied, otherwise the candidate exactly as received.
export function validateCandidate(
  candidate: string,
  openSession: OpenSession,
): CandidateValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate) as unknown;
  } catch (error) {
    return { ok: false, refusedCandidate: candidate, error: String(error) };
  }

  const cleaned = stripNullFields(parsed);
  const normalized = normalizeNextId(cleaned);
  const refusedCandidate = normalized === parsed ? candidate : JSON.stringify(normalized);

  const problems = collectDiagnostics(normalized);
  if (problems.length > 0) {
    return { ok: false, refusedCandidate, error: problems.join("; ") };
  }

  let session: DiagramSession | null = null;
  try {
    const description = normalized as Description;
    session = openSession(description);
    const proof = validationProofRect(session.footprint());
    if (!proof.ok) {
      freeDiagramSession(session);
      return { ok: false, refusedCandidate, error: proof.error };
    }
    const picture = session.render(proof.rect);
    return { ok: true, description, picture, session };
  } catch (error) {
    freeDiagramSession(session);
    return { ok: false, refusedCandidate, error: String(error) };
  }
}
