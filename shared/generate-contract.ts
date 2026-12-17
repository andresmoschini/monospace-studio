export interface GenerationTelemetry {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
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
  repair?: { candidate: string; error: string };
  occupied?: OccupiedRect;
  currentDiagram?: string;
}
