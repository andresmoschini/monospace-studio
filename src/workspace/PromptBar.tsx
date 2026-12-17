import type { FormEvent, ReactElement } from "react";
import type { GenerationTelemetry } from "../../shared/generate-contract.ts";
import { MAX_PROMPT_LENGTH } from "../../shared/generate-contract.ts";

export interface PromptBarProps {
  prompt: string;
  isGenerating: boolean;
  generationError: string | null;
  telemetry: GenerationTelemetry | null;
  keepDrawing: boolean;
  onPromptChange: (value: string) => void;
  onKeepDrawingChange: (value: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function PromptBar({
  prompt,
  isGenerating,
  generationError,
  telemetry,
  keepDrawing,
  onPromptChange,
  onKeepDrawingChange,
  onSubmit,
}: PromptBarProps): ReactElement {
  return (
    <form className="prompt-bar" onSubmit={onSubmit} aria-busy={isGenerating}>
      <div className="prompt-bar-main">
        <label className="prompt-label" htmlFor="diagram-prompt">
          ✨ Describe a diagram
        </label>
        <textarea
          id="diagram-prompt"
          className="prompt-input"
          rows={2}
          maxLength={MAX_PROMPT_LENGTH}
          disabled={isGenerating}
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          placeholder="A login box with a field above a button, both inside a frame"
        />
        <label className="prompt-keep">
          <input
            type="checkbox"
            checked={keepDrawing}
            onChange={(event) => onKeepDrawingChange(event.target.checked)}
          />
          Keep current drawing
        </label>
        <button type="submit" className="prompt-submit" disabled={isGenerating}>
          {isGenerating ? "Generating…" : "Generate diagram"}
        </button>
        {telemetry !== null ? (
          <span className="generation-telemetry" data-testid="generation-telemetry">
            ✨ {telemetry.model} · {telemetry.latencyMs} ms ·{" "}
            {telemetry.tokensPerSec === null
              ? "tokens/s n/a"
              : `${String(telemetry.tokensPerSec)} tokens/s`}
          </span>
        ) : null}
      </div>
      {isGenerating ? (
        <p className="prompt-loading" role="status">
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
