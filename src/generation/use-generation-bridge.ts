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
import { persistSessionDraft } from "../session/diagram-storage.ts";
import { clearDiagramHash } from "../share/diagram-hash.ts";
import type {
  GenerationMode,
  GenerationProfile,
  GenerationTelemetry,
  OccupiedRect,
} from "../../shared/generate-contract.ts";
import type { RenderOptions, RenderOutcome } from "../canvas/viewport-outcome.ts";

const browserFetch = (input: string, init?: RequestInit): Promise<Response> => fetch(input, init);

export interface ReplacementOptions {
  clearHash: boolean;
  clearAlert: boolean;
  persist: boolean;
}

export interface GenerationEditingActions {
  setSelectedShapeId: (id: number | null) => void;
  resetTextEditor: () => void;
  cancelPointerInteraction?: () => void;
}

export interface GenerationBridgeOptions {
  getSession: () => DiagramSession | null;
  replaceSession: (next: DiagramSession) => boolean;
  isMounted: () => boolean;
  openSession: OpenSession;
  getOutcome: () => RenderOutcome;
  applyOutcome: (next: RenderOutcome) => void;
  renderCurrentWindow: (session: DiagramSession, options: RenderOptions) => boolean;
  renderAfterAiCandidate: (
    session: DiagramSession,
    mode: GenerationMode,
    candidateFootprint: Footprint | null,
    resultFootprint: Footprint | null,
  ) => boolean;
  hasShapes: boolean;
  editingActionsRef: RefObject<GenerationEditingActions | null>;
  onGenerationSuccess?: (telemetry: GenerationTelemetry) => void;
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
  aiModalOpen: boolean;
  openAiModal: (entry: "toolbar" | "pill") => void;
  closeAiModal: () => void;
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
    renderAfterAiCandidate,
    hasShapes,
    editingActionsRef,
    onGenerationSuccess,
  } = options;
  const [mutationsLocked, setMutationsLocked] = useState<boolean>(false);
  const mutationsLockedRef = useRef<boolean>(false);
  const starterReplacePendingRef = useRef<boolean>(false);
  const [aiModalOpen, setAiModalOpen] = useState<boolean>(false);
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
        editingActionsRef.current?.cancelPointerInteraction?.();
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
        editing?.cancelPointerInteraction?.();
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

  // Spec 0013 / 0041 / 0042: a validated candidate mutates the live session as one atomic
  // step (`batch([clear, import])` or `import`) and positions the free camera via
  // `cameraForAiCandidate` (`replace` centers, `modify`/`add` keep steady if visible). With no
  // active session it is adopted through replacement, which centers on the candidate footprint.
  const applyCandidate = useCallback(
    (candidate: DiagramSession, candidateOptions: { mode: GenerationMode }): boolean => {
      const session = getSession();
      if (session === null) {
        const shouldResetStarterMode = starterReplacePendingRef.current;
        const adopted = replaceSessionAndClearSelection(candidate, {
          clearHash: true,
          clearAlert: true,
          persist: true,
        });
        if (adopted && shouldResetStarterMode) {
          setGenerationMode("modify");
        }
        return adopted;
      }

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
        renderCurrentWindow(session, { source: "session" });
        applyOutcome({ ...getOutcome(), error: String(error) });
        return false;
      }
      if (result.kind === "invalid") {
        renderCurrentWindow(session, { source: "session" });
        applyOutcome({ ...getOutcome(), error: result.reason });
        return false;
      }
      let resultFootprint: Footprint | null;
      try {
        resultFootprint = session.footprint();
      } catch {
        resultFootprint = null;
      }
      if (
        !renderAfterAiCandidate(session, candidateOptions.mode, candidateFootprint, resultFootprint)
      ) {
        return false;
      }
      persistSessionDraft(session);
      clearDiagramHash();
      const editing = editingActionsRef.current;
      editing?.setSelectedShapeId(null);
      editing?.resetTextEditor();
      editing?.cancelPointerInteraction?.();
      if (starterReplacePendingRef.current) {
        starterReplacePendingRef.current = false;
        setGenerationMode("modify");
      }
      return true;
    },
    [
      applyOutcome,
      editingActionsRef,
      getOutcome,
      getSession,
      renderAfterAiCandidate,
      renderCurrentWindow,
      replaceSessionAndClearSelection,
    ],
  );

  const generation = useGeneration({
    applyCandidate,
    isMounted,
    openSession,
    fetchFn: browserFetch,
    onFlightChange: handleGenerationFlightChange,
    onSuccess: (telemetry) => {
      setAiModalOpen(false);
      onGenerationSuccess?.(telemetry);
    },
  });

  function handleGenerationModeChange(mode: GenerationMode): void {
    starterReplacePendingRef.current = false;
    setGenerationMode(mode);
  }

  function handleStarterReplace(): void {
    starterReplacePendingRef.current = true;
    setGenerationMode("replace");
  }

  function openAiModal(entry: "toolbar" | "pill"): void {
    starterReplacePendingRef.current = false;
    setGenerationMode(entry === "toolbar" ? "replace" : "modify");
    setAiModalOpen(true);
  }

  function closeAiModal(): void {
    if (mutationsLockedRef.current) {
      return;
    }
    setAiModalOpen(false);
  }

  async function handlePromptSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    const editing = editingActionsRef.current;
    editing?.cancelPointerInteraction?.();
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
    aiModalOpen,
    openAiModal,
    closeAiModal,
    generation,
  };
}
