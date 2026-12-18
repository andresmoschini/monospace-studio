import { describe, expect, it } from "vitest";
import { GENERATION_PROFILE_KEYS, isGenerationProfile } from "../shared/generate-contract.ts";
import { GENERATION_PROFILE_TABLE, resolveAiConfig, resolveProfileSettings } from "./config.ts";

describe("generation profile table (spec 0032)", () => {
  it("0032-A1: exposes the ordered fixed profile keys and validates profile values", () => {
    expect(GENERATION_PROFILE_KEYS).toEqual(["luna-medium", "luna-low", "mini-low"]);
    expect(isGenerationProfile("luna-medium")).toBe(true);
    expect(isGenerationProfile("luna-low")).toBe(true);
    expect(isGenerationProfile("mini-low")).toBe(true);
    expect(isGenerationProfile("gpt-6-luna")).toBe(false);
    expect(isGenerationProfile("")).toBe(false);
    expect(isGenerationProfile(42)).toBe(false);
    expect(isGenerationProfile(null)).toBe(false);
  });

  it("0032-A2: resolves each profile key to its model and effort", () => {
    expect(GENERATION_PROFILE_TABLE).toEqual({
      "luna-medium": { modelId: "gpt-6-luna", effort: "medium" },
      "luna-low": { modelId: "gpt-6-luna", effort: "low" },
      "mini-low": { modelId: "gpt-5.4-mini", effort: "low" },
    });
    expect(resolveProfileSettings("luna-medium")).toEqual({
      modelId: "gpt-6-luna",
      effort: "medium",
    });
    expect(resolveProfileSettings("luna-low")).toEqual({
      modelId: "gpt-6-luna",
      effort: "low",
    });
    expect(resolveProfileSettings("mini-low")).toEqual({
      modelId: "gpt-5.4-mini",
      effort: "low",
    });
  });

  it("0006-A3 0032-A2: resolves base URL, default profile fallback, invalid default and key presence", () => {
    expect(
      resolveAiConfig({
        AI_API_KEY: "key",
        AI_DEFAULT_PROFILE: " mini-low ",
        AI_BASE_URL: "https://api.openai.com/v1/",
      }),
    ).toEqual({
      baseUrl: "https://api.openai.com/v1",
      defaultProfile: "mini-low",
      hasApiKey: true,
    });
    expect(resolveAiConfig({})).toEqual({
      baseUrl: "https://api.openai.com/v1",
      defaultProfile: "luna-medium",
      hasApiKey: false,
    });
    expect(resolveAiConfig({ AI_DEFAULT_PROFILE: "   " }).defaultProfile).toBe("luna-medium");
    expect(resolveAiConfig({ AI_DEFAULT_PROFILE: "bogus" }).defaultProfile).toBeNull();
  });
});
