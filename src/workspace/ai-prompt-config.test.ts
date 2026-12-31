import { describe, expect, it } from "vitest";
import { MAX_PROMPT_LENGTH } from "../../shared/generate-contract.ts";
import {
  CREATION_EXAMPLES,
  MODIFY_EXAMPLES,
  PROFILE_LABELS,
  PROFILE_OPTIONS,
  PROMPT_MODE_OPTIONS,
  generationSuccessMessage,
  isPromptModeDisabled,
  profileLabel,
  promptExamplesForMode,
} from "./ai-prompt-config.ts";

describe("ai-prompt-config", () => {
  it("0049-A10: exposes the three modal modes in order", () => {
    expect(PROMPT_MODE_OPTIONS).toEqual([
      { value: "replace", label: "Create / Replace" },
      { value: "modify", label: "Modify" },
      { value: "add", label: "Add below" },
    ]);
  });

  it("0049-A10: disables Modify and Add below only on an empty canvas", () => {
    expect(isPromptModeDisabled("replace", false)).toBe(false);
    expect(isPromptModeDisabled("modify", false)).toBe(true);
    expect(isPromptModeDisabled("add", false)).toBe(true);
    expect(isPromptModeDisabled("replace", true)).toBe(false);
    expect(isPromptModeDisabled("modify", true)).toBe(false);
    expect(isPromptModeDisabled("add", true)).toBe(false);
  });

  it("0049-A10: switches between four creation and four editing examples", () => {
    expect(CREATION_EXAMPLES).toHaveLength(4);
    expect(MODIFY_EXAMPLES).toHaveLength(4);
    expect(promptExamplesForMode("replace")).toBe(CREATION_EXAMPLES);
    expect(promptExamplesForMode("add")).toBe(CREATION_EXAMPLES);
    expect(promptExamplesForMode("modify")).toBe(MODIFY_EXAMPLES);
    const labels = [...CREATION_EXAMPLES, ...MODIFY_EXAMPLES].map((example) => example.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("0049-A10: every example stays within the prompt length contract", () => {
    for (const example of [...CREATION_EXAMPLES, ...MODIFY_EXAMPLES]) {
      expect(example.prompt.length).toBeGreaterThan(0);
      expect(example.prompt.length).toBeLessThanOrEqual(MAX_PROMPT_LENGTH);
    }
  });

  it("0049-A11: names profiles and formats the success toast with latency seconds", () => {
    expect(PROFILE_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      ["luna-medium", "Luna · medium"],
      ["luna-low", "Luna · low"],
      ["mini-low", "Mini · low"],
    ]);
    expect(PROFILE_LABELS["luna-medium"]).toBe("Luna · medium");
    expect(profileLabel("mini-low")).toBe("Mini · low");
    expect(generationSuccessMessage("luna-medium", 1234)).toBe(
      "Generated with Luna · medium (1.2s)",
    );
    expect(generationSuccessMessage("luna-low", 1200)).toBe("Generated with Luna · low (1.2s)");
  });
});
