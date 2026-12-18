import { MAX_CURRENT_DIAGRAM_LENGTH, MAX_PROMPT_LENGTH } from "../shared/generate-contract.ts";
import type {
  GenerationEffort,
  GenerationTelemetry,
  OccupiedRect,
} from "../shared/generate-contract.ts";
import { fetchGenerationCandidate } from "./ai-client.ts";
import { resolveAiConfig } from "./config.ts";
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
  repair?: { candidate?: unknown; error?: unknown };
  occupied?: unknown;
  currentDiagram?: unknown;
}

const MIN_COORDINATE = -32_768;
const MAX_COORDINATE = 32_767;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Prep-only bridge: preserves the old request payload while the profile table replaces it in the
// next commit. Removed once profiles resolve the effort explicitly.
function legacyOpenAiEffort(baseUrl: string, modelId: string): GenerationEffort | undefined {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if (host !== "api.openai.com") {
      return undefined;
    }
    if (!/^(?:gpt-[56]|o[134])(?:$|[-.])/iu.test(modelId)) {
      return undefined;
    }
    return /^gpt-6(?:$|[-.])/iu.test(modelId) ? "medium" : "low";
  } catch {
    return undefined;
  }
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

export async function handleGenerate(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST" });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  const body = rawBody as GenerateRequestBody;

  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  if (prompt.trim().length === 0 || prompt.length > MAX_PROMPT_LENGTH) {
    return jsonResponse({ error: `Prompt must be 1 to ${MAX_PROMPT_LENGTH} characters` }, 400);
  }

  const repair = body.repair;
  if (repair !== undefined) {
    const malformed =
      typeof repair !== "object" ||
      repair === null ||
      typeof repair.candidate !== "string" ||
      typeof repair.error !== "string" ||
      repair.candidate.length > MAX_REPAIR_CANDIDATE_LENGTH ||
      repair.error.length > MAX_REPAIR_ERROR_LENGTH;
    if (malformed) {
      return jsonResponse({ error: "Invalid repair request" }, 400);
    }
  }

  let occupied: OccupiedRect | undefined;
  if (body.occupied !== undefined) {
    const parsed = parseOccupied(body.occupied);
    if (parsed === null) {
      return jsonResponse({ error: "Invalid occupied area" }, 400);
    }
    occupied = parsed;
  }

  let currentDiagram: string | undefined;
  if (body.currentDiagram !== undefined) {
    if (occupied !== undefined) {
      return jsonResponse({ error: "currentDiagram cannot be combined with occupied" }, 400);
    }
    if (
      typeof body.currentDiagram !== "string" ||
      body.currentDiagram.length === 0 ||
      body.currentDiagram.length > MAX_CURRENT_DIAGRAM_LENGTH
    ) {
      return jsonResponse(
        { error: `currentDiagram must be 1 to ${MAX_CURRENT_DIAGRAM_LENGTH} characters` },
        400,
      );
    }
    let parsedDiagram: unknown;
    try {
      parsedDiagram = JSON.parse(body.currentDiagram);
    } catch {
      return jsonResponse({ error: "currentDiagram must be valid JSON" }, 400);
    }
    if (!isPlainRecord(parsedDiagram) || !Array.isArray(parsedDiagram.shapes)) {
      return jsonResponse({ error: "currentDiagram must contain a shapes array" }, 400);
    }
    currentDiagram = body.currentDiagram;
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
  const modelId = config.modelId;
  if (!modelId || !config.hasApiKey) {
    return jsonResponse({ error: "AI provider is not configured" }, 502);
  }

  const validRepair =
    repair && typeof repair.candidate === "string" && typeof repair.error === "string"
      ? { candidate: repair.candidate, error: repair.error }
      : undefined;

  const result = await fetchGenerationCandidate({
    baseUrl: config.baseUrl,
    modelId,
    effort: legacyOpenAiEffort(config.baseUrl, modelId),
    apiKey,
    prompt,
    repair: validRepair,
    occupied,
    currentDiagram,
  });
  if (!result.ok) {
    return jsonResponse({ error: result.error }, result.status);
  }

  return jsonResponse({ candidate: result.candidate, telemetry: result.telemetry }, 200);
}
