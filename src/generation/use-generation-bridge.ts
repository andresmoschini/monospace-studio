import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { useGeneration } from "./use-generation.ts";
import type { OpenSession } from "../session/diagram-session.ts";
import type { DiagramSession } from "../session/diagram-session.ts";
import type { Footprint } from "../session/diagram-session.ts";
import { importCandidate, replaceWithCandidate } from "./apply.ts";
import { autoScrollOriginFor } from "./auto-scroll.ts";
import { persistSessionDraft } from "../session/diagram-storage.ts";
import { clearDiagramHash } from "../share/diagram-hash.ts";
import type { GenerationMode, GenerationProfile } from "../../shared/generate-contract.ts";
import type { CellOrigin, WindowSize } from "../canvas/geometry.ts";
import type { RenderOutcome, RenderOptions } from "../canvas/viewport-outcome.ts";
const browserFetch = (input: string, init?: RequestInit): Promise<Response> => fetch(input, init);

export interface ReplacementOptions {
  clearHash: boolean;
  clearAlert: boolean;
  persist: boolean;
}

export interface GenerationBridgeOptions {
  getSession: () => DiagramSession | null;
  replaceSession: (next: DiagramSession) => boolean;
  isMounted: () => boolean;
  openSession: OpenSession;
  getOutcome: () => RenderOutcome;
  applyOutcome: (next: RenderOutcome) => void;
  setError: (error: string | null) => void;
  renderCurrentWindow: (session: DiagramSession, options: RenderOptions) => boolean;
  windowSizeForFootprint: (footprint: Footprint) => WindowSize;
  currentOriginForAutoScroll: () => CellOrigin;
  setPendingAdoptionOrigin: (origin: CellOrigin | null) => void;
  selectedShapeId: number | null;
  setSelectedShapeId: (id: number | null) => void;
  resetTextEditor: () => void;
  cancelConnectorPickMode: () => void;
  cancelEndpointPickMode: () => void;
  mutationsLockedRef: RefObject<boolean>;
}

export interface GenerationBridge {
  mutationsLocked: boolean;
  generationMode: GenerationMode;
  generationProfile: GenerationProfile;
  setGenerationProfile: (value: GenerationProfile) => void;
  starterReplacePendingRef: RefObject<boolean>;
  handleGenerationFlightChange: (locked: boolean) => void;
  clearStarterReplacePending: () => void;
  handleGenerationModeChange: (mode: GenerationMode) => void;
  handleStarterReplace: () => void;
  replaceSessionAndClearSelection: (next: DiagramSession, options: ReplacementOptions) => boolean;
  autoScrollTargetForAdoption: (session: DiagramSession) => CellOrigin | null;
  applyCandidate: (candidate: DiagramSession, options: { mode: GenerationMode }) => boolean;
  generation: ReturnType<typeof useGeneration>;
}

export function useGenerationBridge(options: GenerationBridgeOptions): GenerationBridge {
  const {
    replaceSession,
    isMounted,
    openSession,
    getOutcome,
    getSession,
    applyOutcome,
    renderCurrentWindow,
    windowSizeForFootprint,
    currentOriginForAutoScroll,
    setPendingAdoptionOrigin,
    setSelectedShapeId,
    resetTextEditor,
    cancelConnectorPickMode,
    cancelEndpointPickMode,
    mutationsLockedRef,
  } = options;
  const [mutationsLocked, setMutationsLocked] = useState<boolean>(false);
  const starterReplacePendingRef = useRef<boolean>(false);
  const [generationMode, setGenerationMode] = useState<GenerationMode>("modify");
  const [generationProfile, setGenerationProfile] = useState<GenerationProfile>("luna-medium");

  const handleGenerationFlightChange = useCallback(
    (locked: boolean): void => {
      mutationsLockedRef.current = locked;
      setMutationsLocked(locked);
      if (locked) {
        cancelConnectorPickMode();
        cancelEndpointPickMode();
      }
    },
    [cancelConnectorPickMode, cancelEndpointPickMode, mutationsLockedRef],
  );

  const clearStarterReplacePending = useCallback((): void => {
    if (starterReplacePendingRef.current) {
      starterReplacePendingRef.current = false;
      setGenerationMode("modify");
    }
  }, []);

  const replaceSessionAndClearSelection = useCallback(
    (next: DiagramSession, replacementOptions: ReplacementOptions): boolean => {
      const previousError = getOutcome().error;
      const adopted = replaceSession(next);
      if (adopted) {
        setSelectedShapeId(null);
        resetTextEditor();
        cancelConnectorPickMode();
        cancelEndpointPickMode();
        clearStarterReplacePending();
        if (replacementOptions.clearHash) {
          clearDiagramHash();
        }
        if (replacementOptions.persist) {
          persistSessionDraft(next);
        }
        if (!replacementOptions.clearAlert && previousError !== null) {
          applyOutcome({ ...getOutcome(), error: previousError });
        }
      }
      return adopted;
    },
    [
      clearStarterReplacePending,
      applyOutcome,
      cancelConnectorPickMode,
      cancelEndpointPickMode,
      getOutcome,
      replaceSession,
      resetTextEditor,
      setSelectedShapeId,
    ],
  );

  const autoScrollTargetForAdoption = useCallback(
    (session: DiagramSession): CellOrigin | null => {
      let footprint: Footprint | null;
      try {
        footprint = session.footprint();
      } catch {
        return null;
      }
      if (footprint === null) {
        return null;
      }
      const origin = currentOriginForAutoScroll();
      return autoScrollOriginFor({
        footprint,
        window: windowSizeForFootprint(footprint),
        origin,
      });
    },
    [currentOriginForAutoScroll, windowSizeForFootprint],
  );

  const applyCandidate = useCallback(
    (candidate: DiagramSession, candidateOptions: { mode: GenerationMode }): boolean => {
      const session = getSession();
      if (session === null) {
        const shouldResetStarterMode = starterReplacePendingRef.current;
        setPendingAdoptionOrigin(autoScrollTargetForAdoption(candidate));
        try {
          const adopted = replaceSessionAndClearSelection(candidate, {
            clearHash: true,
            clearAlert: true,
            persist: true,
          });
          if (adopted && shouldResetStarterMode) {
            setGenerationMode("modify");
          }
          return adopted;
        } finally {
          setPendingAdoptionOrigin(null);
        }
      }
      let candidateFootprint: Footprint | null;
      try {
        candidateFootprint = candidate.footprint();
      } catch {
        candidateFootprint = null;
      }
      try {
        if (candidateOptions.mode === "add") {
          importCandidate(session, candidate);
        } else {
          replaceWithCandidate(session, candidate);
        }
      } catch (error) {
        renderCurrentWindow(session, { source: "session", resetOrigin: false });
        applyOutcome({ ...getOutcome(), error: String(error) });
        return false;
      }
      let targetOrigin: CellOrigin | undefined;
      try {
        const resultFootprint = session.footprint();
        const currentWindow = getOutcome().window;
        if (candidateFootprint !== null && resultFootprint !== null && currentWindow !== null) {
          targetOrigin = autoScrollOriginFor({
            footprint: candidateFootprint,
            clampFootprint: resultFootprint,
            window: windowSizeForFootprint(resultFootprint),
            origin: { x: currentWindow.x, y: currentWindow.y },
          });
        }
      } catch {
        targetOrigin = undefined;
      }
      if (
        !renderCurrentWindow(session, {
          source: "session",
          resetOrigin: false,
          ...(targetOrigin !== undefined ? { targetOrigin } : {}),
        })
      ) {
        return false;
      }
      persistSessionDraft(session);
      clearDiagramHash();
      setSelectedShapeId(null);
      resetTextEditor();
      cancelConnectorPickMode();
      cancelEndpointPickMode();
      if (starterReplacePendingRef.current) {
        starterReplacePendingRef.current = false;
        setGenerationMode("modify");
      }
      return true;
    },
    [
      autoScrollTargetForAdoption,
      applyOutcome,
      cancelConnectorPickMode,
      cancelEndpointPickMode,
      getOutcome,
      renderCurrentWindow,
      resetTextEditor,
      setSelectedShapeId,
      setPendingAdoptionOrigin,
      getSession,
      windowSizeForFootprint,
      replaceSessionAndClearSelection,
    ],
  );

  const generation = useGeneration({
    applyCandidate,
    isMounted: isMounted,
    openSession: openSession,
    fetchFn: browserFetch,
    onFlightChange: handleGenerationFlightChange,
  });

  const handleGenerationModeChange = useCallback((mode: GenerationMode): void => {
    starterReplacePendingRef.current = false;
    setGenerationMode(mode);
  }, []);

  const handleStarterReplace = useCallback((): void => {
    starterReplacePendingRef.current = true;
    setGenerationMode("replace");
  }, []);

  return {
    mutationsLocked,
    generationMode,
    generationProfile,
    setGenerationProfile,
    starterReplacePendingRef,
    handleGenerationFlightChange,
    clearStarterReplacePending,
    handleGenerationModeChange,
    handleStarterReplace,
    replaceSessionAndClearSelection,
    autoScrollTargetForAdoption,
    applyCandidate,
    generation,
  };
}
