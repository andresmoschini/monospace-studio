import type { GenerationProfile, GenerationProfileSettings } from "../shared/generate-contract.ts";

export const GENERATION_PROFILE_TABLE: Readonly<
  Record<GenerationProfile, GenerationProfileSettings>
> = {
  "luna-medium": { modelId: "gpt-6-luna", effort: "medium" },
  "luna-low": { modelId: "gpt-6-luna", effort: "low" },
  "mini-low": { modelId: "gpt-5.4-mini", effort: "low" },
};

export function resolveProfileSettings(profile: GenerationProfile): GenerationProfileSettings {
  return GENERATION_PROFILE_TABLE[profile];
}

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
