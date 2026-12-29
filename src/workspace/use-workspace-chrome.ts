import { useState } from "react";
import { useTimedFeedback } from "../ui/use-timed-feedback.ts";
import { DEFAULT_ZOOM_INDEX, ZOOM_LEVELS } from "../config.ts";
import { isMobileViewport } from "../ui/media.ts";

const LEGACY_ZOOM_CYCLE = [0, 2, 4, 5] as const;

export interface WorkspaceChrome {
  roadmapOpen: boolean;
  setRoadmapOpen: (value: boolean | ((value: boolean) => boolean)) => void;
  zoomIndex: number;
  zoomPercent: number;
  zoomScale: number;
  showGrid: boolean;
  setShowGrid: (value: boolean | ((value: boolean) => boolean)) => void;
  highlightFeedback: ReturnType<typeof useTimedFeedback<"next" | "later" | null>>;
  handleCycleZoom: () => void;
  handleGhostToolClick: (horizon: "next" | "later") => void;
}

export function useWorkspaceChrome(): WorkspaceChrome {
  const [roadmapOpen, setRoadmapOpen] = useState<boolean>(() => !isMobileViewport());
  const [zoomIndex, setZoomIndex] = useState<number>(DEFAULT_ZOOM_INDEX);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const highlightFeedback = useTimedFeedback<"next" | "later" | null>(null, null, 1800);

  const zoomPercent = ZOOM_LEVELS[zoomIndex] ?? 100;
  const zoomScale = zoomPercent / 100;

  function handleCycleZoom(): void {
    setZoomIndex((current) => {
      const position = LEGACY_ZOOM_CYCLE.indexOf(current as (typeof LEGACY_ZOOM_CYCLE)[number]);
      return LEGACY_ZOOM_CYCLE[(position + 1) % LEGACY_ZOOM_CYCLE.length] ?? DEFAULT_ZOOM_INDEX;
    });
  }

  function handleGhostToolClick(horizon: "next" | "later"): void {
    setRoadmapOpen(true);
    highlightFeedback.activate(horizon);
  }

  return {
    roadmapOpen,
    setRoadmapOpen,
    zoomIndex,
    zoomPercent,
    zoomScale,
    showGrid,
    setShowGrid,
    highlightFeedback,
    handleCycleZoom,
    handleGhostToolClick,
  };
}
