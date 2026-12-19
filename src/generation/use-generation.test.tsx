import type { FormEvent } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_CURRENT_DIAGRAM_LENGTH } from "../../shared/generate-contract.ts";
import type { GenerationTelemetry } from "../../shared/generate-contract.ts";
import type { DiagramSession, OpenSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import type { FetchFn, GenerationOutcome } from "./client.ts";
import { useGeneration } from "./use-generation.ts";
import type { SubmitGenerationOptions, UseGenerationOptions } from "./use-generation.ts";

const TELEMETRY_A: GenerationTelemetry = {
  model: "model-a",
  latencyMs: 111,
  tokensPerSec: 10,
  profile: "luna-medium",
  effort: "medium",
};
const TELEMETRY_B: GenerationTelemetry = {
  model: "model-b",
  latencyMs: 222,
  tokensPerSec: 20,
  profile: "luna-medium",
  effort: "medium",
};

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolveFn: ((value: T) => void) | null = null;
  let rejectFn: ((reason?: unknown) => void) | null = null;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: (value) => {
      if (resolveFn === null) {
        throw new Error("deferred resolve was not captured");
      }
      resolveFn(value);
    },
    reject: (reason) => {
      if (rejectFn === null) {
        throw new Error("deferred reject was not captured");
      }
      rejectFn(reason);
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function successOutcome(
  session: DiagramSession,
  telemetry: GenerationTelemetry,
): GenerationOutcome {
  return { status: "success", picture: { text: "diagram", owners: [] }, session, telemetry };
}

function submitEvent(): FormEvent<HTMLFormElement> {
  return { preventDefault: () => {} } as unknown as FormEvent<HTMLFormElement>;
}

interface SetupOptions {
  generate?: UseGenerationOptions["generate"];
  applyCandidateImpl?: (session: DiagramSession) => boolean;
  onFlightChange?: UseGenerationOptions["onFlightChange"];
}

function setup(options: SetupOptions = {}) {
  const applyCalls: DiagramSession[] = [];
  const applyCandidate = vi.fn((session: DiagramSession): boolean => {
    applyCalls.push(session);
    return options.applyCandidateImpl !== undefined ? options.applyCandidateImpl(session) : true;
  });
  let mounted = true;
  const isMounted = vi.fn((): boolean => mounted);
  const openSession: OpenSession = () => new FakeSession();
  const fetchFn: FetchFn = vi.fn((): Promise<Response> =>
    Promise.reject(new Error("fetch must not be called when generate is injected")),
  );
  const { result, unmount } = renderHook(() =>
    useGeneration({
      applyCandidate,
      isMounted,
      openSession,
      fetchFn,
      onFlightChange: options.onFlightChange,
      generate: options.generate,
    }),
  );
  return {
    result,
    unmount,
    applyCandidate,
    applyCalls,
    setMounted: (value: boolean): void => {
      mounted = value;
    },
  };
}

async function submitPrompt(
  result: ReturnType<typeof setup>["result"],
  prompt: string,
  options?: SubmitGenerationOptions,
): Promise<void> {
  act(() => {
    result.current.setPrompt(prompt);
  });
  await act(async () => {
    await result.current.submit(submitEvent(), options);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useGeneration", () => {
  it("0029-A2: toggles the flight callback once per request and duplicate submits never re-toggle", async () => {
    const pending = deferred<GenerationOutcome>();
    const gate = vi.fn<(locked: boolean) => void>();
    const { result } = setup({ generate: () => pending.promise, onFlightChange: gate });
    act(() => {
      result.current.setPrompt("draw a login box");
    });
    let first: Promise<void>;
    act(() => {
      first = result.current.submit(submitEvent());
    });
    expect(gate.mock.calls).toEqual([[true]]);
    await act(async () => {
      await result.current.submit(submitEvent());
    });
    expect(gate.mock.calls).toEqual([[true]]);
    await act(async () => {
      pending.resolve(successOutcome(new FakeSession(), TELEMETRY_A));
      await first;
    });
    expect(gate.mock.calls).toEqual([[true], [false]]);
  });

  it("0029-A2: pre-flight validation failures never toggle the flight callback", async () => {
    const gate = vi.fn<(locked: boolean) => void>();
    const generate = vi.fn();
    const { result } = setup({ generate, onFlightChange: gate });
    act(() => {
      result.current.setPrompt("   ");
    });
    await act(async () => {
      await result.current.submit(submitEvent());
    });
    expect(generate).not.toHaveBeenCalled();
    expect(gate).not.toHaveBeenCalled();
  });

  it("0029-A2: unmount while in flight releases the flight callback", () => {
    const pending = deferred<GenerationOutcome>();
    const gate = vi.fn<(locked: boolean) => void>();
    const { result, unmount } = setup({ generate: () => pending.promise, onFlightChange: gate });
    act(() => {
      result.current.setPrompt("draw a login box");
    });
    act(() => {
      void result.current.submit(submitEvent());
    });
    expect(gate.mock.calls).toEqual([[true]]);
    unmount();
    expect(gate.mock.calls).toEqual([[true], [false]]);
  });

  it("0011-A5 0006-A6: success adopts once, records the outcome telemetry and stops the spinner", async () => {
    const candidate = new FakeSession();
    const generate = vi.fn((): Promise<GenerationOutcome> =>
      Promise.resolve(successOutcome(candidate, TELEMETRY_A)),
    );
    const { result, applyCalls } = setup({ generate });

    await submitPrompt(result, "draw a login box");

    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith("draw a login box", null, null);
    expect(applyCalls).toEqual([candidate]);
    expect(candidate.freeCount).toBe(0);
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.isGenerating).toBe(false);
    expect(result.current.generationError).toBeNull();
  });

  it("0015-A1: a non-null occupied area reaches the generator", async () => {
    const candidate = new FakeSession();
    const generate = vi.fn((): Promise<GenerationOutcome> =>
      Promise.resolve(successOutcome(candidate, TELEMETRY_A)),
    );
    const { result, applyCandidate } = setup({ generate });
    const occupied = { min: { x: 1, y: 2 }, max: { x: 5, y: 6 } };

    await submitPrompt(result, "draw a login box", { mode: "add", occupied });

    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith("draw a login box", occupied, null);
    expect(applyCandidate).toHaveBeenCalledWith(candidate, { mode: "add" });
  });

  it('0014-A6: forwards { mode: "add" } to applyCandidate when occupied is absent', async () => {
    const candidate = new FakeSession();
    const generate = vi.fn((): Promise<GenerationOutcome> =>
      Promise.resolve(successOutcome(candidate, TELEMETRY_A)),
    );
    const { result, applyCandidate } = setup({ generate });

    await submitPrompt(result, "draw a login box", { mode: "add" });

    expect(generate).toHaveBeenCalledWith("draw a login box", null, null);
    expect(applyCandidate).toHaveBeenCalledWith(candidate, { mode: "add" });
  });

  it("0023-A2: a non-null currentDiagram reaches the generator", async () => {
    const candidate = new FakeSession();
    const generate = vi.fn((): Promise<GenerationOutcome> =>
      Promise.resolve(successOutcome(candidate, TELEMETRY_A)),
    );
    const { result, applyCandidate } = setup({ generate });
    const currentDiagram = JSON.stringify({ next_id: 1, shapes: [] });

    await submitPrompt(result, "rename Old to New", { mode: "modify", currentDiagram });

    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith("rename Old to New", null, currentDiagram);
    expect(applyCandidate).toHaveBeenCalledWith(candidate, { mode: "modify" });
  });

  it("0023-A2: oversized currentDiagram emits no request, sets the contract length error and keeps the badge", async () => {
    const candidate = new FakeSession();
    const generate = vi.fn((): Promise<GenerationOutcome> =>
      Promise.resolve(successOutcome(candidate, TELEMETRY_A)),
    );
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    expect(generate).toHaveBeenCalledTimes(1);

    await submitPrompt(result, "rename Old to New", {
      mode: "modify",
      currentDiagram: "x".repeat(MAX_CURRENT_DIAGRAM_LENGTH + 1),
    });

    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.current.generationError).toBe(
      `currentDiagram must be 1 to ${MAX_CURRENT_DIAGRAM_LENGTH} characters`,
    );
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.isGenerating).toBe(false);
  });

  it("0011-A5 0006-A6: a second success replaces the previous badge", async () => {
    const first = new FakeSession();
    const second = new FakeSession();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(first, TELEMETRY_A))
      .mockResolvedValueOnce(successOutcome(second, TELEMETRY_B));
    const { result, applyCalls } = setup({ generate });

    await submitPrompt(result, "first diagram");
    expect(result.current.telemetry).toBe(TELEMETRY_A);

    await submitPrompt(result, "second diagram");
    expect(result.current.telemetry).toBe(TELEMETRY_B);
    expect(applyCalls).toEqual([first, second]);
  });

  it("0011-A5 0006-A8: failure keeps the seeded badge exactly and stops the spinner", async () => {
    const candidate = new FakeSession();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(candidate, TELEMETRY_A))
      .mockResolvedValueOnce({ status: "error", error: "Generation failed: provider broke" });
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    await submitPrompt(result, "second diagram");

    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.generationError).toBe("Generation failed: provider broke");
    expect(result.current.isGenerating).toBe(false);
  });

  it("0011-A5 0006-A8: started clears a previously seeded error while keeping the badge", async () => {
    const candidate = new FakeSession();
    const pending = deferred<GenerationOutcome>();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(candidate, TELEMETRY_A))
      .mockResolvedValueOnce({ status: "error", error: "previous failure" })
      .mockReturnValueOnce(pending.promise);
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    await submitPrompt(result, "second diagram");
    expect(result.current.generationError).toBe("previous failure");

    act(() => {
      result.current.setPrompt("third diagram");
    });
    let pendingSubmit: Promise<void> | null = null;
    act(() => {
      pendingSubmit = result.current.submit(submitEvent());
    });
    expect(result.current.generationError).toBeNull();
    expect(result.current.isGenerating).toBe(true);
    expect(result.current.telemetry).toBe(TELEMETRY_A);

    pending.resolve(successOutcome(new FakeSession(), TELEMETRY_B));
    await act(async () => {
      await pendingSubmit;
    });
    expect(result.current.telemetry).toBe(TELEMETRY_B);
    expect(result.current.isGenerating).toBe(false);
  });

  it("0011-A8 0006-A8: refused adoption (candidate already freed by contract) keeps the badge, sets no generation error and records no telemetry", async () => {
    const first = new FakeSession();
    const refused = new FakeSession();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(first, TELEMETRY_A))
      .mockResolvedValueOnce(successOutcome(refused, TELEMETRY_B));
    const { result, applyCalls } = setup({
      generate,
      applyCandidateImpl: (session) => {
        if (session === refused) {
          // The callback contract: returning false means the candidate is freed.
          refused.free();
          return false;
        }
        return true;
      },
    });

    await submitPrompt(result, "first diagram");
    await submitPrompt(result, "second diagram");

    expect(applyCalls).toEqual([first, refused]);
    expect(refused.freeCount).toBe(1);
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.generationError).toBeNull();
    expect(result.current.isGenerating).toBe(false);
  });

  it("0011-A6 0006-A4: whitespace-only prompt emits no request, sets the contract length error and keeps the badge", async () => {
    const candidate = new FakeSession();
    const generate = vi.fn((): Promise<GenerationOutcome> =>
      Promise.resolve(successOutcome(candidate, TELEMETRY_A)),
    );
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    expect(generate).toHaveBeenCalledTimes(1);

    await submitPrompt(result, "   ");

    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.current.generationError).toBe("Prompt must be 1 to 1000 characters");
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.isGenerating).toBe(false);
  });

  it("0011-A6 0006-A2: double submit while in flight emits a single generate call", async () => {
    const pending = deferred<GenerationOutcome>();
    const generate = vi.fn((): Promise<GenerationOutcome> => pending.promise);
    const { result } = setup({ generate });

    act(() => {
      result.current.setPrompt("draw a login box");
    });
    let pendingSubmit: Promise<void> | null = null;
    act(() => {
      pendingSubmit = result.current.submit(submitEvent());
    });
    act(() => {
      void result.current.submit(submitEvent());
    });

    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.current.isGenerating).toBe(true);

    pending.resolve(successOutcome(new FakeSession(), TELEMETRY_A));
    await act(async () => {
      await pendingSubmit;
    });
    expect(result.current.isGenerating).toBe(false);
    expect(result.current.telemetry).toBe(TELEMETRY_A);
  });

  it("0011-A5 0006-A8: generate throwing surfaces its error, keeps the badge and stops the spinner", async () => {
    const candidate = new FakeSession();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(candidate, TELEMETRY_A))
      .mockRejectedValueOnce(new Error("network down"));
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    await submitPrompt(result, "second diagram");

    expect(result.current.generationError).toBe("Error: network down");
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.isGenerating).toBe(false);
  });

  it("0011-A7: unmount with late success frees the candidate once, never calls applyCandidate and dispatches nothing afterwards", async () => {
    const candidate = new FakeSession();
    const pending = deferred<GenerationOutcome>();
    const generate = vi.fn((): Promise<GenerationOutcome> => pending.promise);
    const { result, unmount, applyCalls, setMounted } = setup({ generate });

    act(() => {
      result.current.setPrompt("draw a login box");
    });
    let pendingSubmit: Promise<void> | null = null;
    act(() => {
      pendingSubmit = result.current.submit(submitEvent());
    });
    expect(result.current.isGenerating).toBe(true);

    setMounted(false);
    unmount();
    pending.resolve(successOutcome(candidate, TELEMETRY_A));
    await flushMicrotasks();
    void pendingSubmit;

    expect(candidate.freeCount).toBe(1);
    expect(applyCalls).toHaveLength(0);
    expect(result.current.telemetry).toBeNull();
    expect(result.current.generationError).toBeNull();
  });

  it("0011-A7 0006-A8: unmount with late failure dispatches nothing afterwards", async () => {
    const pending = deferred<GenerationOutcome>();
    const generate = vi.fn((): Promise<GenerationOutcome> => pending.promise);
    const { result, unmount, applyCalls, setMounted } = setup({ generate });

    act(() => {
      result.current.setPrompt("draw a login box");
    });
    let pendingSubmit: Promise<void> | null = null;
    act(() => {
      pendingSubmit = result.current.submit(submitEvent());
    });

    setMounted(false);
    unmount();
    pending.resolve({ status: "error", error: "late failure" });
    await flushMicrotasks();
    void pendingSubmit;

    expect(applyCalls).toHaveLength(0);
    expect(result.current.generationError).toBeNull();
    expect(result.current.telemetry).toBeNull();
    // State stays frozen at its unmount-time values: no late dispatch landed.
    expect(result.current.isGenerating).toBe(true);
  });

  it("0008-A7: clearTelemetryBadge drops the badge and keeps a generation error untouched", async () => {
    const candidate = new FakeSession();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(candidate, TELEMETRY_A))
      .mockResolvedValueOnce({ status: "error", error: "Generation failed: provider broke" });
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    await submitPrompt(result, "second diagram");
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.generationError).toBe("Generation failed: provider broke");

    act(() => {
      result.current.clearTelemetryBadge();
    });

    expect(result.current.telemetry).toBeNull();
    expect(result.current.generationError).toBe("Generation failed: provider broke");
    expect(result.current.isGenerating).toBe(false);
  });

  it("0007-A1: clearGenerationState drops the badge and the generation error on session replacement by file", async () => {
    const candidate = new FakeSession();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(successOutcome(candidate, TELEMETRY_A))
      .mockResolvedValueOnce({ status: "error", error: "Generation failed: provider broke" });
    const { result } = setup({ generate });

    await submitPrompt(result, "first diagram");
    await submitPrompt(result, "second diagram");
    expect(result.current.telemetry).toBe(TELEMETRY_A);
    expect(result.current.generationError).toBe("Generation failed: provider broke");

    act(() => {
      result.current.clearGenerationState();
    });

    expect(result.current.telemetry).toBeNull();
    expect(result.current.generationError).toBeNull();
    expect(result.current.isGenerating).toBe(false);
  });
});
