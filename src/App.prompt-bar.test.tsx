import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { STARTER_PROMPTS } from "./workspace/starter-prompts.ts";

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

function successResponse(
  telemetry: Partial<{
    model: string;
    latencyMs: number;
    tokensPerSec: number | null;
    profile: string;
    effort: string;
  }> = {},
): Response {
  return jsonResponse({
    candidate: JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 10, height: 3 },
          stroke: "light",
          text: "Login",
        },
      ],
    }),
    telemetry: {
      model: "sample-model",
      latencyMs: 1234,
      tokensPerSec: 56.7,
      profile: "luna-medium",
      effort: "medium",
      ...telemetry,
    },
  });
}

function promptInput(): HTMLTextAreaElement {
  return screen.getByLabelText(/Describe a diagram/i) as unknown as HTMLTextAreaElement;
}

function stubDeferredFetch(): { resolve: (response: Response) => void } {
  let resolvePending: ((response: Response) => void) | null = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvePending = resolve;
        }),
    ),
  );
  return {
    resolve(response: Response) {
      if (resolvePending === null) {
        throw new Error("fetch was not called");
      }
      resolvePending(response);
    },
  };
}

function expectAllStarterChipsDisabled(disabled: boolean): void {
  for (const example of STARTER_PROMPTS) {
    const button = screen.getByRole("button", {
      name: example.label,
    }) as unknown as HTMLButtonElement;
    expect(button.disabled).toBe(disabled);
  }
}

function extractReducedMotionBlock(css: string): string {
  const match = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/.exec(css);
  if (match === null) {
    throw new Error("missing @media (prefers-reduced-motion: reduce) block");
  }
  const openBrace = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = openBrace; i < css.length; i += 1) {
    if (css[i] === "{") {
      depth += 1;
    } else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return css.slice(match.index, i + 1);
      }
    }
  }
  throw new Error("unterminated @media (prefers-reduced-motion: reduce) block");
}

describe("App prompt bar ergonomics (spec 0018)", () => {
  it("0018-A1: telemetry renders in its own row outside .prompt-bar-main", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse()));
    const { container } = render(<App openSession={openSampleSession} />);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));

    const telemetry = await screen.findByTestId("generation-telemetry");
    const main = container.querySelector(".prompt-bar-main");
    expect(main).not.toBeNull();
    expect(main?.contains(telemetry)).toBe(false);
    expect(telemetry.textContent).toContain("sample-model");
    expect(telemetry.textContent).toContain("1234");
    expect(telemetry.textContent).toContain("56.7");
    const telemetryRow = telemetry.parentElement;
    const mainRow = main as HTMLElement;
    expect(mainRow.compareDocumentPosition(telemetryRow ?? telemetry)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("0018-A2: Enter submits through the form path, Shift+Enter does not submit, and blank prompts still validate", async () => {
    const fetchFn = vi.fn().mockResolvedValue(successResponse());
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    expect(fireEvent.keyDown(promptInput(), { key: "Enter", shiftKey: true })).toBe(true);
    for (const guard of [
      { isComposing: true },
      { keyCode: 229 },
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
    ]) {
      expect(fireEvent.keyDown(promptInput(), { key: "Enter", ...guard })).toBe(true);
    }
    expect(fetchFn).not.toHaveBeenCalled();

    fireEvent.keyDown(promptInput(), { key: "Enter" });
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    fireEvent.change(promptInput(), { target: { value: "   " } });
    fireEvent.keyDown(promptInput(), { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Prompt must be 1 to 1000 characters",
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("0018-A2: Enter does not double-submit while generation is in flight", async () => {
    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    const fetchFn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.keyDown(promptInput(), { key: "Enter" });
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    fireEvent.keyDown(promptInput(), { key: "Enter" });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(successResponse());
    await screen.findByTestId("generation-telemetry");
  });

  it("0018-A3: spinner renders only while generating, is hidden from assistive tech, and reduced motion disables it", async () => {
    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            pending.resolve = resolve;
          }),
      ),
    );
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));

    const spinner = await screen.findByTestId("prompt-spinner");
    expect(spinner.getAttribute("aria-hidden")).toBe("true");
    expect(spinner.closest(".prompt-loading")?.getAttribute("role")).toBe("status");

    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(successResponse());
    await screen.findByTestId("generation-telemetry");
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    });

    const css = readFileSync(join(process.cwd(), "src/styles/prompt.css"), "utf8");
    const reducedMotion = extractReducedMotionBlock(css);
    expect(reducedMotion).toContain(".prompt-spinner");
    expect(reducedMotion).toContain("animation: none");
  });

  it("0018-A3: spinner appears while generating and disappears after an error", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    pending.resolve(jsonResponse({ error: "Rate limit exceeded" }, 429));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    });
  });

  it("0018-A4: starter chips render, fill and focus the textarea, and do not auto-submit", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);

    expect(STARTER_PROMPTS.length).toBeGreaterThanOrEqual(3);
    const main = container.querySelector(".prompt-bar-main");
    const examples = container.querySelector(".prompt-examples");
    expect(main).not.toBeNull();
    expect(examples).not.toBeNull();
    expect((main as HTMLElement).compareDocumentPosition(examples as HTMLElement)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    for (const example of STARTER_PROMPTS) {
      expect(screen.getByRole("button", { name: example.label })).toBeTruthy();
    }

    const first = STARTER_PROMPTS[0];
    const second = STARTER_PROMPTS[1];
    if (first === undefined || second === undefined) {
      throw new Error("missing starter prompt");
    }
    expect(first.prompt).not.toBe(second.prompt);

    fireEvent.click(screen.getByRole("button", { name: first.label }));
    expect(promptInput().value).toBe(first.prompt);
    expect(document.activeElement).toBe(promptInput());

    fireEvent.change(promptInput(), { target: { value: "existing draft text" } });
    fireEvent.click(screen.getByRole("button", { name: second.label }));
    expect(promptInput().value).toBe(second.prompt);
    expect(document.activeElement).toBe(promptInput());
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("0018-A5: starter chips are disabled while generating and re-enabled after it settles", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    expectAllStarterChipsDisabled(false);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expectAllStarterChipsDisabled(true);

    pending.resolve(successResponse());
    await screen.findByTestId("generation-telemetry");
    await waitFor(() => {
      expectAllStarterChipsDisabled(false);
    });
  });

  it("0018-A5: starter chips re-enable after an error settles", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expectAllStarterChipsDisabled(true);

    pending.resolve(jsonResponse({ error: "Rate limit exceeded" }, 429));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() => {
      expectAllStarterChipsDisabled(false);
    });
  });

  it("0032-A1: shows the labelled Profile select with exact options, defaults to luna-medium and disables it while generating", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    const select = screen.getByLabelText("Profile") as unknown as HTMLSelectElement;
    expect(select.tagName).toBe("SELECT");
    expect(select.id).toBe("generation-profile");
    expect(select.value).toBe("luna-medium");
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ["luna-medium", "Luna · medium"],
      ["luna-low", "Luna · low"],
      ["mini-low", "Mini · low"],
    ]);

    fireEvent.change(select, { target: { value: "luna-low" } });
    expect(select.value).toBe("luna-low");
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expect(select.disabled).toBe(true);

    pending.resolve(successResponse());
    await screen.findByTestId("generation-telemetry");
    await waitFor(() => {
      expect(select.disabled).toBe(false);
    });
  });

  it("0032-A1 0032-A4: sends the selected profile key on initial and repair requests and shows profile and effort in the badge", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: "not json",
          telemetry: {
            model: "gpt-6-luna",
            latencyMs: 1200,
            tokensPerSec: 42,
            profile: "luna-low",
            effort: "low",
          },
        }),
      )
      .mockResolvedValueOnce(
        successResponse({
          model: "gpt-6-luna",
          latencyMs: 1200,
          tokensPerSec: 42,
          profile: "luna-low",
          effort: "low",
        }),
      );
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    fireEvent.change(screen.getByLabelText("Profile"), { target: { value: "luna-low" } });
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));

    const badge = await screen.findByTestId("generation-telemetry");
    expect(badge.textContent).toBe("✨ gpt-6-luna · 1200 ms · 42 tokens/s · luna-low · effort low");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const call of fetchFn.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      expect(body.profile).toBe("luna-low");
      expect("model" in body).toBe(false);
      expect("effort" in body).toBe(false);
    }
  });

  it("0032-A4: a malformed telemetry error keeps the previous picture and badge and shows an alert", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: JSON.stringify({ next_id: 1, shapes: [] }),
          telemetry: {
            model: "sample-model",
            latencyMs: 10,
            tokensPerSec: 1,
            profile: "bogus",
            effort: "low",
          },
        }),
      );
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    const firstBadge = (await screen.findByTestId("generation-telemetry")).textContent;

    fireEvent.change(promptInput(), { target: { value: "another login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByTestId("generation-telemetry").textContent).toBe(firstBadge);
  });
});
