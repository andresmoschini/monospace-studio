import type { ReactElement } from "react";
import { SparklesIcon } from "../ui/icons.tsx";

export interface AiFloatingPillProps {
  hasShapes: boolean;
  disabled: boolean;
  onOpen: () => void;
}

export function AiFloatingPill({ hasShapes, disabled, onOpen }: AiFloatingPillProps): ReactElement {
  return (
    <button
      type="button"
      className="ai-floating-pill"
      data-testid="ai-floating-pill"
      disabled={disabled}
      onClick={onOpen}
      title={hasShapes ? "Modify the current diagram with AI" : "Create a diagram with AI"}
    >
      <SparklesIcon className="ai-sparkles-icon" />
      <span>Ask AI</span>
    </button>
  );
}
