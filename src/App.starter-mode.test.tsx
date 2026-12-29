import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession } from "./session/diagram-session.ts";
import { STARTER_PROMPTS } from "./workspace/starter-prompts.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { validCandidate } from "./test/support/generation-fixtures.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function radio(name: string): HTMLInputElement {
  return screen.getByRole("radio", { name }) as unknown as HTMLInputElement;
}

function promptInput(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(
    "A login box with a field above a button, both inside a frame",
  ) as unknown as HTMLTextAreaElement;
}

function starter(label: string): HTMLButtonElement {
  return screen.getByRole("button", { name: label }) as unknown as HTMLButtonElement;
}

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

const ACTIVE_DESCRIPTION: Description = {
  next_id: 2,
  shapes: [
    {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 10, height: 3 },
      stroke: "light",
      text: "Old",
    },
  ],
};

const CANDIDATE_DESCRIPTION = JSON.parse(validCandidate()) as Description;

function createMutableSession(initialDescription: Description): FakeSession {
  let currentDescription = initialDescription;
  return new FakeSession({
    onDescribe: () => currentDescription,
    onPerform: (command) => {
      if (command.kind === "clear") {
        currentDescription = { next_id: 1, shapes: [] };
        return { kind: "applied", affected: "whole" };
      }
      if (command.kind === "import") {
        currentDescription = command.diagram;
        return { kind: "applied", affected: "whole" };
      }
      if (command.kind === "batch") {
        for (const step of command.commands) {
          if (step.kind === "clear") {
            currentDescription = { next_id: 1, shapes: [] };
          } else if (step.kind === "import") {
            currentDescription = step.diagram;
          }
        }
        return { kind: "applied", affected: "whole" };
      }
      return { kind: "noop" };
    },
  });
}

function createGenerationSession(
  initialDescription: Description,
  extraSessions: FakeSession[] = [],
): OpenSession {
  const queue: FakeSession[] = [
    createMutableSession(initialDescription),
    ...extraSessions,
    new FakeSession({ description: CANDIDATE_DESCRIPTION }),
  ];
  return () => queue.shift() ?? new FakeSession();
}

function submitPromptForm(container: HTMLElement): void {
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
}

describe("starter prompt mode selection (spec 0035)", () => {
  it("0035-A1: on a non-empty canvas a starter chip fills the prompt, focuses it, and selects Replace without a request", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    const session = new FakeSession({ description: ACTIVE_DESCRIPTION });
    const openSession: OpenSession = () => session;
    render(<App openSession={openSession} />);

    const first = STARTER_PROMPTS[0];
    const second = STARTER_PROMPTS[1];
    if (first === undefined || second === undefined) {
      throw new Error("missing starter prompt");
    }
    expect(radio("Modify").checked).toBe(true);

    fireEvent.click(starter(first.label));
    expect(promptInput().value).toBe(first.prompt);
    expect(document.activeElement).toBe(promptInput());
    expect(radio("Replace").checked).toBe(true);
    expect(radio("Modify").checked).toBe(false);

    fireEvent.click(starter(second.label));
    expect(promptInput().value).toBe(second.prompt);
    expect(radio("Replace").checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("0035-A2: on an empty canvas a starter chip keeps the effective Replace mode and later prompts return to Modify", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(() => Promise.resolve(successResponse(validCandidate())));
    vi.stubGlobal("fetch", fetchFn);
    const openSession = createGenerationSession({ next_id: 1, shapes: [] });
    const { container } = render(<App openSession={openSession} />);

    expect(radio("Replace").checked).toBe(true);
    const first = STARTER_PROMPTS[0];
    if (first === undefined) {
      throw new Error("missing starter prompt");
    }
    fireEvent.click(starter(first.label));
    expect(promptInput().value).toBe(first.prompt);
    expect(radio("Replace").checked).toBe(true);

    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Modify").checked).toBe(true);
  });

  it("0035-A3: on a non-empty canvas a starter-initiated Replace resets to Modify after generation succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    const { container } = render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = STARTER_PROMPTS[0];
    if (first === undefined) {
      throw new Error("missing starter prompt");
    }
    expect(radio("Modify").checked).toBe(true);
    fireEvent.click(starter(first.label));
    expect(radio("Replace").checked).toBe(true);

    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Modify").checked).toBe(true);
  });

  it("0035-A3: manually selecting Replace on a non-empty canvas stays Replace after generation succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    const { container } = render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    fireEvent.click(radio("Replace"));
    expect(radio("Replace").checked).toBe(true);
    fireEvent.change(promptInput(), { target: { value: "a fresh login box" } });

    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Replace").checked).toBe(true);
  });

  it("0035-A3: a single manual mode change after a starter click clears the one-shot reset flag", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    const { container } = render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = STARTER_PROMPTS[0];
    if (first === undefined) {
      throw new Error("missing starter prompt");
    }
    fireEvent.click(starter(first.label));
    expect(radio("Replace").checked).toBe(true);

    fireEvent.click(radio("Add"));
    expect(radio("Add").checked).toBe(true);

    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Add").checked).toBe(true);
    expect(radio("Modify").checked).toBe(false);
  });

  it("0035-A3: Clear after a starter click resets starter-initiated Replace before the next generation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    const { container } = render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = STARTER_PROMPTS[0];
    if (first === undefined) {
      throw new Error("missing starter prompt");
    }
    fireEvent.click(starter(first.label));
    expect(radio("Replace").checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(radio("Replace").checked).toBe(true);
    expect(radio("Modify").disabled).toBe(true);

    fireEvent.change(promptInput(), { target: { value: "a fresh login box" } });
    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Modify").checked).toBe(true);
    expect(radio("Replace").checked).toBe(false);
  });

  it("0035-A3: New diagram after a starter click resets starter-initiated Replace before the next generation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    const openSession = createGenerationSession(ACTIVE_DESCRIPTION, [
      createMutableSession({ next_id: 1, shapes: [] }),
    ]);
    const { container } = render(<App openSession={openSession} />);

    const first = STARTER_PROMPTS[0];
    if (first === undefined) {
      throw new Error("missing starter prompt");
    }
    fireEvent.click(starter(first.label));
    expect(radio("Replace").checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "New diagram" }));
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));
    expect(radio("Replace").checked).toBe(true);
    expect(radio("Modify").disabled).toBe(true);

    fireEvent.change(promptInput(), { target: { value: "a fresh login box" } });
    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Modify").checked).toBe(true);
    expect(radio("Replace").checked).toBe(false);
  });

  it("0035-A3: a failed starter generation keeps Replace pending and resets to Modify after a successful retry", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "temporary outage" }, 500))
      .mockImplementation(() => Promise.resolve(successResponse(validCandidate())));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = STARTER_PROMPTS[0];
    if (first === undefined) {
      throw new Error("missing starter prompt");
    }
    fireEvent.click(starter(first.label));
    expect(radio("Replace").checked).toBe(true);

    submitPromptForm(container);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(radio("Replace").checked).toBe(true);

    submitPromptForm(container);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(radio("Modify").checked).toBe(true);
    expect(radio("Replace").checked).toBe(false);
  });
});
