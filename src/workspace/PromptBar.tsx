import { useRef } from "react";
import type { FormEvent, KeyboardEvent, ReactElement } from "react";
import type {
  GenerationMode,
  GenerationProfile,
  GenerationTelemetry,
} from "../../shared/generate-contract.ts";
import { GENERATION_PROFILE_KEYS, MAX_PROMPT_LENGTH } from "../../shared/generate-contract.ts";
import { STARTER_PROMPTS } from "./starter-prompts.ts";
import type { StarterPrompt } from "./starter-prompts.ts";

export interface PromptBarProps {
  prompt: string;
  isGenerating: boolean;
  generationError: string | null;
  telemetry: GenerationTelemetry | null;
  mode: GenerationMode;
  profile: GenerationProfile;
  hasShapes: boolean;
  onPromptChange: (value: string) => void;
  onModeChange: (value: GenerationMode) => void;
  onStarterReplace?: () => void;
  onProfileChange: (value: GenerationProfile) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

const PROFILE_LABELS: Readonly<Record<GenerationProfile, string>> = {
  "luna-medium": "Luna · medium",
  "luna-low": "Luna · low",
  "mini-low": "Mini · low",
};

export function PromptBar({
  prompt,
  isGenerating,
  generationError,
  telemetry,
  mode,
  profile,
  hasShapes,
  onPromptChange,
  onModeChange,
  onStarterReplace,
  onProfileChange,
  onSubmit,
}: PromptBarProps): ReactElement {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function handlePromptKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.defaultPrevented
    ) {
      return;
    }
    event.preventDefault();
    if (isGenerating) {
      return;
    }
    event.currentTarget.form?.requestSubmit();
  }

  function handleExampleClick(example: StarterPrompt): void {
    onPromptChange(example.prompt);
    if (hasShapes) {
      if (onStarterReplace !== undefined) {
        onStarterReplace();
      } else {
        onModeChange("replace");
      }
    }
    textareaRef.current?.focus();
  }

  return (
    <form className="prompt-bar" onSubmit={onSubmit} aria-busy={isGenerating}>
      <div className="prompt-bar-main">
        <label className="prompt-label" htmlFor="diagram-prompt">
          ✨ Describe a diagram
        </label>
        <textarea
          id="diagram-prompt"
          ref={textareaRef}
          className="prompt-input"
          rows={2}
          maxLength={MAX_PROMPT_LENGTH}
          disabled={isGenerating}
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          onKeyDown={handlePromptKeyDown}
          placeholder="A login box with a field above a button, both inside a frame"
        />
        <fieldset className="prompt-modes">
          <legend className="prompt-modes-legend">Generation mode</legend>
          {(
            [
              { value: "modify", label: "Modify" },
              { value: "add", label: "Add" },
              { value: "replace", label: "Replace" },
            ] as const
          ).map((option) => (
            <label key={option.value} className="prompt-mode">
              <input
                type="radio"
                name="generation-mode"
                value={option.value}
                checked={mode === option.value}
                disabled={!hasShapes && option.value !== "replace"}
                onChange={() => onModeChange(option.value)}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        <div className="prompt-profile">
          <label className="prompt-profile-label" htmlFor="generation-profile">
            Profile
          </label>
          <select
            id="generation-profile"
            className="prompt-profile-select"
            value={profile}
            disabled={isGenerating}
            onChange={(event) => onProfileChange(event.target.value as GenerationProfile)}
          >
            {GENERATION_PROFILE_KEYS.map((key) => (
              <option key={key} value={key}>
                {PROFILE_LABELS[key]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="prompt-submit" disabled={isGenerating}>
          {isGenerating ? "Generating…" : "Generate diagram"}
        </button>
      </div>
      <div className="prompt-examples" role="group" aria-label="Starter prompt examples">
        {STARTER_PROMPTS.map((example) => (
          <button
            key={example.label}
            type="button"
            className="prompt-example-chip"
            title={example.prompt}
            disabled={isGenerating}
            onClick={() => handleExampleClick(example)}
          >
            {example.label}
          </button>
        ))}
      </div>
      {telemetry !== null ? (
        <div className="prompt-telemetry-row">
          <span className="generation-telemetry" data-testid="generation-telemetry">
            {`✨ ${telemetry.model} · ${telemetry.latencyMs} ms · ${
              telemetry.tokensPerSec === null
                ? "tokens/s n/a"
                : `${String(telemetry.tokensPerSec)} tokens/s`
            } · ${telemetry.profile} · effort ${telemetry.effort}`}
          </span>
        </div>
      ) : null}
      {isGenerating ? (
        <p className="prompt-loading" role="status">
          <span className="prompt-spinner" data-testid="prompt-spinner" aria-hidden="true" />
          Generating your diagram…
        </p>
      ) : null}
      {generationError !== null ? (
        <p className="prompt-error" role="alert">
          {generationError}
        </p>
      ) : null}
    </form>
  );
}
