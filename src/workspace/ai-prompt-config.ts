import type { GenerationMode, GenerationProfile } from "../../shared/generate-contract.ts";

export interface PromptExample {
  label: string;
  prompt: string;
}

export interface PromptModeOption {
  value: GenerationMode;
  label: string;
}

export const PROMPT_MODE_OPTIONS: readonly PromptModeOption[] = [
  { value: "replace", label: "Create / Replace" },
  { value: "modify", label: "Modify" },
  { value: "add", label: "Add below" },
];

export const CREATION_EXAMPLES: readonly PromptExample[] = [
  {
    label: "Service flow",
    prompt: "A client box that sends requests to an API box, which queries a database below it",
  },
  {
    label: "OAuth2 sequence",
    prompt:
      "An OAuth2 sequence diagram with Browser, App, and Auth Server lifelines connected by arrows: Browser sends login to App, App requests authorization from Auth Server, Auth Server returns a token to App, and App replies to Browser",
  },
  {
    label: "Team tree",
    prompt: "An org tree with a CEO box connected to two team boxes below it",
  },
  {
    label: "Login form",
    prompt:
      "A login form wireframe inside an outer frame with a Sign In header at the top, stacked Email and Password input fields (wide light-border boxes), and two buttons side by side at the bottom: a heavy-border Sign In button and a light-border Cancel button",
  },
];

export const MODIFY_EXAMPLES: readonly PromptExample[] = [
  {
    label: "Rename boxes",
    prompt: "Rename the boxes to match the flow they describe",
  },
  {
    label: "Add validation step",
    prompt: "Add a validation box between the client and the API",
  },
  {
    label: "Clarify labels",
    prompt: "Clarify the labels on every box and connector",
  },
  {
    label: "Add an error path",
    prompt: "Add an error path from the API box to a new error box",
  },
];

export const PROFILE_LABELS: Readonly<Record<GenerationProfile, string>> = {
  "luna-medium": "Luna · medium",
  "luna-low": "Luna · low",
  "mini-low": "Mini · low",
};

export const PROFILE_OPTIONS: readonly { value: GenerationProfile; label: string }[] = [
  { value: "luna-medium", label: PROFILE_LABELS["luna-medium"] },
  { value: "luna-low", label: PROFILE_LABELS["luna-low"] },
  { value: "mini-low", label: PROFILE_LABELS["mini-low"] },
];

export function isPromptModeDisabled(mode: GenerationMode, hasShapes: boolean): boolean {
  return !hasShapes && mode !== "replace";
}

export function promptExamplesForMode(mode: GenerationMode): readonly PromptExample[] {
  return mode === "modify" ? MODIFY_EXAMPLES : CREATION_EXAMPLES;
}

export function profileLabel(profile: GenerationProfile): string {
  return PROFILE_LABELS[profile];
}

export function generationSuccessMessage(profile: GenerationProfile, latencyMs: number): string {
  return `Generated with ${profileLabel(profile)} (${(latencyMs / 1000).toFixed(1)}s)`;
}
