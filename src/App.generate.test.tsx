import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { readRenderedOrigin } from "./test/support/stage-hit-test.ts";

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

function successResponse(candidate: string, tokensPerSec: number | null = 56.7): Response {
  return jsonResponse({
    candidate,
    telemetry: {
      model: "sample-model",
      latencyMs: 1234,
      tokensPerSec,
      profile: "luna-medium",
      effort: "medium",
    },
  });
}

function boxCandidate(text: string): string {
  return JSON.stringify({
    next_id: 2,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 0, y: 0 },
        size: { width: 20, height: 3 },
        stroke: "light",
        text,
      },
    ],
  });
}

function submitPrompt(prompt: string): void {
  const replace = screen.getByRole("radio", { name: "Replace" }) as unknown as HTMLInputElement;
  fireEvent.click(replace);
  fireEvent.change(screen.getByLabelText(/Describe a diagram/i), { target: { value: prompt } });
  const button = screen.getByRole("button", { name: /Generate diagram/i });
  const form = button.closest("form");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
}

describe("App prompt generation", () => {
  it("0006-A1 0006-A6: submits the prompt, replaces the picture and shows the telemetry badge", async () => {
    const fetchFn = vi.fn().mockResolvedValue(successResponse(boxCandidate("Login")));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.getByTestId("diagram-output").textContent).toContain("Login");
    expect(screen.getByTestId("diagram-output").textContent).not.toContain("Hello");

    const badge = screen.getByTestId("generation-telemetry");
    expect(badge.textContent).toContain("sample-model");
    expect(badge.textContent).toContain("1234");
    expect(badge.textContent).toContain("56.7");

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/generate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      prompt: "a login box",
      profile: "luna-medium",
    });
  });

  it("0006-A6: shows an n/a fallback when tokensPerSec is null", async () => {
    const fetchFn = vi.fn().mockResolvedValue(successResponse(boxCandidate("Login"), null));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");

    const badge = await screen.findByTestId("generation-telemetry");
    expect(badge.textContent).toContain("sample-model");
    expect(badge.textContent).toContain("1234");
    expect(badge.textContent).toContain("n/a");
  });

  it("0006-A2: shows a loading state and disables resubmission while generation is in flight", async () => {
    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    const fetchFn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");

    expect(await screen.findByText("Generating your diagram…")).toBeTruthy();
    const generatingButton = screen.getByRole("button", { name: /Generating/i });
    expect((generatingButton as HTMLButtonElement).disabled).toBe(true);
    const promptInput = screen.getByLabelText<HTMLTextAreaElement>(/Describe a diagram/i);
    expect(promptInput.disabled).toBe(true);

    const form = generatingButton.closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(successResponse(boxCandidate("Login")));

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText("Generating your diagram…")).toBeNull();
    });
  });

  it("0006-A1 0006-A11: accepts a candidate with a stale next_id without spending the repair round", async () => {
    const staleNextId = JSON.stringify({
      next_id: 1,
      shapes: [
        {
          kind: "box",
          id: 7,
          at: { x: 0, y: 0 },
          size: { width: 20, height: 3 },
          stroke: "light",
          text: "Submit",
        },
      ],
    });
    const fetchFn = vi.fn().mockResolvedValue(successResponse(staleNextId));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a submit button");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.getByTestId("diagram-output").textContent).toContain("Submit");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("0006-A7: repairs a candidate that is not JSON once and accepts the repaired picture", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse("not json"))
      .mockResolvedValueOnce(successResponse(boxCandidate("Login")));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.getByTestId("diagram-output").textContent).toContain("Login");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const [, init] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as {
      prompt: string;
      repair: { candidate: string; error: string };
    };
    expect(body.prompt).toBe("a login box");
    expect(body.repair.candidate).toBe("not json");
    expect(body.repair.error.length).toBeGreaterThan(0);
  });

  it("0006-A7: a second refusal shows an alert and leaves the previous picture and badge unchanged", async () => {
    const duplicate = JSON.stringify({
      next_id: 3,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 1, at: { x: 6, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    });
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse(boxCandidate("Login")))
      .mockResolvedValueOnce(successResponse("not json"))
      .mockResolvedValueOnce(successResponse(duplicate));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    submitPrompt("a broken diagram");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Duplicate shape id 1");
    expect(screen.getByTestId("diagram-output").textContent).toContain("Login");
    expect(screen.getByTestId("generation-telemetry").textContent).toContain("sample-model");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("0006-A8: a rate-limit response shows an alert and leaves the previous picture unchanged", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ error: "Rate limit exceeded" }, 429));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Rate limit exceeded");
    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });

  it("0006-A8: a provider timeout shows an alert and leaves the previous picture unchanged", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: "AI provider timed out" }, 504));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a login box");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("AI provider timed out");
    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");
  });

  it("0006-A4: submitting a blank prompt shows an alert without calling /api/generate", async () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("must not be called")));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("   ");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Prompt must be 1 to 1000 characters");
    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("0009-A10: accepts a candidate whose shapes fall outside the visible window", async () => {
    const outside = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 500, y: 500 },
          size: { width: 20, height: 3 },
          stroke: "light",
          text: "Login",
        },
      ],
    });
    const fetchFn = vi.fn().mockResolvedValue(successResponse(outside));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("a far away login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    // Spec 0031: a footprint with no visible columns/rows auto-scrolls to reveal it.
    expect(screen.getByTestId("diagram-output").textContent).toContain("Login");
    expect(readRenderedOrigin()).not.toEqual({ x: 0, y: 0 });
  });

  it("0009-A10: accepts an empty diagram and renders the current window blank", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(successResponse(JSON.stringify({ next_id: 1, shapes: [] })));
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);
    submitPrompt("an empty diagram");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("canvas-dimensions").textContent).toMatch(/^\d+ × \d+$/);
  });
});
