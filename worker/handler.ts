import { MAX_PROMPT_LENGTH } from "../shared/generate-contract.ts";
import type { GenerationTelemetry } from "../shared/generate-contract.ts";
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
    apiKey,
    prompt,
    repair: validRepair,
  });
  if (!result.ok) {
    return jsonResponse({ error: result.error }, result.status);
  }

  return jsonResponse({ candidate: result.candidate, telemetry: result.telemetry }, 200);
}
