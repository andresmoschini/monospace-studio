import type { FormEvent, RefObject } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyOutcome } from "../canvas/viewport-outcome.ts";
import type { Description, DiagramSession, OpenSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import { jsonResponse, validCandidate } from "../test/support/generation-fixtures.ts";
import { useGenerationBridge } from "./use-generation-bridge.ts";
import type { GenerationBridgeOptions, GenerationEditingActions } from "./use-generation-bridge.ts";

function submitEvent(): {
  event: FormEvent<HTMLFormElement>;
  preventDefault: ReturnType<typeof vi.fn>;
} {
  const preventDefault = vi.fn();
  return {
    event: { preventDefault } as unknown as FormEvent<HTMLFormElement>,
    preventDefault,
  };
}

interface SetupOptions {
  getSession?: GenerationBridgeOptions["getSession"];
  replaceSession?: GenerationBridgeOptions["replaceSession"];
  openSession?: OpenSession;
  hasShapes?: boolean;
}

function setup(overrides: SetupOptions = {}) {
  const getOutcome = vi.fn(() => emptyOutcome());
  const applyOutcome = vi.fn();
  const renderCurrentWindow = vi.fn(() => true);
  const renderAfterAiCandidate = vi.fn(() => true);
  const replaceSession = overrides.replaceSession ?? vi.fn(() => true);
  const getSession = overrides.getSession ?? vi.fn(() => null);
  const isMounted = vi.fn(() => true);
  const openSession: OpenSession =
    overrides.openSession ??
    ((description: Description | string) => new FakeSession({ description }));
  const editingActions = {
    setSelectedShapeId: vi.fn(),
    resetTextEditor: vi.fn(),
    cancelEndpointPickMode: vi.fn(),
    cancelPointerInteraction: vi.fn(),
  };
  const editingActionsRef: RefObject<GenerationEditingActions | null> = {
    current: editingActions,
  };
  const { result, unmount } = renderHook(() =>
    useGenerationBridge({
      getSession,
      replaceSession,
      isMounted,
      openSession,
      getOutcome,
      applyOutcome,
      renderCurrentWindow,
      renderAfterAiCandidate,
      hasShapes: overrides.hasShapes ?? false,
      editingActionsRef,
    }),
  );
  return {
    result,
    unmount,
    editingActions,
    editingActionsRef,
    getOutcome,
    applyOutcome,
    renderAfterAiCandidate,
    replaceSession,
    openSession,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useGenerationBridge", () => {
  it("blocks user mutations while a prompt is in flight and unlocks when it settles", async () => {
    let resolveFetch: ((response: Response) => void) | null = null;
    const fetchSpy = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const bridge = setup();
    act(() => {
      bridge.result.current.generation.setPrompt("draw a login box");
    });
    const { event } = submitEvent();
    let submission!: Promise<void>;
    act(() => {
      submission = bridge.result.current.handlePromptSubmit(event);
    });

    expect(bridge.result.current.mutationsLocked).toBe(true);
    const action = vi.fn();
    expect(bridge.result.current.runUserMutation(action)).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect(bridge.editingActions.cancelEndpointPickMode).toHaveBeenCalled();
    expect(bridge.editingActions.cancelPointerInteraction).toHaveBeenCalled();

    await act(async () => {
      resolveFetch?.(jsonResponse({ error: "upstream failed" }, 500));
      await submission;
    });
    expect(bridge.result.current.mutationsLocked).toBe(false);
    expect(bridge.result.current.runUserMutation(action)).toBe(true);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("starts a generation flight when pointer editing actions are not registered yet", async () => {
    let resolveFetch: ((response: Response) => void) | null = null;
    const fetchSpy = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const bridge = setup();
    bridge.editingActionsRef.current = null;
    act(() => {
      bridge.result.current.generation.setPrompt("draw a login box");
    });
    const { event } = submitEvent();
    let submission!: Promise<void>;
    act(() => {
      submission = bridge.result.current.handlePromptSubmit(event);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(bridge.result.current.mutationsLocked).toBe(true);

    await act(async () => {
      resolveFetch?.(jsonResponse({ error: "upstream failed" }, 500));
      await submission;
    });
    expect(bridge.result.current.mutationsLocked).toBe(false);
  });

  it("adopts a generated candidate through replacement when no session is active", async () => {
    const telemetry = {
      model: "model-a",
      latencyMs: 12,
      tokensPerSec: 10,
      profile: "luna-medium",
      effort: "medium",
    };
    const fetchSpy = vi.fn((): Promise<Response> =>
      Promise.resolve(jsonResponse({ candidate: validCandidate(), telemetry })),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const adoptedSessions: DiagramSession[] = [];
    const replaceSession = vi.fn((next: DiagramSession): boolean => {
      adoptedSessions.push(next);
      return true;
    });
    const bridge = setup({ getSession: () => null, replaceSession, hasShapes: false });
    act(() => {
      bridge.result.current.generation.setPrompt("draw a login box");
    });
    const { event, preventDefault } = submitEvent();
    await act(async () => {
      await bridge.result.current.handlePromptSubmit(event);
    });

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(replaceSession).toHaveBeenCalledTimes(1);
    const adopted = adoptedSessions[0];
    expect(JSON.parse(adopted.serialize()) as unknown).toEqual(
      JSON.parse(validCandidate()) as unknown,
    );
    expect(bridge.editingActions.setSelectedShapeId).toHaveBeenCalledWith(null);
    expect(bridge.editingActions.resetTextEditor).toHaveBeenCalledTimes(1);
    expect(bridge.editingActions.cancelEndpointPickMode).toHaveBeenCalled();
    expect(bridge.editingActions.cancelPointerInteraction).toHaveBeenCalled();
  });

  it("reports a serialize failure in modify mode without calling the generation service", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const session = new FakeSession();
    const serializeError = new Error("serialize failed");
    vi.spyOn(session, "serialize").mockImplementation(() => {
      throw serializeError;
    });
    const bridge = setup({ getSession: () => session, hasShapes: true });
    const { event, preventDefault } = submitEvent();
    await act(async () => {
      await bridge.result.current.handlePromptSubmit(event);
    });

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(bridge.applyOutcome).toHaveBeenCalledWith({
      ...emptyOutcome(),
      error: "Error: serialize failed",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(bridge.editingActions.cancelEndpointPickMode).toHaveBeenCalledTimes(1);
    expect(bridge.editingActions.cancelPointerInteraction).toHaveBeenCalledTimes(1);
  });

  it("submits cleanly when cancelPointerInteraction is omitted from editing actions", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const bridge = setup();
    const { cancelPointerInteraction: omitted, ...actionsWithoutPointer } = bridge.editingActions;
    void omitted;
    bridge.editingActionsRef.current = actionsWithoutPointer;
    const { event } = submitEvent();
    await act(async () => {
      await bridge.result.current.handlePromptSubmit(event);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
