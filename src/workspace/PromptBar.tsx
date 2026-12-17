import { useRef } from "react";
import type { FormEvent, KeyboardEvent, ReactElement } from "react";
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

interface StarterPrompt {
  label: string;
  prompt: string;
}

const STARTER_PROMPTS: readonly StarterPrompt[] = [
  {
    label: "Service flow",
    prompt: "A client box that sends requests to an API box, which queries a database below it",
  },
  {
    label: "Sequence diagram",
    prompt: "A login sequence diagram with Browser, Auth service, and Database lifelines",
  },
  {
    label: "Team tree",
    prompt: "An org tree with a CEO box connected to two team boxes below it",
  },
  {
    label: "Login form",
    prompt: "A login box with a field above a button, both inside a frame",
  },
];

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
            ✨ {telemetry.model} · {telemetry.latencyMs} ms ·{" "}
            {telemetry.tokensPerSec === null
              ? "tokens/s n/a"
              : `${String(telemetry.tokensPerSec)} tokens/s`}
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
