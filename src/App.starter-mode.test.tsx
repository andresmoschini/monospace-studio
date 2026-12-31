import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession } from "./session/diagram-session.ts";
import { CREATION_EXAMPLES, MODIFY_EXAMPLES } from "./workspace/ai-prompt-config.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { validCandidate } from "./test/support/generation-fixtures.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import { aiModeRadio, openAiModal, submitAiPrompt } from "./test/support/ai-modal.ts";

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

function promptInput(): HTMLTextAreaElement {
  return document.getElementById("diagram-prompt") as HTMLTextAreaElement;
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

function openFromToolbar(): void {
  fireEvent.click(screen.getByRole("button", { name: "New from AI" }));
}

describe("starter prompt mode selection (spec 0035, spec 0049)", () => {
  it("0035-A1 0049-A10: on a non-empty canvas a creation chip fills the prompt, focuses it, and sends no request in Create / Replace", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    const session = new FakeSession({ description: ACTIVE_DESCRIPTION });
    const openSession: OpenSession = () => session;
    render(<App openSession={openSession} />);

    const first = CREATION_EXAMPLES[0];
    const second = CREATION_EXAMPLES[1];
    if (first === undefined || second === undefined) {
      throw new Error("missing creation example");
    }
    openAiModal();
    expect(aiModeRadio("Modify").checked).toBe(true);
    expect(screen.queryByRole("button", { name: first.label })).toBeNull();
    const editing = MODIFY_EXAMPLES[0];
    if (editing === undefined) {
      throw new Error("missing editing example");
    }
    expect(screen.getByRole("button", { name: editing.label })).toBeTruthy();

    fireEvent.click(aiModeRadio("Create / Replace"));
    fireEvent.click(starter(first.label));
    expect(promptInput().value).toBe(first.prompt);
    expect(document.activeElement).toBe(promptInput());
    expect(aiModeRadio("Create / Replace").checked).toBe(true);

    fireEvent.click(starter(second.label));
    expect(promptInput().value).toBe(second.prompt);
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("0035-A2 0049-A10 0049-A11: on an empty canvas a starter chip keeps Create / Replace and after generation the pill opens Modify", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(() => Promise.resolve(successResponse(validCandidate())));
    vi.stubGlobal("fetch", fetchFn);
    const openSession = createGenerationSession({ next_id: 1, shapes: [] });
    render(<App openSession={openSession} />);

    openAiModal();
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(aiModeRadio("Modify").disabled).toBe(true);
    const first = CREATION_EXAMPLES[0];
    if (first === undefined) {
      throw new Error("missing creation example");
    }
    fireEvent.click(starter(first.label));
    expect(promptInput().value).toBe(first.prompt);
    expect(aiModeRadio("Create / Replace").checked).toBe(true);

    submitAiPrompt();
    await screen.findByText("Generated with Luna · medium (1.2s)");

    openAiModal();
    expect(aiModeRadio("Modify").checked).toBe(true);
  });

  it("0035-A3 0049-A11: on a non-empty canvas a starter-initiated Create / Replace closes the modal and returns to Modify", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = CREATION_EXAMPLES[0];
    if (first === undefined) {
      throw new Error("missing creation example");
    }
    openFromToolbar();
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    fireEvent.click(starter(first.label));
    expect(aiModeRadio("Create / Replace").checked).toBe(true);

    submitAiPrompt();
    await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    openAiModal();
    expect(aiModeRadio("Modify").checked).toBe(true);
  });

  it("0035-A3 0049-A10: manually selecting Create / Replace keeps it while the modal stays open and across toolbar reopening", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    openAiModal();
    fireEvent.click(aiModeRadio("Create / Replace"));
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    submitAiPrompt("a fresh login box");
    await screen.findByText("Generated with Luna · medium (1.2s)");
    openFromToolbar();
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
  });

  it("0035-A3 0049-A10: a manual mode change after a starter chip clears the one-shot reset flag", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = CREATION_EXAMPLES[0];
    if (first === undefined) {
      throw new Error("missing creation example");
    }
    openFromToolbar();
    fireEvent.click(starter(first.label));
    fireEvent.click(aiModeRadio("Add below"));
    expect(aiModeRadio("Add below").checked).toBe(true);
    submitAiPrompt();
    await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
  });

  it("0035-A3 0049-A10: Clear after a starter click resets Create / Replace before the next generation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = CREATION_EXAMPLES[0];
    if (first === undefined) {
      throw new Error("missing creation example");
    }
    openFromToolbar();
    fireEvent.click(starter(first.label));
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    fireEvent.keyDown(screen.getByTestId("ai-prompt-modal"), { key: "Escape" });
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    openAiModal();
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(aiModeRadio("Modify").disabled).toBe(true);

    fireEvent.change(promptInput(), { target: { value: "a fresh login box" } });
    submitAiPrompt();
    await screen.findByText("Generated with Luna · medium (1.2s)");
    openAiModal();
    expect(aiModeRadio("Modify").checked).toBe(true);
  });

  it("0035-A3 0049-A11: New after a starter click resets Create / Replace before the next generation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(successResponse(validCandidate()))),
    );
    const openSession = createGenerationSession(ACTIVE_DESCRIPTION);
    render(<App openSession={openSession} />);

    const first = CREATION_EXAMPLES[0];
    if (first === undefined) {
      throw new Error("missing creation example");
    }
    openFromToolbar();
    fireEvent.click(starter(first.label));
    fireEvent.keyDown(screen.getByTestId("ai-prompt-modal"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    openAiModal();
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(aiModeRadio("Modify").disabled).toBe(true);

    submitAiPrompt("a fresh login box");
    await screen.findByText("Generated with Luna · medium (1.2s)");
    openAiModal();
    expect(aiModeRadio("Modify").checked).toBe(true);
  });

  it("0035-A3 0049-A11: a failed starter generation keeps the modal, prompt, and Create / Replace; a retry succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "temporary outage" }, 500))
      .mockImplementation(() => Promise.resolve(successResponse(validCandidate())));
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={createGenerationSession(ACTIVE_DESCRIPTION)} />);

    const first = CREATION_EXAMPLES[0];
    if (first === undefined) {
      throw new Error("missing creation example");
    }
    openFromToolbar();
    fireEvent.click(starter(first.label));
    submitAiPrompt();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("temporary outage");
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(promptInput().value).toBe(first.prompt);

    submitAiPrompt();
    await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
  });
});
