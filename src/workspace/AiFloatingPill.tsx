import type { ReactElement, Ref } from "react";
import { SparklesIcon } from "../ui/icons.tsx";

export interface AiFloatingPillProps {
  hasShapes: boolean;
  disabled: boolean;
  onOpen: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

export function AiFloatingPill({
  hasShapes,
  disabled,
  onOpen,
  buttonRef,
}: AiFloatingPillProps): ReactElement {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="ai-floating-pill"
      data-testid="ai-floating-pill"
      disabled={disabled}
      onClick={onOpen}
      title={
        hasShapes
          ? "Modify the current diagram with AI (Ctrl+J / ⌘J)"
          : "Create a diagram with AI (Ctrl+J / ⌘J)"
      }
      aria-keyshortcuts="Control+J Meta+J"
    >
      <SparklesIcon className="ai-sparkles-icon" />
      <span>Ask AI</span>
    </button>
  );
}
