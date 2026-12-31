import { useEffect, useReducer, useRef, useState } from "react";
import type { FormEvent } from "react";
import { MAX_CURRENT_DIAGRAM_LENGTH, MAX_PROMPT_LENGTH } from "../../shared/generate-contract.ts";
import type {
  GenerationMode,
  GenerationProfile,
  GenerationTelemetry,
  OccupiedRect,
} from "../../shared/generate-contract.ts";
import { freeDiagramSession } from "../session/diagram-session.ts";
import type { DiagramSession, OpenSession } from "../session/diagram-session.ts";
import { generateFromPrompt } from "./client.ts";
import type { FetchFn, GenerationOutcome } from "./client.ts";

export interface ApplyCandidateOptions {
  mode: GenerationMode;
}

export interface SubmitGenerationOptions extends ApplyCandidateOptions {
  profile?: GenerationProfile;
  occupied?: OccupiedRect | null;
  currentDiagram?: string | null;
}

export interface UseGenerationOptions {
  /**
   * Applies the validated candidate to the active session; contract: when it returns false it has
   * already freed the candidate session.
   */
  applyCandidate: (session: DiagramSession, options: ApplyCandidateOptions) => boolean;
  /** Single mount guard, injected from the session lifecycle hook; this hook creates no guard of its own. */
  isMounted: () => boolean;
  openSession: OpenSession;
  fetchFn: FetchFn;
  /** Synchronous notification of the in-flight transition (spec 0029). */
  onFlightChange?: (locked: boolean) => void;
  /** Notifies consumers after a validated candidate was applied and telemetry recorded. */
  onSuccess?: (telemetry: GenerationTelemetry) => void;
  /** Hook test seam; in production the real client above is used. */
  generate?: (
    prompt: string,
    occupied?: OccupiedRect | null,
    currentDiagram?: string | null,
  ) => Promise<GenerationOutcome>;
}

export interface UseGeneration {
  prompt: string;
  setPrompt: (value: string) => void;
  isGenerating: boolean;
  generationError: string | null;
  telemetry: GenerationTelemetry | null;
  submit: (event: FormEvent<HTMLFormElement>, options?: SubmitGenerationOptions) => Promise<void>;
  /** Drops the telemetry badge only; a recorded edit is no longer attributed to a generation. */
  clearTelemetryBadge: () => void;
  /** Session replacement by file: clears the badge and any generation error, like adoption. */
  clearGenerationState: () => void;
}

interface GenerationState {
  isGenerating: boolean;
  generationError: string | null;
  telemetry: GenerationTelemetry | null;
}

type GenerationAction =
  | { type: "started" }
  | { type: "succeeded"; telemetry: GenerationTelemetry }
  | { type: "failed"; error: string | null }
  | { type: "cleared" }
  | { type: "telemetry-cleared" };

const INITIAL_STATE: GenerationState = {
  isGenerating: false,
  generationError: null,
  telemetry: null,
};

function generationReducer(state: GenerationState, action: GenerationAction): GenerationState {
  switch (action.type) {
    case "started":
      return { ...state, isGenerating: true, generationError: null };
    case "succeeded":
      return { isGenerating: false, generationError: null, telemetry: action.telemetry };
    case "failed":
      return { ...state, isGenerating: false, generationError: action.error };
    case "cleared":
      return { ...state, generationError: null, telemetry: null };
    case "telemetry-cleared":
      return { ...state, telemetry: null };
  }
}

export function useGeneration({
  applyCandidate,
  isMounted,
  openSession,
  fetchFn,
  onFlightChange,
  onSuccess,
  generate,
}: UseGenerationOptions): UseGeneration {
  const [state, dispatch] = useReducer(generationReducer, INITIAL_STATE);
  // The prompt text is ordinary form state beside the reducer, not part of it.
  const [prompt, setPrompt] = useState<string>("");
  const inFlightRef = useRef<boolean>(false);
  const onFlightChangeRef = useRef(onFlightChange);

  useEffect(() => {
    onFlightChangeRef.current = onFlightChange;
  });

  useEffect(
    () => () => {
      if (inFlightRef.current) {
        inFlightRef.current = false;
        onFlightChangeRef.current?.(false);
      }
    },
    [],
  );

  // Internal adoption funnel (not exported): cleared runs only here, after a
  // successful candidate application, mirroring the session-scoped resets it implies.
  function applyValidatedCandidate(
    session: DiagramSession,
    options: ApplyCandidateOptions,
  ): boolean {
    const applied = applyCandidate(session, options);
    if (applied) {
      dispatch({ type: "cleared" });
    }
    return applied;
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
    options?: SubmitGenerationOptions,
  ): Promise<void> {
    event.preventDefault();
    if (inFlightRef.current) {
      return;
    }
    const mode = options?.mode ?? "replace";
    const profile = options?.profile ?? "luna-medium";
    const occupied = options?.occupied ?? null;
    const currentDiagram = options?.currentDiagram ?? null;
    if (prompt.trim().length === 0) {
      dispatch({
        type: "failed",
        error: `Prompt must be 1 to ${MAX_PROMPT_LENGTH} characters`,
      });
      return;
    }
    if (currentDiagram !== null && currentDiagram.length > MAX_CURRENT_DIAGRAM_LENGTH) {
      dispatch({
        type: "failed",
        error: `currentDiagram must be 1 to ${MAX_CURRENT_DIAGRAM_LENGTH} characters`,
      });
      return;
    }

    inFlightRef.current = true;
    onFlightChangeRef.current?.(true);
    dispatch({ type: "started" });
    try {
      const runGenerate =
        generate ??
        ((text: string, occupiedRect?: OccupiedRect | null, diagram?: string | null) =>
          generateFromPrompt(text, {
            fetchFn,
            openSession,
            profile,
            occupied: occupiedRect ?? null,
            currentDiagram: diagram ?? null,
          }));
      const result = await runGenerate(prompt, occupied, currentDiagram);
      if (!isMounted()) {
        // Unmounted while in flight: no cleanup will run again for the accepted
        // session, so free it here instead of adopting it on a dead component.
        if (result.status === "success") {
          freeDiagramSession(result.session);
        }
        return;
      }
      if (result.status === "success") {
        if (applyValidatedCandidate(result.session, { mode })) {
          dispatch({ type: "succeeded", telemetry: result.telemetry });
          onSuccess?.(result.telemetry);
        } else {
          // Adoption refused: the candidate is already freed by the callback
          // contract and the render failure already surfaced through the
          // outcome error channel, so the flight finishes with no generation
          // error and the previous badge kept.
          dispatch({ type: "failed", error: null });
        }
      } else {
        // The previous picture and telemetry badge stay untouched on failure.
        dispatch({ type: "failed", error: result.error });
      }
    } catch (error) {
      if (isMounted()) {
        dispatch({ type: "failed", error: String(error) });
      }
    } finally {
      inFlightRef.current = false;
      onFlightChangeRef.current?.(false);
    }
  }

  return {
    prompt,
    setPrompt,
    isGenerating: state.isGenerating,
    generationError: state.generationError,
    telemetry: state.telemetry,
    submit,
    clearTelemetryBadge: () => dispatch({ type: "telemetry-cleared" }),
    clearGenerationState: () => dispatch({ type: "cleared" }),
  };
}
