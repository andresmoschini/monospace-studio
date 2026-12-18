import { isGenerationProfile } from "../shared/generate-contract.ts";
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
  AI_DEFAULT_PROFILE?: string;
  AI_BASE_URL?: string;
  AI_RATE_LIMIT?: RateLimit;
}

export const AI_DEFAULT_BASE_URL = "https://api.openai.com/v1" as const;
export const DEFAULT_GENERATION_PROFILE: GenerationProfile = "luna-medium";

export interface AiConfig {
  baseUrl: string;
  defaultProfile: GenerationProfile | null;
  hasApiKey: boolean;
}

export function resolveAiConfig(
  env: Pick<Env, "AI_API_KEY" | "AI_DEFAULT_PROFILE" | "AI_BASE_URL">,
): AiConfig {
  const baseUrl = env.AI_BASE_URL?.trim().replace(/\/+$/u, "") || AI_DEFAULT_BASE_URL;
  const rawDefault = env.AI_DEFAULT_PROFILE?.trim();
  let defaultProfile: GenerationProfile | null;
  if (rawDefault === undefined || rawDefault === "") {
    defaultProfile = DEFAULT_GENERATION_PROFILE;
  } else if (isGenerationProfile(rawDefault)) {
    defaultProfile = rawDefault;
  } else {
    defaultProfile = null;
  }
  return { baseUrl, defaultProfile, hasApiKey: Boolean(env.AI_API_KEY?.trim()) };
}

export const GENERATE_TIMEOUT_MS = 30_000;
export const GENERATE_MAX_COMPLETION_TOKENS = 4_096;
