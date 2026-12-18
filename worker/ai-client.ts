import { GENERATE_DESCRIPTION_SCHEMA } from "./description-schema.ts";
import type { GenerationTelemetry, OccupiedRect } from "../shared/generate-contract.ts";
import { GENERATE_MAX_COMPLETION_TOKENS, GENERATE_TIMEOUT_MS } from "./config.ts";
import { buildMessages, normalizeCandidate } from "./prompt.ts";

interface AiCompletion {
  model?: unknown;
  choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
  usage?: { completion_tokens?: unknown };
}

function isOpenAiReasoningModel(baseUrl: string, modelId: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    // Both `gpt-6` and `gpt-5` match on purpose: rollback from Luna is then a pure `AI_MODEL_ID`
    // change, and the effort below keeps its meaning.
    return host === "api.openai.com" && /^(?:gpt-[56]|o[134])(?:$|[-.])/iu.test(modelId);
  } catch {
    return false;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "name" in error && error.name === "AbortError"
  );
}

export interface AiClientRequest {
  baseUrl: string;
  modelId: string;
  apiKey: string;
  prompt: string;
  repair: { candidate: string; error: string } | undefined;
  occupied?: OccupiedRect | null;
  currentDiagram?: string | null;
}

export type AiClientResult =
  | { ok: true; candidate: string; telemetry: GenerationTelemetry }
  | { ok: false; error: string; status: number };

export async function fetchGenerationCandidate({
  baseUrl,
  modelId,
  apiKey,
  prompt,
  repair: validRepair,
  occupied,
  currentDiagram,
}: AiClientRequest): Promise<AiClientResult> {
  const upstreamPayload: Record<string, unknown> = {
    model: modelId,
    messages: buildMessages(prompt, validRepair, occupied, currentDiagram),
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "description",
        strict: true,
        schema: GENERATE_DESCRIPTION_SCHEMA,
      },
    },
    max_completion_tokens: GENERATE_MAX_COMPLETION_TOKENS,
  };
  if (isOpenAiReasoningModel(baseUrl, modelId)) {
    // GPT-6 runs at this branch's compared effort; a GPT-5 or o-series rollback keeps today's low.
    upstreamPayload.reasoning_effort = /^gpt-6(?:$|[-.])/iu.test(modelId) ? "medium" : "low";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);
  const startedAt = performance.now();
  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(upstreamPayload),
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = isAbortError(error);
    return {
      ok: false,
      error: timedOut ? "AI provider timed out" : "AI provider request failed",
      status: timedOut ? 504 : 502,
    };
  } finally {
    clearTimeout(timer);
  }

  const latencyMs = Math.round(performance.now() - startedAt);

  if (!upstream.ok) {
    return { ok: false, error: "AI provider request failed", status: 502 };
  }

  let completion: AiCompletion;
  try {
    completion = await upstream.json();
  } catch {
    return { ok: false, error: "AI provider returned an invalid response", status: 502 };
  }

  const choice = completion.choices?.[0];
  if (choice?.finish_reason === "length") {
    return { ok: false, error: "AI provider response exceeded token limit", status: 502 };
  }
  const rawCandidate = choice?.message?.content;
  const candidate = typeof rawCandidate === "string" ? normalizeCandidate(rawCandidate) : "";
  if (candidate.length === 0) {
    return { ok: false, error: "AI provider returned no candidate", status: 502 };
  }

  const completionTokens = completion.usage?.completion_tokens;
  const tokensPerSec =
    typeof completionTokens === "number" && completionTokens > 0 && latencyMs > 0
      ? Math.round((completionTokens / (latencyMs / 1000)) * 100) / 100
      : null;
  const model = typeof completion.model === "string" ? completion.model : modelId;

  return { ok: true, candidate, telemetry: { model, latencyMs, tokensPerSec } };
}
