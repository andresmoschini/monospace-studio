export interface Env {
  ASSETS: Fetcher;
  AI_API_KEY?: string;
  AI_MODEL_ID?: string;
  AI_BASE_URL?: string;
  AI_RATE_LIMIT?: RateLimit;
}

export const AI_DEFAULT_BASE_URL = "https://api.openai.com/v1" as const;

export interface AiConfig {
  baseUrl: string;
  modelId: string | null;
  hasApiKey: boolean;
}

export function resolveAiConfig(
  env: Pick<Env, "AI_API_KEY" | "AI_MODEL_ID" | "AI_BASE_URL">,
): AiConfig {
  const baseUrl = env.AI_BASE_URL?.trim().replace(/\/+$/u, "") || AI_DEFAULT_BASE_URL;
  const modelId = env.AI_MODEL_ID?.trim() || null;
  return { baseUrl, modelId, hasApiKey: Boolean(env.AI_API_KEY?.trim()) };
}

export const GENERATE_TIMEOUT_MS = 30_000;
export const GENERATE_MAX_COMPLETION_TOKENS = 4_096;

const MAX_PROMPT_LENGTH = 1_000;
const MAX_REPAIR_CANDIDATE_LENGTH = 20_000;
const MAX_REPAIR_ERROR_LENGTH = 2_000;

export const GENERATE_SYSTEM_PROMPT = `You generate Monospace diagram descriptions. Emit exactly one JSON object and nothing else: no prose and no Markdown fences.

Envelope: {"next_id": <integer>, "shapes": [<shape>, ...]}. next_id is a nonzero integer greater than every shape id. Shape ids are unique nonzero integers. The shapes array is in drawing order, back to front; the last shape is front-most.

Box: {"kind":"box","id":1,"at":{"x":0,"y":0},"size":{"width":14,"height":3},"stroke":"light","text":"Label"} plus optional "fill" with exactly one glyph. at is the top-left cell, size is in cells. Never smaller than 2x2; a labelled box should be at least 12x3. text lines are split on "\\n" and centred in the box: keep the longest line at least two cells narrower than the box width and short enough to fit the interior lines.

Line: {"kind":"line","id":2,"at":{"x":0,"y":5},"len":9,"orientation":"horizontal","stroke":"light"}. at is the left end of a horizontal line or the top end of a vertical line; len is the number of cells.

Connector: {"kind":"connector","id":3,"from":<endpoint>,"to":<endpoint>,"stroke":"light"}. An endpoint is either a point: {"at":{"kind":"point","x":7,"y":2},"leaving":"right","terminal":<terminal>} where leaving is required and is one of up, right, down, left; or a reference: {"at":{"kind":"reference","shape":1,"anchor":"right"},"terminal":<terminal>} where anchor is top, right, bottom or left, offset {"dx":0,"dy":0} and out <number> are optional, and leaving must NOT be present. A reference may only name the id of a box or line present in shapes.

A terminal is exactly one of: {"kind":"arm"}, {"kind":"glyph","glyph":"<exactly one grapheme>"}, or {"kind":"symbol","style":"solid"}.

Stroke must be one of: ascii, light, double, heavy, light-round, light-double, light-heavy, light-round-double, light-round-heavy.
Symbol style must be one of: solid, outline, solid-pointer, small-solid, small-outline, arrow, ascii.

Layout: there is no fixed canvas. Start near the origin (0,0) and compose one compact, readable diagram: align related boxes in rows or columns, leave clear gaps between shapes that are not connected, size every box for its label, and route connections with reference endpoints. Every box, line and point endpoint stays at coordinates >= 0. Use only the values listed above, spelled exactly. Common mistakes to avoid: next_id must be strictly greater than every id, double-check it before answering; a labelled box needs width at least longest_label_line + 4 so the text never clips; omit fill by default, and if you use it choose a decorative non-alphanumeric glyph such as a shade character, never a letter or digit; use exactly the connectors the diagram implies and no extra ones; for an arrow from A to B, set the from endpoint on A with an arm terminal and the to endpoint on B with a solid symbol terminal.`;

export function normalizeCandidate(content: string): string {
  const trimmed = content.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/iu.exec(trimmed);
  return fenced?.[1] ? fenced[1].trim() : trimmed;
}

interface GenerateTelemetry {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
}

interface GenerateSuccess {
  candidate: string;
  telemetry: GenerateTelemetry;
}

type JsonBody = { ok: true } | { error: string } | GenerateSuccess;

function jsonResponse(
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

interface AiCompletion {
  model?: unknown;
  choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
  usage?: { completion_tokens?: unknown };
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function isOpenAiReasoningModel(baseUrl: string, modelId: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "api.openai.com" && /^(?:gpt-5|o[134])(?:$|[-.])/iu.test(modelId);
  } catch {
    return false;
  }
}

function buildMessages(
  prompt: string,
  repair: { candidate: string; error: string } | undefined,
): ChatMessage[] {
  const messages: ChatMessage[] = [
    { role: "system", content: GENERATE_SYSTEM_PROMPT },
    { role: "user", content: prompt.trim() },
  ];
  if (repair !== undefined) {
    messages.push(
      { role: "assistant", content: repair.candidate },
      {
        role: "user",
        content: `Previous candidate was refused: ${repair.error}\nReturn a corrected Description JSON only.`,
      },
    );
  }
  return messages;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "name" in error && error.name === "AbortError"
  );
}

async function handleGenerate(request: Request, env: Env): Promise<Response> {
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
    return jsonResponse({ error: "Prompt must be 1 to 1000 characters" }, 400);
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
  const upstreamPayload: Record<string, unknown> = {
    model: modelId,
    messages: buildMessages(prompt, validRepair),
    response_format: { type: "json_object" },
    max_completion_tokens: GENERATE_MAX_COMPLETION_TOKENS,
  };
  if (isOpenAiReasoningModel(config.baseUrl, modelId)) {
    upstreamPayload.reasoning_effort = "low";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);
  const startedAt = performance.now();
  let upstream: Response;
  try {
    upstream = await fetch(`${config.baseUrl}/chat/completions`, {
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
    return jsonResponse(
      { error: timedOut ? "AI provider timed out" : "AI provider request failed" },
      timedOut ? 504 : 502,
    );
  } finally {
    clearTimeout(timer);
  }
  const latencyMs = Math.round(performance.now() - startedAt);

  if (!upstream.ok) {
    return jsonResponse({ error: "AI provider request failed" }, 502);
  }

  let completion: AiCompletion;
  try {
    completion = await upstream.json();
  } catch {
    return jsonResponse({ error: "AI provider returned an invalid response" }, 502);
  }

  const choice = completion.choices?.[0];
  if (choice?.finish_reason === "length") {
    return jsonResponse({ error: "AI provider response exceeded token limit" }, 502);
  }
  const rawCandidate = choice?.message?.content;
  const candidate = typeof rawCandidate === "string" ? normalizeCandidate(rawCandidate) : "";
  if (candidate.length === 0) {
    return jsonResponse({ error: "AI provider returned no candidate" }, 502);
  }

  const completionTokens = completion.usage?.completion_tokens;
  const tokensPerSec =
    typeof completionTokens === "number" && completionTokens > 0 && latencyMs > 0
      ? Math.round((completionTokens / (latencyMs / 1000)) * 100) / 100
      : null;
  const model = typeof completion.model === "string" ? completion.model : modelId;

  return jsonResponse({ candidate, telemetry: { model, latencyMs, tokensPerSec } }, 200);
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/api/health") {
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "GET" });
    }
    return jsonResponse({ ok: true }, 200);
  }

  if (url.pathname === "/api/generate") {
    return handleGenerate(request, env);
  }

  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return jsonResponse({ error: "Not found" }, 404);
  }

  return env.ASSETS.fetch(request);
}
