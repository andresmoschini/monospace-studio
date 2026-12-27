import { MAX_CURRENT_DIAGRAM_LENGTH, MAX_PROMPT_LENGTH } from "../shared/generate-contract.ts";
import { isGenerationProfile } from "../shared/generate-contract.ts";
import type {
  GenerationProfile,
  GenerationTelemetry,
  OccupiedRect,
} from "../shared/generate-contract.ts";
import { fetchGenerationCandidate } from "./ai-client.ts";
import { resolveAiConfig, resolveProfileSettings } from "./config.ts";
import type { Env } from "./config.ts";

const MAX_REPAIR_CANDIDATE_LENGTH = 20_000;
const MAX_REPAIR_ERROR_LENGTH = 2_000;

interface GenerateSuccess {
  candidate: string;
  telemetry: GenerationTelemetry;
}

type JsonBody = { ok: true } | { error: string } | GenerateSuccess;

export function jsonResponse(
  body: JsonBody,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

interface GenerateRequestBody {
  prompt?: unknown;
  profile?: unknown;
  repair?: unknown;
  occupied?: unknown;
  currentDiagram?: unknown;
}

interface RepairRequest {
  candidate: string;
  error: string;
}

// One answer for every validation: a value, or the message that becomes the HTTP 400. The caller
// checks `ok` in the same order the rules appear in the request contract, so the response order is
// the contract and stays visible in `handleGenerate`.
type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

function invalid<T>(error: string): Validated<T> {
  return { ok: false, error };
}

const MIN_COORDINATE = -32_768;
const MAX_COORDINATE = 32_767;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCoordinate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_COORDINATE &&
    value <= MAX_COORDINATE
  );
}

// Strictly validates the optional occupied rectangle: a plain object with min/max plain corners of
// i16 integers and min <= max on both axes. Returns null for any malformed value.
function parseOccupied(value: unknown): OccupiedRect | null {
  if (!isPlainRecord(value)) {
    return null;
  }
  const { min, max } = value;
  if (!isPlainRecord(min) || !isPlainRecord(max)) {
    return null;
  }
  const { x: minX, y: minY } = min;
  const { x: maxX, y: maxY } = max;
  if (!isCoordinate(minX) || !isCoordinate(minY) || !isCoordinate(maxX) || !isCoordinate(maxY)) {
    return null;
  }
  if (minX > maxX || minY > maxY) {
    return null;
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

async function readJsonBody(request: Request): Promise<Validated<GenerateRequestBody>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return invalid("Invalid JSON body");
  }
  if (!isPlainRecord(rawBody)) {
    return invalid("Invalid JSON body");
  }
  return { ok: true, value: rawBody };
}

function validatePrompt(value: unknown): Validated<string> {
  const prompt = typeof value === "string" ? value : "";
  if (prompt.trim().length === 0 || prompt.length > MAX_PROMPT_LENGTH) {
    return invalid(`Prompt must be 1 to ${MAX_PROMPT_LENGTH} characters`);
  }
  return { ok: true, value: prompt };
}

function validateRepair(value: unknown): Validated<RepairRequest | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (!isPlainRecord(value)) {
    return invalid("Invalid repair request");
  }
  const { candidate, error } = value;
  if (
    typeof candidate !== "string" ||
    typeof error !== "string" ||
    candidate.length > MAX_REPAIR_CANDIDATE_LENGTH ||
    error.length > MAX_REPAIR_ERROR_LENGTH
  ) {
    return invalid("Invalid repair request");
  }
  return { ok: true, value: { candidate, error } };
}

function validateOccupied(value: unknown): Validated<OccupiedRect | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  const parsed = parseOccupied(value);
  if (parsed === null) {
    return invalid("Invalid occupied area");
  }
  return { ok: true, value: parsed };
}

function validateCurrentDiagram(
  value: unknown,
  occupied: OccupiedRect | undefined,
): Validated<string | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (occupied !== undefined) {
    return invalid("currentDiagram cannot be combined with occupied");
  }
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_CURRENT_DIAGRAM_LENGTH
  ) {
    return invalid(`currentDiagram must be 1 to ${MAX_CURRENT_DIAGRAM_LENGTH} characters`);
  }
  let parsedDiagram: unknown;
  try {
    parsedDiagram = JSON.parse(value);
  } catch {
    return invalid("currentDiagram must be valid JSON");
  }
  if (!isPlainRecord(parsedDiagram) || !Array.isArray(parsedDiagram.shapes)) {
    return invalid("currentDiagram must contain a shapes array");
  }
  return { ok: true, value };
}

function validateProfile(value: unknown): Validated<GenerationProfile | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (!isGenerationProfile(value)) {
    return invalid("Unknown generation profile");
  }
  return { ok: true, value };
}

export async function handleGenerate(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST" });
  }

  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) {
    return jsonResponse({ error: bodyResult.error }, 400);
  }
  const body = bodyResult.value;

  const prompt = validatePrompt(body.prompt);
  if (!prompt.ok) {
    return jsonResponse({ error: prompt.error }, 400);
  }

  const repair = validateRepair(body.repair);
  if (!repair.ok) {
    return jsonResponse({ error: repair.error }, 400);
  }

  const occupied = validateOccupied(body.occupied);
  if (!occupied.ok) {
    return jsonResponse({ error: occupied.error }, 400);
  }

  const currentDiagram = validateCurrentDiagram(body.currentDiagram, occupied.value);
  if (!currentDiagram.ok) {
    return jsonResponse({ error: currentDiagram.error }, 400);
  }

  const requestedProfile = validateProfile(body.profile);
  if (!requestedProfile.ok) {
    return jsonResponse({ error: requestedProfile.error }, 400);
  }

  if (env.AI_RATE_LIMIT) {
    const key = request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
    const { success } = await env.AI_RATE_LIMIT.limit({ key });
    if (!success) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }
  }

  const config = resolveAiConfig(env);
  const apiKey = env.AI_API_KEY?.trim() ?? "";
  if (config.defaultProfile === null || !config.hasApiKey) {
    return jsonResponse({ error: "AI provider is not configured" }, 502);
  }
  const profile = requestedProfile.value ?? config.defaultProfile;
  const settings = resolveProfileSettings(profile);

  const result = await fetchGenerationCandidate({
    baseUrl: config.baseUrl,
    modelId: settings.modelId,
    profile,
    effort: settings.effort,
    apiKey,
    prompt: prompt.value,
    repair: repair.value,
    occupied: occupied.value,
    currentDiagram: currentDiagram.value,
  });
  if (!result.ok) {
    return jsonResponse({ error: result.error }, result.status);
  }

  return jsonResponse({ candidate: result.candidate, telemetry: result.telemetry }, 200);
}
