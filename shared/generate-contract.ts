export const GENERATION_PROFILE_KEYS = ["luna-medium", "luna-low", "mini-low"] as const;

export type GenerationProfile = (typeof GENERATION_PROFILE_KEYS)[number];

export type GenerationEffort = "low" | "medium";

export interface GenerationProfileSettings {
  modelId: string;
  effort: GenerationEffort;
}

export function isGenerationProfile(value: unknown): value is GenerationProfile {
  return (
    typeof value === "string" && (GENERATION_PROFILE_KEYS as readonly string[]).includes(value)
  );
}

export interface GenerationTelemetry {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
  profile: GenerationProfile;
  effort: GenerationEffort;
}

export const MAX_PROMPT_LENGTH = 1_000;
export const MAX_CURRENT_DIAGRAM_LENGTH = 20_000;

export type GenerationMode = "modify" | "add" | "replace";

export interface OccupiedRect {
  min: { x: number; y: number };
  max: { x: number; y: number };
}

export interface GenerateRequestBody {
  prompt: string;
  profile?: GenerationProfile;
  repair?: { candidate: string; error: string };
  occupied?: OccupiedRect;
  currentDiagram?: string;
}
