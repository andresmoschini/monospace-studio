import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import { openSampleSession } from "./test/support/sample-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { CREATION_EXAMPLES, MODIFY_EXAMPLES } from "./workspace/ai-prompt-config.ts";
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
  return document.getElementById("diagram-prompt") as HTMLTextAreaElement;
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

function expectAllChipsDisabled(disabled: boolean): void {
  for (const example of CREATION_EXAMPLES) {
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

describe("App AI modal ergonomics and entry points (specs 0018, 0032, 0049)", () => {
  it("0018-A1 0049-A11: a successful generation closes the modal and shows the toast outside the form", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse()));
    render(<App openSession={openSampleSession} />);

    openAiModal();
    submitAiPrompt("a login box");

    const toast = await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    expect(toast.closest("form")).toBeNull();
    expect(toast.getAttribute("role")).toBe("status");
    expect(toast.closest(".toast-container")).not.toBeNull();
  });

  it("0018-A2 0049-A11: Enter keeps a newline while Ctrl+Enter and Cmd+Enter submit; blank prompts validate inline", async () => {
    const fetchFn = vi.fn().mockResolvedValue(successResponse());
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    expect(fireEvent.keyDown(promptInput(), { key: "Enter" })).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
    for (const guard of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }]) {
      expect(fireEvent.keyDown(promptInput(), { key: "Enter", ctrlKey: true, ...guard })).toBe(
        true,
      );
    }
    expect(fetchFn).not.toHaveBeenCalled();

    fireEvent.keyDown(promptInput(), { key: "Enter", ctrlKey: true });
    await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(fetchFn).toHaveBeenCalledTimes(1);

    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a second box" } });
    fireEvent.keyDown(promptInput(), { key: "Enter", metaKey: true });
    await waitFor(() => {
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    submitAiPrompt("   ");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Prompt must be 1 to 1000 characters");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
  });

  it("0018-A2 0049-A11: Ctrl+Enter does not double-submit while generation is in flight", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.keyDown(promptInput(), { key: "Enter", ctrlKey: true });
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    fireEvent.keyDown(promptInput(), { key: "Enter", ctrlKey: true });
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);

    pending.resolve(successResponse());
    await screen.findByText("Generated with Luna · medium (1.2s)");
  });

  it("0018-A3 0049-A11: spinner renders only while generating, is hidden from assistive tech, and reduced motion disables it", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));

    const spinner = await screen.findByTestId("prompt-spinner");
    expect(spinner.getAttribute("aria-hidden")).toBe("true");
    expect(spinner.closest(".prompt-loading")?.getAttribute("role")).toBe("status");

    pending.resolve(successResponse());
    await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(screen.queryByTestId("prompt-spinner")).toBeNull();

    const css = readFileSync(join(process.cwd(), "src/styles/prompt.css"), "utf8");
    const reducedMotion = extractReducedMotionBlock(css);
    expect(reducedMotion).toContain(".prompt-spinner");
    expect(reducedMotion).toContain("animation: none");
  });

  it("0018-A3 0049-A11: spinner disappears after an error while the modal keeps the prompt and alert inline", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    pending.resolve(jsonResponse({ error: "Rate limit exceeded" }, 429));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Rate limit exceeded");
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    expect(promptInput().value).toBe("a login box");
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    });
  });

  it("0018-A4 0049-A10: creation chips render in Create/Replace, fill and focus the textarea, and do not auto-submit", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    render(
      <App openSession={() => new FakeSession({ description: { next_id: 1, shapes: [] } })} />,
    );

    openAiModal();
    expect(CREATION_EXAMPLES).toHaveLength(4);
    for (const example of CREATION_EXAMPLES) {
      expect(screen.getByRole("button", { name: example.label })).toBeTruthy();
    }

    const first = CREATION_EXAMPLES[0];
    const second = CREATION_EXAMPLES[1];
    if (first === undefined || second === undefined) {
      throw new Error("missing example");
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

  it("0018-A5 0049-A11: example chips and submit disable while generating and re-enable when an error settles", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.click(aiModeRadio("Create / Replace"));
    expectAllChipsDisabled(false);

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expectAllChipsDisabled(true);

    pending.resolve(jsonResponse({ error: "Rate limit exceeded" }, 429));
    await screen.findByRole("alert");
    await waitFor(() => {
      expectAllChipsDisabled(false);
    });
  });

  it("0018-A5 0049-A11: after success the modal closes and reopened chips are enabled", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.click(aiModeRadio("Create / Replace"));
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expectAllChipsDisabled(true);

    pending.resolve(successResponse());
    await screen.findByText("Generated with Luna · medium (1.2s)");
    openAiModal();
    fireEvent.click(aiModeRadio("Create / Replace"));
    expectAllChipsDisabled(false);
  });

  it("0032-A1: shows the labelled Profile select with exact options, defaults to luna-medium and disables it while generating", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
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

    pending.resolve(jsonResponse({ error: "Rate limit exceeded" }, 429));
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(select.disabled).toBe(false);
    });
  });

  it("0032-A1 0032-A4 0049-A11: sends the selected profile key on initial and repair requests and names it in the toast", async () => {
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

    openAiModal();
    fireEvent.change(screen.getByLabelText("Profile"), { target: { value: "luna-low" } });
    submitAiPrompt("a login box");

    const toast = await screen.findByText("Generated with Luna · low (1.2s)");
    expect(toast.textContent).toBe("Generated with Luna · low (1.2s)");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const call of fetchFn.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      expect(body.profile).toBe("luna-low");
      expect("model" in body).toBe(false);
      expect("effort" in body).toBe(false);
    }
  });

  it("0032-A4 0049-A11: a malformed telemetry error keeps the previous picture and shows the alert inline", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse({ latencyMs: 1200 }))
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

    openAiModal();
    submitAiPrompt("a login box");
    await screen.findByText("Generated with Luna · medium (1.2s)");
    const picture = screen.getByTestId("diagram-output").textContent;

    openAiModal();
    submitAiPrompt("another login box");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    expect(screen.getByTestId("diagram-output").textContent).toBe(picture);
  });

  it("0049-A10: File -> New from AI opens the modal in Create / Replace and switches contextual example chips", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("fetch must not be called"))),
    );
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New from AI" }));
    const dialog = screen.getByTestId("ai-prompt-modal");
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(aiModeRadio("Modify").checked).toBe(false);
    expect(aiModeRadio("Add below").checked).toBe(false);

    for (const example of CREATION_EXAMPLES) {
      expect(screen.getByRole("button", { name: example.label })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: MODIFY_EXAMPLES[0]?.label })).toBeNull();

    fireEvent.click(aiModeRadio("Modify"));
    expect(aiModeRadio("Modify").checked).toBe(true);
    for (const example of MODIFY_EXAMPLES) {
      expect(screen.getByRole("button", { name: example.label })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: CREATION_EXAMPLES[0]?.label })).toBeNull();

    fireEvent.click(aiModeRadio("Add below"));
    expect(aiModeRadio("Add below").checked).toBe(true);
    for (const example of CREATION_EXAMPLES) {
      expect(screen.getByRole("button", { name: example.label })).toBeTruthy();
    }
  });

  it("0049-A10: the floating pill opens Modify with shapes and Create / Replace on an empty canvas where other modes disable", () => {
    const { unmount } = render(<App openSession={openSampleSession} />);
    fireEvent.click(screen.getByTestId("ai-floating-pill"));
    expect(aiModeRadio("Modify").checked).toBe(true);
    expect(aiModeRadio("Modify").disabled).toBe(false);
    expect(aiModeRadio("Add below").disabled).toBe(false);
    expect(aiModeRadio("Create / Replace").disabled).toBe(false);
    unmount();

    render(
      <App openSession={() => new FakeSession({ description: { next_id: 1, shapes: [] } })} />,
    );
    fireEvent.click(screen.getByTestId("ai-floating-pill"));
    expect(aiModeRadio("Create / Replace").checked).toBe(true);
    expect(aiModeRadio("Modify").disabled).toBe(true);
    expect(aiModeRadio("Add below").disabled).toBe(true);
  });

  it("0049-A11: keeps Tab inside the dialog while generating disables every control", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    const dialog = screen.getByTestId("ai-prompt-modal");
    expect(fireEvent.keyDown(dialog, { key: "Tab" })).toBe(false);
    expect(document.activeElement).toBe(dialog);

    pending.resolve(successResponse());
    await screen.findByText("Generated with Luna · medium (1.2s)");
  });

  it("0049-A11: closes on backdrop mousedown unless generating or the click lands inside the dialog", async () => {
    const pending = stubDeferredFetch();
    render(<App openSession={openSampleSession} />);

    openAiModal();
    fireEvent.mouseDown(screen.getByTestId("ai-prompt-modal"));
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();

    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    const generatingBackdrop = document.querySelector(".ai-modal-backdrop");
    if (generatingBackdrop === null) {
      throw new Error("backdrop not found");
    }
    fireEvent.mouseDown(generatingBackdrop);
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();

    pending.resolve(successResponse());
    await screen.findByText("Generated with Luna · medium (1.2s)");

    openAiModal();
    const backdrop = document.querySelector(".ai-modal-backdrop");
    if (backdrop === null) {
      throw new Error("backdrop not found");
    }
    fireEvent.mouseDown(backdrop);
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
  });

  it("0049-A10 0049-A11: Trap focus with Tab, close on Escape, and keep the prompt when closing without submitting", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    openAiModal();
    const dialog = screen.getByTestId("ai-prompt-modal");
    const close = screen.getByRole("button", { name: "Close AI prompt" });
    const submit = screen.getByRole("button", { name: /Generate diagram/i });
    expect(document.activeElement).toBe(promptInput());

    submit.focus();
    fireEvent.keyDown(submit, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(submit);

    fireEvent.change(promptInput(), { target: { value: "draft to keep" } });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();

    openAiModal();
    expect(promptInput().value).toBe("draft to keep");
  });

  it("0049-A11: isolates canvas shortcuts, Space pan, and focus while the AI modal is open or generating", async () => {
    const pending = stubDeferredFetch();
    const onPerform = vi.fn();
    let wrapped = false;
    render(
      <App
        openSession={(description) => {
          const session = openSampleSession(description);
          if (!wrapped) {
            wrapped = true;
            const origPerform = session.perform.bind(session);
            vi.spyOn(session, "perform").mockImplementation((command) => {
              onPerform(command);
              return origPerform(command);
            });
          }
          return session;
        }}
      />,
    );

    // Create and select a box first so Delete / Arrow shortcuts would mutate if not blocked.
    fireEvent.click(screen.getByRole("button", { name: "Box" }));
    document.body.focus();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onPerform).toHaveBeenCalledTimes(1);
    // 0052-A5: Enter keeps Box active; 0052-A6: V is an explicit exit back to Select.
    expect(screen.getByRole("button", { name: "Box" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "v" });
    expect(screen.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    onPerform.mockClear();

    openAiModal();
    const dialog = screen.getByTestId("ai-prompt-modal");
    const close = screen.getByRole("button", { name: "Close AI prompt" });
    const submit = screen.getByRole("button", { name: /Generate diagram/i });

    // Shift+Tab from the dialog container itself wraps to the last focusable control.
    dialog.focus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(submit);

    // Non-editable controls inside the modal must not trigger canvas shortcuts or Space pan.
    close.focus();
    fireEvent.keyDown(close, { key: "Delete" });
    fireEvent.keyDown(close, { key: "ArrowRight" });
    fireEvent.keyDown(close, { key: "b" });
    fireEvent.keyDown(close, { key: "z", ctrlKey: true });
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    expect(onPerform).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Select" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(
      screen.getByRole("main", { name: "Diagram canvas" }).getAttribute("data-pan-mode"),
    ).toBeNull();

    // Window-level Escape while idle closes the modal without closing About & Roadmap.
    document.body.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    expect(document.getElementById("about-drawer")?.hasAttribute("inert")).toBe(false);

    // While generating disables controls, focus moves onto the dialog and Escape stays blocked.
    openAiModal();
    fireEvent.change(promptInput(), { target: { value: "a login box" } });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId("ai-prompt-modal"));

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    expect(document.getElementById("about-drawer")?.hasAttribute("inert")).toBe(false);

    pending.resolve(successResponse());
    await screen.findByText("Generated with Luna · medium (1.2s)");
  });

  it("0051-A8: restores focus to New from AI and the remounted Ask AI pill on dismissal", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("fetch must not be called"))),
    );
    render(<App openSession={openSampleSession} />);
    expect(document.activeElement).not.toBe(screen.getByTestId("ai-floating-pill"));

    const newFromAi = screen.getByRole("button", { name: "New from AI" });
    newFromAi.focus();
    fireEvent.click(newFromAi);
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close AI prompt" }));
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    expect(document.activeElement).toBe(newFromAi);

    newFromAi.focus();
    fireEvent.click(newFromAi);
    fireEvent.keyDown(screen.getByTestId("ai-prompt-modal"), { key: "Escape" });
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    expect(document.activeElement).toBe(newFromAi);

    const pill = screen.getByTestId("ai-floating-pill");
    pill.focus();
    fireEvent.click(pill);
    const dialog = screen.getByTestId("ai-prompt-modal");
    const backdrop = dialog.parentElement as HTMLElement;
    fireEvent.mouseDown(backdrop);
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    const remountedPill = screen.getByTestId("ai-floating-pill");
    expect(remountedPill).not.toBe(pill);
    expect(document.activeElement).toBe(remountedPill);
  });

  it("0051-A8: falls back to the remounted pill when the pill was clicked without focus", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("fetch must not be called"))),
    );
    render(<App openSession={openSampleSession} />);

    const pill = screen.getByTestId("ai-floating-pill");
    expect(document.activeElement).not.toBe(pill);
    fireEvent.click(pill);
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close AI prompt" }));
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    const remountedPill = screen.getByTestId("ai-floating-pill");
    expect(remountedPill).not.toBe(pill);
    expect(document.activeElement).toBe(remountedPill);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("0051-A8: falls back to the pill when the toolbar trigger is removed before close", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("fetch must not be called"))),
    );
    render(<App openSession={openSampleSession} />);

    const newFromAi = screen.getByRole("button", { name: "New from AI" });
    newFromAi.focus();
    fireEvent.click(newFromAi);
    expect(screen.getByTestId("ai-prompt-modal")).toBeTruthy();
    newFromAi.remove();
    fireEvent.click(screen.getByRole("button", { name: "Close AI prompt" }));
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("ai-floating-pill"));
  });

  it("0051-A8: restores focus after successful generation from toolbar and pill", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(successResponse())),
    );
    const first = render(<App openSession={openSampleSession} />);

    const newFromAi = screen.getByRole("button", { name: "New from AI" });
    newFromAi.focus();
    fireEvent.click(newFromAi);
    fireEvent.change(document.getElementById("diagram-prompt") as HTMLTextAreaElement, {
      target: { value: "a login box" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    await screen.findByText("Generated with Luna · medium (1.2s)");
    expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(newFromAi);
    });
    first.unmount();

    render(<App openSession={openSampleSession} />);
    const pill = screen.getByTestId("ai-floating-pill");
    pill.focus();
    fireEvent.click(pill);
    fireEvent.change(document.getElementById("diagram-prompt") as HTMLTextAreaElement, {
      target: { value: "a login box" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate diagram/i }));
    await waitFor(() => {
      expect(screen.queryByTestId("ai-prompt-modal")).toBeNull();
      expect(document.activeElement).toBe(screen.getByTestId("ai-floating-pill"));
    });
  });
});
