import type { DiagramSession, OpenSession, RenderedPicture } from "../session/diagram-session.ts";
import { isGenerationProfile } from "../../shared/generate-contract.ts";
import type {
  GenerateRequestBody,
  GenerationProfile,
  GenerationTelemetry,
  OccupiedRect,
} from "../../shared/generate-contract.ts";
import { isFiniteNumber, isRecord } from "./candidate.ts";
import { validateCandidate } from "./validate.ts";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface GenerationClientDeps {
  fetchFn: FetchFn;
  openSession: OpenSession;
  /** Selected profile key; defaults to luna-medium when the caller omits it. */
  profile?: GenerationProfile;
  occupied?: OccupiedRect | null;
  currentDiagram?: string | null;
}

export type GenerationOutcome =
  | {
      status: "success";
      picture: RenderedPicture;
      session: DiagramSession;
      telemetry: GenerationTelemetry;
    }
  | { status: "error"; error: string };

interface RepairRequest {
  candidate: string;
  error: string;
}

const GENERATE_ENDPOINT = "/api/generate";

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
  const { profile, effort } = value;
  if (!isGenerationProfile(profile) || (effort !== "low" && effort !== "medium")) {
    return null;
  }
  return { model: value.model, latencyMs: value.latencyMs, tokensPerSec, profile, effort };
}

async function requestCandidate(
  prompt: string,
  repair: RepairRequest | undefined,
  profile: GenerationProfile,
  occupied: OccupiedRect | null,
  currentDiagram: string | null,
  fetchFn: FetchFn,
): Promise<CandidateResponse> {
  const requestBody: GenerateRequestBody =
    repair === undefined ? { prompt, profile } : { prompt, profile, repair };
  if (occupied !== null) {
    requestBody.occupied = occupied;
  }
  if (currentDiagram !== null) {
    requestBody.currentDiagram = currentDiagram;
  }
  let response: Response;
  try {
    response = await fetchFn(GENERATE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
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
  deps: GenerationClientDeps,
): Promise<GenerationOutcome> {
  const { fetchFn, openSession } = deps;
  const profile = deps.profile ?? "luna-medium";
  const occupied = deps.occupied ?? null;
  const currentDiagram = deps.currentDiagram ?? null;
  const first = await requestCandidate(
    prompt,
    undefined,
    profile,
    occupied,
    currentDiagram,
    fetchFn,
  );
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
    profile,
    occupied,
    currentDiagram,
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
