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
import { footprintRect } from "./canvas/geometry.ts";

export interface GenerationTelemetry {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
}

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
// Shape ids are u16 in the description format, so one past 65535 cannot be normalized (A11).
const MAX_U16_ID = 65_535;
// Only the five single-stroke tables draw a standalone figure; the four mixing tables only resolve
// intersections between distinct strokes and render blank on a single shape.
const STANDALONE_STROKES = new Set(["ascii", "light", "double", "heavy", "light-round"]);
const SYMBOL_STYLES = new Set([
  "solid",
  "outline",
  "solid-pointer",
  "small-solid",
  "small-outline",
  "arrow",
  "ascii",
]);
const GRAPHEME_SEGMENTER =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function graphemeCount(text: string): number {
  return GRAPHEME_SEGMENTER === null
    ? Array.from(text).length
    : [...GRAPHEME_SEGMENTER.segment(text)].length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function positiveIntegerId(shape: unknown): number | null {
  if (!isRecord(shape) || !isFiniteNumber(shape.id)) {
    return null;
  }
  return Number.isInteger(shape.id) && shape.id > 0 ? shape.id : null;
}

// Strips every null-valued property, recursively through objects and arrays. The generation
// schema is strict, so an absent Rust optional is expressed as required-but-nullable, while the
// description format spells absence as a missing key (and a missing `offset`/`out` as the Rust
// default). Returns the same reference when nothing was stripped.
export function stripNullFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const items = value.map((item) => {
      const stripped = stripNullFields(item);
      changed = changed || stripped !== item;
      return stripped;
    });
    return changed ? items : value;
  }
  if (!isRecord(value)) {
    return value;
  }

  let changed = false;
  const stripped: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null) {
      changed = true;
      continue;
    }
    const nested = stripNullFields(entry);
    changed = changed || nested !== entry;
    stripped[key] = nested;
  }
  return changed ? stripped : value;
}

// A11: overwrites `next_id` with one greater than the largest positive integer shape id, or 1
// when there is none. A largest id of 65535 cannot be normalized within the u16 ids and is
// returned unchanged for validation to refuse. Returns the same reference when not applicable.
export function normalizeNextId(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.shapes)) {
    return value;
  }

  let largest: number | null = null;
  for (const shape of value.shapes) {
    const id = positiveIntegerId(shape);
    if (id !== null && (largest === null || id > largest)) {
      largest = id;
    }
  }

  if (largest !== null && largest >= MAX_U16_ID) {
    return value;
  }

  return { ...value, next_id: largest === null ? 1 : largest + 1 };
}

function negativeAt(shape: Record<string, unknown>): boolean {
  const at = shape.at;
  return isRecord(at) && isFiniteNumber(at.x) && isFiniteNumber(at.y) && (at.x < 0 || at.y < 0);
}

function endpointDiagnostics(
  connectorId: unknown,
  endpoint: unknown,
  kindsById: ReadonlyMap<number, unknown>,
): string[] {
  if (!isRecord(endpoint)) {
    return [];
  }
  const problems: string[] = [];

  if (
    isRecord(endpoint.terminal) &&
    endpoint.terminal.kind === "symbol" &&
    typeof endpoint.terminal.style === "string" &&
    !SYMBOL_STYLES.has(endpoint.terminal.style)
  ) {
    problems.push(
      `Connector ${String(connectorId)} uses unknown symbol style "${endpoint.terminal.style}"`,
    );
  }

  if (!isRecord(endpoint.at)) {
    return problems;
  }
  const at = endpoint.at;

  if (
    at.kind === "point" &&
    isFiniteNumber(at.x) &&
    isFiniteNumber(at.y) &&
    (at.x < 0 || at.y < 0)
  ) {
    problems.push(`Connector ${String(connectorId)} has a point endpoint at negative coordinates`);
  }

  if (at.kind === "reference" && isFiniteNumber(at.shape)) {
    const referencedKind = kindsById.get(at.shape);
    if (referencedKind === undefined) {
      problems.push(
        `Connector ${String(connectorId)} references missing shape ${String(at.shape)}`,
      );
    } else if (referencedKind === "connector") {
      problems.push(
        `Connector ${String(connectorId)} references connector shape ${String(at.shape)}`,
      );
    }
  }

  return problems;
}

// A10: deterministic checks the renderer cannot make, run on the parsed (normalized) candidate.
export function collectDiagnostics(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.shapes)) {
    return [];
  }

  const kindsById = new Map<number, unknown>();
  for (const shape of value.shapes) {
    if (isRecord(shape) && isFiniteNumber(shape.id) && !kindsById.has(shape.id)) {
      kindsById.set(shape.id, shape.kind);
    }
  }

  const problems: string[] = [];
  const seenIds = new Set<number>();

  for (const shape of value.shapes) {
    if (!isRecord(shape)) {
      continue;
    }
    const id = shape.id;

    if (isFiniteNumber(id)) {
      if (seenIds.has(id)) {
        problems.push(`Duplicate shape id ${String(id)}`);
      }
      seenIds.add(id);
    }

    if (shape.kind === "box" || shape.kind === "line" || shape.kind === "connector") {
      if (typeof shape.stroke === "string" && !STANDALONE_STROKES.has(shape.stroke)) {
        const label = shape.kind === "box" ? "Box" : shape.kind === "line" ? "Line" : "Connector";
        problems.push(
          `${label} ${String(id)} uses unsupported or non-standalone stroke "${shape.stroke}"`,
        );
      }
    }

    if (shape.kind === "box") {
      if (negativeAt(shape)) {
        problems.push(`Box ${String(id)} is at negative coordinates`);
      }
      const size = isRecord(shape.size) ? shape.size : null;
      const width = size !== null && isFiniteNumber(size.width) ? size.width : null;
      const height = size !== null && isFiniteNumber(size.height) ? size.height : null;
      if (width !== null && height !== null && (width < 2 || height < 2)) {
        problems.push(`Box ${String(id)} is smaller than 2 by 2`);
      }
      if (typeof shape.text === "string") {
        const lines = shape.text.split("\n");
        if (width !== null) {
          const interiorWidth = width - 2;
          const hasOverlongLine = lines.some((line) => graphemeCount(line) > interiorWidth);
          if (hasOverlongLine) {
            problems.push(`Box ${String(id)} has a label line longer than the box interior`);
          }
        }
        if (height !== null && shape.text.length > 0 && lines.length > height - 2) {
          problems.push(`Box ${String(id)} has more label lines than fit inside the box`);
        }
      }
      if (typeof shape.fill === "string" && /[\p{L}\p{N}]/u.test(shape.fill)) {
        problems.push(`Box ${String(id)} has an alphanumeric fill glyph`);
      }
    } else if (shape.kind === "line") {
      if (negativeAt(shape)) {
        problems.push(`Line ${String(id)} is at negative coordinates`);
      }
    } else if (shape.kind === "connector") {
      problems.push(...endpointDiagnostics(id, shape.from, kindsById));
      problems.push(...endpointDiagnostics(id, shape.to, kindsById));
    }
  }

  return problems;
}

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
