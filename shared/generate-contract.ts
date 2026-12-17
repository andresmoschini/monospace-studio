export interface GenerationTelemetry {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
}

export const MAX_PROMPT_LENGTH = 1_000;

export interface OccupiedRect {
  min: { x: number; y: number };
  max: { x: number; y: number };
}

export interface GenerateRequestBody {
  prompt: string;
  repair?: { candidate: string; error: string };
  occupied?: OccupiedRect;
}
