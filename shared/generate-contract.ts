export interface GenerationTelemetry {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
}

export const MAX_PROMPT_LENGTH = 1_000;
