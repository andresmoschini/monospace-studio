import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { validCandidate } from "./test/support/generation-fixtures.ts";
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

function modifyModeRadio(): HTMLInputElement {
  return screen.getByRole("radio", { name: "Modify" }) as unknown as HTMLInputElement;
}

function addModeRadio(): HTMLInputElement {
  return screen.getByRole("radio", { name: "Add" }) as unknown as HTMLInputElement;
}

function replaceModeRadio(): HTMLInputElement {
  return screen.getByRole("radio", { name: "Replace" }) as unknown as HTMLInputElement;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function successResponse(candidate: string, model = "sample-model"): Response {
  return jsonResponse({
    candidate,
    telemetry: {
      model,
      latencyMs: 1234,
      tokensPerSec: 56.7,
      profile: "luna-medium",
      effort: "medium",
    },
  });
}

function boxJson(id: number, x: number, text: string): Description["shapes"][number] {
  return {
    kind: "box",
    id,
    at: { x, y: 0 },
    size: { width: text.length + 4, height: 3 },
    stroke: "light",
    text,
  };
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

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function disabled(name: string): boolean {
  return screen.getByRole("button", { name }).hasAttribute("disabled");
}

function openJsonFile(contents: string): void {
  const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  const file = new File([contents], "diagram.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
}

describe("App keep current drawing (spec 0014)", () => {
  it("0014-A1: the generation mode defaults to Modify and changing it starts no generation", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    const modify = screen.getByRole("radio", { name: "Modify" }) as unknown as HTMLInputElement;
    const add = addModeRadio();
    expect(modify.checked).toBe(true);
    expect(add.checked).toBe(false);

    fireEvent.click(add);
    expect(add.checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(screen.queryByText("Generating your diagram…")).toBeNull();

    fireEvent.click(replaceModeRadio());
    expect(replaceModeRadio().checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("0014-A2 0014-A3: keep mode imports only, keeps the drawing, and one Undo/Redo round-trips it", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const keepBox = JSON.stringify({ next_id: 2, shapes: [boxJson(1, 20, "Right")] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(keepBox)));
    const { container } = render(<App openSession={openSampleSession} />);

    const leftFile = JSON.stringify({ next_id: 2, shapes: [boxJson(1, 0, "Left")] });
    openJsonFile(leftFile);
    await waitFor(() => {
      expect(pictureText()).toContain("Left");
    });
    expect(pictureText()).not.toContain("Right");
    expect(disabled("Undo")).toBe(true);
    performSpy.mockClear();

    fireEvent.click(addModeRadio());
    submitPrompt(container, "a right box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const commands = performSpy.mock.calls
      .map(([command]) => command as { kind: string })
      .filter((command) => command.kind === "clear" || command.kind === "import");
    expect(commands.map((command) => command.kind)).toEqual(["import"]);
    expect(pictureText()).toContain("Left");
    expect(pictureText()).toContain("Right");
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).toContain("Left");
    expect(pictureText()).not.toContain("Right");
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).toContain("Left");
    expect(pictureText()).toContain("Right");
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);
  });

  it("0014-A2: an empty candidate in keep mode records zero steps and keeps the drawing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(JSON.stringify({ next_id: 1, shapes: [] }))),
    );
    const { container } = render(<App openSession={openSampleSession} />);
    const leftFile = JSON.stringify({ next_id: 2, shapes: [boxJson(1, 0, "Left")] });
    openJsonFile(leftFile);
    await waitFor(() => {
      expect(pictureText()).toContain("Left");
    });

    fireEvent.click(addModeRadio());
    submitPrompt(container, "nothing");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(pictureText()).toContain("Left");
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);
  });

  it("0014-A4: the mode used is the one at submit time, even if it changes in flight", async () => {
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
    const active = new FakeSession({
      description: JSON.parse(validCandidate()) as Description,
      renderText: (window) => `${"before".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "import" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: JSON.parse(validCandidate()) as Description });
    const queue: FakeSession[] = [active, candidate];
    const openSession: OpenSession = () => queue.shift() ?? new FakeSession();
    const { container } = render(<App openSession={openSession} />);

    fireEvent.click(addModeRadio());
    expect(addModeRadio().checked).toBe(true);
    submitPrompt(container, "a login box");
    expect(await screen.findByText("Generating your diagram…")).toBeTruthy();

    fireEvent.click(replaceModeRadio());
    expect(replaceModeRadio().checked).toBe(true);
    expect(addModeRadio().checked).toBe(false);
    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(successResponse(validCandidate()));

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(active.commands).toEqual([
      { kind: "import", diagram: JSON.parse(validCandidate()) as unknown },
    ]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0014-A5: a failed generation in keep mode alerts and leaves picture, history and badge unchanged", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        successResponse(
          JSON.stringify({ next_id: 2, shapes: [boxJson(1, 0, "Seed")] }),
          "seed-model",
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ error: "Rate limit exceeded" }, 429));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);

    submitPrompt(container, "a seed box");
    expect((await screen.findByTestId("generation-telemetry")).textContent).toContain("seed-model");
    const before = pictureText();
    const undoBefore = disabled("Undo");
    const redoBefore = disabled("Redo");
    expect(undoBefore).toBe(false);
    expect(redoBefore).toBe(true);

    fireEvent.click(addModeRadio());
    submitPrompt(container, "a right box");

    expect((await screen.findByRole("alert")).textContent).toContain("Rate limit exceeded");
    expect(pictureText()).toBe(before);
    expect(disabled("Undo")).toBe(undoBefore);
    expect(disabled("Redo")).toBe(redoBefore);
    expect(screen.getByTestId("generation-telemetry").textContent).toContain("seed-model");
  });

  it("0014-A6: with no active session, Modify/Add are disabled, Replace is checked, and generation adopts the candidate", async () => {
    const candidate = new FakeSession({
      description: JSON.parse(validCandidate()) as Description,
      renderText: (window) => `${"Login".padEnd(window.width, " ")}\n`,
    });
    let opens = 0;
    const openSession: OpenSession = () => {
      opens += 1;
      if (opens === 1) {
        throw new Error("initial open failed for test");
      }
      return candidate;
    };
    const fetchFn = vi.fn().mockResolvedValue(successResponse(validCandidate()));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSession} />);

    expect(modifyModeRadio().disabled).toBe(true);
    expect(addModeRadio().disabled).toBe(true);
    expect(replaceModeRadio().disabled).toBe(false);
    expect(replaceModeRadio().checked).toBe(true);

    submitPrompt(container, "a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const requestBody = JSON.parse(init.body as string) as Record<string, unknown>;
    expect("occupied" in requestBody).toBe(false);
    expect("currentDiagram" in requestBody).toBe(false);
    expect(pictureText()).toContain("Login");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(candidate.commands).toEqual([]);
    expect(candidate.freed).toBe(false);
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);
  });

  it("0014-A7: with Modify selected, generation still clears then imports", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const keepBox = JSON.stringify({ next_id: 2, shapes: [boxJson(1, 20, "Right")] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(keepBox)));
    const { container } = render(<App openSession={openSampleSession} />);

    openJsonFile(JSON.stringify({ next_id: 2, shapes: [boxJson(1, 0, "Left")] }));
    await waitFor(() => {
      expect(pictureText()).toContain("Left");
    });
    expect(addModeRadio().checked).toBe(false);
    performSpy.mockClear();

    submitPrompt(container, "a right box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const commands = performSpy.mock.calls
      .map(([command]) => command as { kind: string })
      .filter((command) => command.kind === "clear" || command.kind === "import");
    expect(commands.map((command) => command.kind)).toEqual(["clear", "import"]);
    expect(pictureText()).toContain("Right");
    expect(pictureText()).not.toContain("Left");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).not.toContain("Right");
    expect(pictureText()).not.toContain("Left");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).toContain("Left");
  });
});
