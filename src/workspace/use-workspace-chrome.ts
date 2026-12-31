import { useRef, useState } from "react";
import { isMobileViewport } from "../ui/media.ts";
import { readAboutRoadmapOpen, writeAboutRoadmapOpen } from "./about-roadmap-storage.ts";

export interface WorkspaceChrome {
  roadmapOpen: boolean;
  setRoadmapOpen: (value: boolean | ((value: boolean) => boolean)) => void;
  showGrid: boolean;
  setShowGrid: (value: boolean | ((value: boolean) => boolean)) => void;
}

export function useWorkspaceChrome(): WorkspaceChrome {
  const [roadmapOpen, setRoadmapOpenState] = useState<boolean>(
    () => readAboutRoadmapOpen() ?? !isMobileViewport(),
  );
  const roadmapOpenRef = useRef<boolean>(roadmapOpen);
  const [showGrid, setShowGrid] = useState<boolean>(true);

  function setRoadmapOpen(value: boolean | ((value: boolean) => boolean)): void {
    const next = typeof value === "function" ? value(roadmapOpenRef.current) : value;
    roadmapOpenRef.current = next;
    writeAboutRoadmapOpen(next);
    setRoadmapOpenState(next);
  }

  return {
    roadmapOpen,
    setRoadmapOpen,
    showGrid,
    setShowGrid,
  };
}
