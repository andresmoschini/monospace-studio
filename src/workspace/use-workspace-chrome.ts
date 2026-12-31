import { useRef, useState } from "react";
import { useTimedFeedback } from "../ui/use-timed-feedback.ts";
import { isMobileViewport } from "../ui/media.ts";
import { readAboutRoadmapOpen, writeAboutRoadmapOpen } from "./about-roadmap-storage.ts";

export interface WorkspaceChrome {
  roadmapOpen: boolean;
  setRoadmapOpen: (value: boolean | ((value: boolean) => boolean)) => void;
  showGrid: boolean;
  setShowGrid: (value: boolean | ((value: boolean) => boolean)) => void;
  highlightFeedback: ReturnType<typeof useTimedFeedback<"next" | "later" | null>>;
  handleGhostToolClick: (horizon: "next" | "later") => void;
}

export function useWorkspaceChrome(): WorkspaceChrome {
  const [roadmapOpen, setRoadmapOpenState] = useState<boolean>(
    () => readAboutRoadmapOpen() ?? !isMobileViewport(),
  );
  const roadmapOpenRef = useRef<boolean>(roadmapOpen);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const highlightFeedback = useTimedFeedback<"next" | "later" | null>(null, null, 1800);

  function setRoadmapOpen(value: boolean | ((value: boolean) => boolean)): void {
    const next = typeof value === "function" ? value(roadmapOpenRef.current) : value;
    roadmapOpenRef.current = next;
    writeAboutRoadmapOpen(next);
    setRoadmapOpenState(next);
  }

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
