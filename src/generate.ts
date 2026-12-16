import type {
  Description,
  DiagramSession,
  Footprint,
  OpenSession,
  RenderedPicture,
  WindowRect,
} from "./session/diagram-session.ts";
import { freeDiagramSession } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import type { GenerationTelemetry } from "../shared/generate-contract.ts";
import { footprintRect } from "./canvas/geometry.ts";
import {
  isFiniteNumber,
  isRecord,
  normalizeNextId,
  stripNullFields,
} from "./generation/candidate.ts";
import { collectDiagnostics } from "./generation/diagnostics.ts";

// On an accepted candidate the caller owns `session` and frees it when the session is replaced
// or the page unmounts; a refusal frees its session before returning, so none is handed out.
export type CandidateValidation =
  | { ok: true; description: Description; picture: RenderedPicture; session: DiagramSession }
  | { ok: false; refusedCandidate: string; error: string };

export type GenerationOutcome =
  | {
      status: "success";
      picture: RenderedPicture;
      session: DiagramSession;
      telemetry: GenerationTelemetry;
    }
  | { status: "error"; error: string };

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

interface RepairRequest {
  candidate: string;
  error: string;
}

const GENERATE_ENDPOINT = "/api/generate";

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
  openSession: OpenSession = openWasmSession,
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

type CandidateResponse =
  { ok: true; candidate: string; telemetry: GenerationTelemetry } | { ok: false; error: string };

function parseTelemetry(value: unknown): GenerationTelemetry | null {
  if (!isRecord(value) || typeof value.model !== "string" || !isFiniteNumber(value.latencyMs)) {
    return null;
  }
  const tokensPerSec =
    value.tokensPerSec === null || value.tokensPerSec === undefined
      ? null
      : isFiniteNumber(value.tokensPerSec)
        ? value.tokensPerSec
        : Number.NaN;
  if (Number.isNaN(tokensPerSec)) {
    return null;
  }
  return { model: value.model, latencyMs: value.latencyMs, tokensPerSec };
}

async function requestCandidate(
  prompt: string,
  repair: RepairRequest | undefined,
  fetchFn: FetchFn,
): Promise<CandidateResponse> {
  let response: Response;
  try {
    response = await fetchFn(GENERATE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(repair === undefined ? { prompt } : { prompt, repair }),
    });
  } catch {
    return { ok: false, error: "Generation failed: could not reach the generation service." };
  }

  if (!response.ok) {
    let serverError: string | null = null;
    try {
      const body = (await response.json()) as unknown;
      if (isRecord(body) && typeof body.error === "string" && body.error.length > 0) {
        serverError = body.error;
      }
    } catch {
      serverError = null;
    }
    return {
      ok: false,
      error: serverError ?? `Generation failed with status ${String(response.status)}.`,
    };
  }

  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch {
    return { ok: false, error: "Generation failed: the server returned an invalid response." };
  }

  if (!isRecord(body) || typeof body.candidate !== "string") {
    return { ok: false, error: "Generation failed: the server returned an invalid response." };
  }
  const telemetry = parseTelemetry(body.telemetry);
  if (telemetry === null) {
    return { ok: false, error: "Generation failed: the server returned an invalid response." };
  }
  return { ok: true, candidate: body.candidate, telemetry };
}

// A1/A7: one initial request and at most one repair round. The picture, session and telemetry
// in a success come from the response that produced the accepted candidate, and ownership of
// the session passes to the caller.
export async function generateFromPrompt(
  prompt: string,
  fetchFn: FetchFn = fetch,
  openSession: OpenSession = openWasmSession,
): Promise<GenerationOutcome> {
  const first = await requestCandidate(prompt, undefined, fetchFn);
  if (!first.ok) {
    return { status: "error", error: first.error };
  }

  const validated = validateCandidate(first.candidate, openSession);
  if (validated.ok) {
    return {
      status: "success",
      picture: validated.picture,
      session: validated.session,
      telemetry: first.telemetry,
    };
  }

  const repaired = await requestCandidate(
    prompt,
    { candidate: validated.refusedCandidate, error: validated.error },
    fetchFn,
  );
  if (!repaired.ok) {
    return { status: "error", error: repaired.error };
  }

  const revalidated = validateCandidate(repaired.candidate, openSession);
  if (revalidated.ok) {
    return {
      status: "success",
      picture: revalidated.picture,
      session: revalidated.session,
      telemetry: repaired.telemetry,
    };
  }

  return { status: "error", error: revalidated.error };
}
