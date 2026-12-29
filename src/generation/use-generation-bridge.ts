import { useCallback, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useGeneration } from "./use-generation.ts";
import type {
  DiagramSession,
  Footprint,
  OpenSession,
  PerformResult,
} from "../session/diagram-session.ts";
import { importCandidate, replaceWithCandidate } from "./apply.ts";
import { autoScrollOriginFor } from "./auto-scroll.ts";
import { persistSessionDraft } from "../session/diagram-storage.ts";
import { clearDiagramHash } from "../share/diagram-hash.ts";
import type {
  GenerationMode,
  GenerationProfile,
  OccupiedRect,
} from "../../shared/generate-contract.ts";
import type { CellOrigin, WindowSize } from "../canvas/geometry.ts";
import type { RenderOutcome, RenderOptions } from "../canvas/viewport-outcome.ts";

const browserFetch = (input: string, init?: RequestInit): Promise<Response> => fetch(input, init);

export interface ReplacementOptions {
  clearHash: boolean;
  clearAlert: boolean;
  persist: boolean;
}

export interface GenerationEditingActions {
  setSelectedShapeId: (id: number | null) => void;
  resetTextEditor: () => void;
  cancelConnectorPickMode: () => void;
  cancelEndpointPickMode: () => void;
}

export interface GenerationBridgeOptions {
  getSession: () => DiagramSession | null;
  replaceSession: (next: DiagramSession) => boolean;
  isMounted: () => boolean;
  openSession: OpenSession;
  getOutcome: () => RenderOutcome;
  applyOutcome: (next: RenderOutcome) => void;
  renderCurrentWindow: (session: DiagramSession, options: RenderOptions) => boolean;
  windowSizeForFootprint: (footprint: Footprint) => WindowSize;
  currentOriginForAutoScroll: () => CellOrigin;
  setPendingAdoptionOrigin: (origin: CellOrigin | null) => void;
  hasShapes: boolean;
  editingActionsRef: RefObject<GenerationEditingActions | null>;
}

export interface GenerationBridge {
  mutationsLocked: boolean;
  effectiveGenerationMode: GenerationMode;
  generationProfile: GenerationProfile;
  setGenerationProfile: (value: GenerationProfile) => void;
  runUserMutation: (action?: () => void) => boolean;
  handleGenerationModeChange: (mode: GenerationMode) => void;
  clearStarterReplacePending: () => void;
  handleStarterReplace: () => void;
  replaceSessionAndClearSelection: (next: DiagramSession, options: ReplacementOptions) => boolean;
  handlePromptSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  generation: ReturnType<typeof useGeneration>;
}

export function useGenerationBridge(options: GenerationBridgeOptions): GenerationBridge {
  const {
    getSession,
    replaceSession,
    isMounted,
    openSession,
    getOutcome,
    applyOutcome,
    renderCurrentWindow,
    windowSizeForFootprint,
    currentOriginForAutoScroll,
    setPendingAdoptionOrigin,
    hasShapes,
    editingActionsRef,
  } = options;
  const [mutationsLocked, setMutationsLocked] = useState<boolean>(false);
  const mutationsLockedRef = useRef<boolean>(false);
  const starterReplacePendingRef = useRef<boolean>(false);
  const [generationMode, setGenerationMode] = useState<GenerationMode>("modify");
  const [generationProfile, setGenerationProfile] = useState<GenerationProfile>("luna-medium");
  const effectiveGenerationMode: GenerationMode = hasShapes ? generationMode : "replace";

  // Spec 0029: one central gate for every user-initiated mutation. The synchronous ref blocks
  // same-tick events before React re-renders; the state drives native disabled props.
  const runUserMutation = useCallback((action?: () => void): boolean => {
    if (mutationsLockedRef.current) {
      return false;
    }
    action?.();
    return true;
  }, []);

  const handleGenerationFlightChange = useCallback(
    (locked: boolean): void => {
      mutationsLockedRef.current = locked;
      setMutationsLocked(locked);
      if (locked) {
        editingActionsRef.current?.cancelConnectorPickMode();
        editingActionsRef.current?.cancelEndpointPickMode();
      }
    },
    [editingActionsRef],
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
        const editing = editingActionsRef.current;
        editing?.setSelectedShapeId(null);
        editing?.resetTextEditor();
        editing?.cancelConnectorPickMode();
        editing?.cancelEndpointPickMode();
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
    [clearStarterReplacePending, applyOutcome, editingActionsRef, getOutcome, replaceSession],
  );

  // 0031-A4: when there is no live session, compute the auto-scroll target from the
  // candidate's footprint and the current viewport/window before replacing the session, so the
  // first render already uses the target origin (no intermediate origin-zero render).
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

  // Spec 0013 / 0041: a validated candidate mutates the live session as one atomic
  // step (`batch([clear, import])` or `import`), keeping the render window origin
  // and scroll position; spec 0031 auto-scrolls to the minimal target when triggered.
  // With no active session it is adopted through the replacement path instead.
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
      // 0031: capture the accepted candidate's footprint before import consumes it. The
      // candidate block drives the trigger and the minimal target; the resulting session
      // footprint only clamps the target to the content bounds.
      let candidateFootprint: Footprint | null;
      try {
        candidateFootprint = candidate.footprint();
      } catch {
        candidateFootprint = null;
      }
      let result: PerformResult;
      try {
        result =
          candidateOptions.mode === "add"
            ? importCandidate(session, candidate)
            : replaceWithCandidate(session, candidate);
      } catch (error) {
        // Atomic batch (replace/modify) and import (add) leave the prior diagram
        // untouched on failure; render whatever the session holds now and alert.
        renderCurrentWindow(session, { source: "session", resetOrigin: false });
        applyOutcome({ ...getOutcome(), error: String(error) });
        return false;
      }
      if (result.kind === "invalid") {
        renderCurrentWindow(session, { source: "session", resetOrigin: false });
        applyOutcome({ ...getOutcome(), error: result.reason });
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
      const editing = editingActionsRef.current;
      editing?.setSelectedShapeId(null);
      editing?.resetTextEditor();
      editing?.cancelConnectorPickMode();
      editing?.cancelEndpointPickMode();
      if (starterReplacePendingRef.current) {
        starterReplacePendingRef.current = false;
        setGenerationMode("modify");
      }
      return true;
    },
    [
      autoScrollTargetForAdoption,
      applyOutcome,
      editingActionsRef,
      getOutcome,
      renderCurrentWindow,
      setPendingAdoptionOrigin,
      getSession,
      windowSizeForFootprint,
      replaceSessionAndClearSelection,
    ],
  );

  const generation = useGeneration({
    applyCandidate,
    isMounted,
    openSession,
    fetchFn: browserFetch,
    onFlightChange: handleGenerationFlightChange,
  });

  function handleGenerationModeChange(mode: GenerationMode): void {
    starterReplacePendingRef.current = false;
    setGenerationMode(mode);
  }

  function handleStarterReplace(): void {
    starterReplacePendingRef.current = true;
    setGenerationMode("replace");
  }

  async function handlePromptSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    const editing = editingActionsRef.current;
    editing?.cancelConnectorPickMode();
    editing?.cancelEndpointPickMode();
    const mode = effectiveGenerationMode;
    const profile = generationProfile;
    let occupied: OccupiedRect | null = null;
    let currentDiagram: string | null = null;
    const session = getSession();
    if (mode === "add" && session !== null) {
      try {
        occupied = session.footprint();
      } catch {
        occupied = null;
      }
    }
    if (mode === "modify" && session !== null) {
      try {
        currentDiagram = session.serialize();
      } catch (error) {
        event.preventDefault();
        applyOutcome({ ...getOutcome(), error: String(error) });
        return;
      }
    }
    await generation.submit(event, { mode, profile, occupied, currentDiagram });
  }

  return {
    mutationsLocked,
    effectiveGenerationMode,
    generationProfile,
    setGenerationProfile,
    runUserMutation,
    handleGenerationModeChange,
    clearStarterReplacePending,
    handleStarterReplace,
    replaceSessionAndClearSelection,
    handlePromptSubmit,
    generation,
  };
}
