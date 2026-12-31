import { useEffect, useRef } from "react";
import type { FormEvent, KeyboardEvent, MouseEvent, ReactElement } from "react";
import type { GenerationMode, GenerationProfile } from "../../shared/generate-contract.ts";
import { MAX_PROMPT_LENGTH } from "../../shared/generate-contract.ts";
import {
  PROFILE_OPTIONS,
  PROMPT_MODE_OPTIONS,
  isPromptModeDisabled,
  promptExamplesForMode,
} from "./ai-prompt-config.ts";
import type { PromptExample } from "./ai-prompt-config.ts";
import { SparklesIcon } from "../ui/icons.tsx";

export interface AiPromptModalProps {
  prompt: string;
  isGenerating: boolean;
  generationError: string | null;
  mode: GenerationMode;
  profile: GenerationProfile;
  hasShapes: boolean;
  onPromptChange: (value: string) => void;
  onModeChange: (value: GenerationMode) => void;
  onProfileChange: (value: GenerationProfile) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  "button:not([disabled]), textarea:not([disabled]), select:not([disabled]), input:not([disabled])";

function handleFocusTrap(event: KeyboardEvent<HTMLDivElement>, dialog: HTMLDivElement): void {
  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (first === undefined || last === undefined) {
    event.preventDefault();
    dialog.focus();
    return;
  }
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

export function AiPromptModal(props: AiPromptModalProps): ReactElement {
  const {
    prompt,
    isGenerating,
    generationError,
    mode,
    profile,
    hasShapes,
    onPromptChange,
    onModeChange,
    onProfileChange,
    onSubmit,
    onClose,
  } = props;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    if (isGenerating) {
      dialogRef.current?.focus();
    }
  }, [isGenerating]);

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!isGenerating) {
        onClose();
      }
      return;
    }
    if (event.key === "Tab") {
      handleFocusTrap(event, event.currentTarget);
    }
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (
      event.key !== "Enter" ||
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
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

  function handleExampleClick(example: PromptExample): void {
    onPromptChange(example.prompt);
    textareaRef.current?.focus();
  }

  function handleBackdropMouseDown(event: MouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget && !isGenerating) {
      onClose();
    }
  }

  const examples = promptExamplesForMode(mode);

  return (
    <div className="ai-modal-backdrop" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        className="ai-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-modal-title"
        data-testid="ai-prompt-modal"
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
      >
        <div className="ai-modal-header">
          <h2 id="ai-modal-title" className="ai-modal-title">
            <SparklesIcon className="ai-sparkles-icon" />
            Ask AI
          </h2>
          <button
            type="button"
            className="ai-modal-close"
            disabled={isGenerating}
            onClick={onClose}
            aria-label="Close AI prompt"
          >
            Close
          </button>
        </div>
        <form className="ai-modal-form" onSubmit={onSubmit} aria-busy={isGenerating}>
          <fieldset className="prompt-modes">
            <legend className="prompt-modes-legend">Generation mode</legend>
            {PROMPT_MODE_OPTIONS.map((option) => (
              <label key={option.value} className="prompt-mode">
                <input
                  type="radio"
                  name="generation-mode"
                  value={option.value}
                  checked={mode === option.value}
                  disabled={isPromptModeDisabled(option.value, hasShapes) || isGenerating}
                  onChange={() => onModeChange(option.value)}
                />
                {option.label}
              </label>
            ))}
          </fieldset>
          <label className="prompt-label" htmlFor="diagram-prompt">
            Describe a diagram
          </label>
          <textarea
            id="diagram-prompt"
            ref={textareaRef}
            className="prompt-input"
            rows={4}
            maxLength={MAX_PROMPT_LENGTH}
            disabled={isGenerating}
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            onKeyDown={handleTextareaKeyDown}
            placeholder="A login box with a field above a button, both inside a frame"
          />
          <div className="prompt-examples" role="group" aria-label="Starter prompt examples">
            {examples.map((example) => (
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
          <div className="ai-modal-footer">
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
                {PROFILE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="prompt-submit" disabled={isGenerating}>
              {isGenerating ? "Generating…" : "Generate diagram"}
            </button>
          </div>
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
      </div>
    </div>
  );
}
