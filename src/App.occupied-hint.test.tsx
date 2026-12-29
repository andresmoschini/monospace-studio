import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { duplicateCandidate, validCandidate } from "./test/support/generation-fixtures.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function successResponse(candidate: string): Response {
  return jsonResponse({
    candidate,
    telemetry: {
      model: "sample-model",
      latencyMs: 1234,
      tokensPerSec: 56.7,
      profile: "luna-medium",
      effort: "medium",
    },
  });
}

function submitPrompt(container: HTMLElement, prompt: string): void {
  fireEvent.change(
    screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
    { target: { value: prompt } },
  );
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
}

function addModeRadio(): HTMLInputElement {
  return screen.getByRole("radio", { name: "Add" }) as unknown as HTMLInputElement;
}

function replaceModeRadio(): HTMLInputElement {
  return screen.getByRole("radio", { name: "Replace" }) as unknown as HTMLInputElement;
}

function bodies(fetchFn: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return fetchFn.mock.calls.map((call) => {
    const [, init] = call as unknown as [string, RequestInit];
    return JSON.parse(init.body as string) as Record<string, unknown>;
  });
}

const CANDIDATE_DESCRIPTION: Description = JSON.parse(validCandidate()) as Description;

describe("App occupied area hint (spec 0015)", () => {
  it("0015-A1: keep mode sends the session footprint on the initial and repair requests", async () => {
    const footprint = { min: { x: 1, y: 2 }, max: { x: 10, y: 5 } };
    const active = new FakeSession({
      description: CANDIDATE_DESCRIPTION,
      footprint,
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    const openSession: OpenSession = () => queue.shift() ?? new FakeSession();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse(duplicateCandidate()))
      .mockResolvedValueOnce(successResponse(validCandidate()));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSession} />);

    fireEvent.click(addModeRadio());
    submitPrompt(container, "draw a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const requestBodies = bodies(fetchFn);
    expect(requestBodies[0]?.occupied).toEqual(footprint);
    expect(requestBodies[1]?.occupied).toEqual(footprint);
    expect(requestBodies[1]?.repair).toBeTruthy();
  });

  it("0015-A2: replace mode sends no occupied field", async () => {
    const fetchFn = vi.fn().mockResolvedValue(successResponse(validCandidate()));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);

    fireEvent.click(replaceModeRadio());
    submitPrompt(container, "draw a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const requestBody = bodies(fetchFn)[0];
    expect(requestBody).toBeDefined();
    expect("occupied" in (requestBody ?? {})).toBe(false);
  });

  it("0015-A2: keep mode with a null footprint sends no occupied field", async () => {
    const active = new FakeSession({
      description: CANDIDATE_DESCRIPTION,
      footprint: null,
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    const fetchFn = vi.fn().mockResolvedValue(successResponse(validCandidate()));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    fireEvent.click(addModeRadio());
    submitPrompt(container, "draw a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const requestBody = bodies(fetchFn)[0];
    expect(requestBody).toBeDefined();
    expect("occupied" in (requestBody ?? {})).toBe(false);
  });

  it("0015-A5: imported candidate shapes equal the validated candidate", async () => {
    const candidateJson = JSON.stringify({
      next_id: 4,
      shapes: [
        {
          kind: "box",
          id: 2,
          at: { x: 7, y: 3 },
          size: { width: 10, height: 3 },
          stroke: "light",
          text: "Login",
        },
        {
          kind: "box",
          id: 3,
          at: { x: 20, y: 8 },
          size: { width: 8, height: 3 },
          stroke: "light",
          text: "Next",
        },
      ],
    });
    const expected = JSON.parse(candidateJson) as Description;
    const active = new FakeSession({
      description: CANDIDATE_DESCRIPTION,
      footprint: { min: { x: 0, y: 0 }, max: { x: 10, y: 5 } },
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: expected });
    const queue: FakeSession[] = [active, candidate];
    const fetchFn = vi.fn().mockResolvedValue(successResponse(candidateJson));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    fireEvent.click(addModeRadio());
    submitPrompt(container, "two boxes");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(active.commands).toEqual([{ kind: "import", diagram: expected }]);
  });
});
