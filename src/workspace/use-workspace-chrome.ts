import { useState } from "react";
import { useTimedFeedback } from "../ui/use-timed-feedback.ts";
import { isMobileViewport } from "../ui/media.ts";

export interface WorkspaceChrome {
  roadmapOpen: boolean;
  setRoadmapOpen: (value: boolean | ((value: boolean) => boolean)) => void;
  showGrid: boolean;
  setShowGrid: (value: boolean | ((value: boolean) => boolean)) => void;
  highlightFeedback: ReturnType<typeof useTimedFeedback<"next" | "later" | null>>;
  handleGhostToolClick: (horizon: "next" | "later") => void;
}

export function useWorkspaceChrome(): WorkspaceChrome {
  const [roadmapOpen, setRoadmapOpen] = useState<boolean>(() => !isMobileViewport());
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const highlightFeedback = useTimedFeedback<"next" | "later" | null>(null, null, 1800);

  function handleGhostToolClick(horizon: "next" | "later"): void {
    setRoadmapOpen(true);
    highlightFeedback.activate(horizon);
  }

  return {
    roadmapOpen,
    setRoadmapOpen,
    showGrid,
    setShowGrid,
    highlightFeedback,
    handleGhostToolClick,
  };
}
