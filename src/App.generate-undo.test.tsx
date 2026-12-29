import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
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

function clickCell(row: number, column: number): void {
  const pre = screen.getByTestId("diagram-output");
  const rect = {
    x: 100,
    y: 100,
    left: 100,
    top: 100,
    width: 1000,
    height: 600,
    right: 1100,
    bottom: 700,
    toJSON: () => ({}),
  } as unknown as DOMRect;
  Object.defineProperty(pre, "getBoundingClientRect", { configurable: true, value: () => rect });
  fireEvent.click(pre, { clientX: 100 + column * 10 + 4, clientY: 100 + row * 20 + 9 });
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function disabled(name: string): boolean {
  return screen.getByRole("button", { name }).hasAttribute("disabled");
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    for (const [row, column, id] of assignments) {
      const cells = owners[row];
      if (cells !== undefined) {
        cells[column] = id;
      }
    }
    return owners;
  };
}

const TWO_BOXES: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 8, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

const CANDIDATE_DESCRIPTION: Description = JSON.parse(validCandidate()) as Description;

function openJsonFile(contents: string): void {
  const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  const file = new File([contents], "diagram.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
}

describe("App undoable generation (spec 0013)", () => {
  it("0013-A1: a generation on a non-empty canvas performs clear then import on the live session", async () => {
    let label = "Hello";
    const active = new FakeSession({
      description: TWO_BOXES,
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind === "clear" || command.kind === "import") {
          label = "Login";
          return { kind: "applied", affected: "whole" };
        }
        return { kind: "noop" };
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    const openSession: OpenSession = () => queue.shift() ?? new FakeSession();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(validCandidate())));
    const { container } = render(<App openSession={openSession} />);
    expect(pictureText()).toContain("Hello");

    submitPrompt(container, "draw a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(active.commands).toEqual([
      { kind: "clear" },
      { kind: "import", diagram: CANDIDATE_DESCRIPTION },
    ]);
    expect(active.freed).toBe(false);
    expect(candidate.freeCount).toBe(1);
    expect(pictureText()).toContain("Login");
    expect(pictureText()).not.toContain("Hello");
  });

  it("0013-A2: one Undo empties the canvas and a second restores the previous picture; Redo walks forward", async () => {
    const fetchFn = vi.fn().mockResolvedValue(successResponse(boxCandidate("Login")));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);
    const original = pictureText();
    expect(original).toContain("Hello");

    submitPrompt(container, "a login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(pictureText()).toContain("Login");
    expect(pictureText()).not.toContain("Hello");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).not.toContain("Login");
    expect(pictureText()).not.toContain("Hello");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).toBe(original);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).not.toContain("Login");
    expect(pictureText()).not.toContain("Hello");

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).toContain("Login");
    expect(pictureText()).not.toContain("Hello");
  });

  it("0013-A3: a generation on an already-empty canvas records one step", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(boxCandidate("Login"))));
    const { container } = render(<App openSession={openSampleSession} />);

    openJsonFile(JSON.stringify({ next_id: 1, shapes: [] }));
    await waitFor(() => {
      expect(pictureText()).not.toContain("Hello");
    });
    expect(disabled("Undo")).toBe(true);

    submitPrompt(container, "a login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(pictureText()).toContain("Login");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).not.toContain("Login");
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(false);
  });

  it("0013-A4: a failed validation never touches the active session; a successful one frees the candidate once", async () => {
    const active = new FakeSession({
      description: TWO_BOXES,
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active];
    const openSession: OpenSession = () => queue.shift() ?? new FakeSession();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse(duplicateCandidate()))
      .mockResolvedValueOnce(successResponse(duplicateCandidate()))
      .mockResolvedValueOnce(successResponse(validCandidate()));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSession} />);

    submitPrompt(container, "a broken diagram");
    expect((await screen.findByRole("alert")).textContent).toContain("Duplicate shape id 1");
    expect(active.commands).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    queue.push(candidate);
    submitPrompt(container, "a login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(active.commands.map((command) => command.kind)).toEqual(["clear", "import"]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A5: Undo and Redo availability follows canUndo/canRedo through a generation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(boxCandidate("Login"))));
    const { container } = render(<App openSession={openSampleSession} />);
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);

    submitPrompt(container, "a login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);
  });

  it("0013-A6: success clears selection and alert, mutations clear the badge, success sets it from its response", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse(boxCandidate("Login"), "model-a"))
      .mockResolvedValueOnce(jsonResponse({ error: "Rate limit exceeded" }, 429))
      .mockResolvedValueOnce(successResponse(boxCandidate("Second"), "model-b"));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);

    submitPrompt(container, "first diagram");
    expect((await screen.findByTestId("generation-telemetry")).textContent).toContain("model-a");
    clickCell(0, 0);
    expect(selectedText()).not.toBe("No shape selected");

    submitPrompt(container, "second diagram");
    expect((await screen.findByRole("alert")).textContent).toContain("Rate limit exceeded");

    submitPrompt(container, "third diagram");
    expect(await screen.findByText(/model-b/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(selectedText()).toBe("No shape selected");
    expect(pictureText()).toContain("Second");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });

  it("0013-A7: a failed generation alerts and leaves picture, selection, availability and badge unchanged", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(successResponse(boxCandidate("Login"), "model-a"))
      .mockResolvedValueOnce(jsonResponse({ error: "Rate limit exceeded" }, 429));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);

    submitPrompt(container, "first diagram");
    const badge = await screen.findByTestId("generation-telemetry");
    expect(badge.textContent).toContain("model-a");
    clickCell(0, 0);
    const selectedBefore = selectedText();
    const pictureBefore = pictureText();
    const undoBefore = disabled("Undo");
    const redoBefore = disabled("Redo");

    submitPrompt(container, "second diagram");

    expect((await screen.findByRole("alert")).textContent).toContain("Rate limit exceeded");
    expect(pictureText()).toBe(pictureBefore);
    expect(selectedText()).toBe(selectedBefore);
    expect(disabled("Undo")).toBe(undoBefore);
    expect(disabled("Redo")).toBe(redoBefore);
    expect(screen.getByTestId("generation-telemetry").textContent).toContain("model-a");
  });

  it("0013-A7: a throwing clear alerts and leaves picture, selection, availability and badge unchanged", async () => {
    const active = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
      onPerform: (command) => {
        if (command.kind === "clear") {
          throw new Error("clear failed for test");
        }
        return { kind: "noop" };
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(validCandidate())));
    const { container } = render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    const before = pictureText();

    submitPrompt(container, "a login box");

    expect((await screen.findByRole("alert")).textContent).toContain("clear failed for test");
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A8: when import throws after clear, the app undoes, restores the picture, alerts and frees the candidate", async () => {
    let label = "before generation";
    const active = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
      onPerform: (command) => {
        if (command.kind === "clear") {
          return { kind: "applied", affected: "whole" };
        }
        if (command.kind === "import") {
          throw new Error("import refused for test");
        }
        return { kind: "noop" };
      },
      onUndo: () => {
        label = "restored";
        return "whole";
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(validCandidate())));
    const { container } = render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    submitPrompt(container, "a login box");

    expect((await screen.findByRole("alert")).textContent).toContain("import refused for test");
    expect(active.undoCalls).toBe(1);
    expect(pictureText()).toContain("restored");
    expect(selectedText()).toBe("Selected shape: 1");
    expect(candidate.freeCount).toBe(1);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });

  it("0013-A9: with no active session, generation adopts the candidate with an empty history", async () => {
    const candidate = new FakeSession({
      description: CANDIDATE_DESCRIPTION,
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
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(validCandidate())));
    const { container } = render(<App openSession={openSession} />);
    expect(screen.getByRole("alert").textContent).toContain("initial open failed for test");

    submitPrompt(container, "a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(pictureText()).toContain("Login");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(candidate.freed).toBe(false);
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);
  });

  it("0041-A5: applyCandidate surfaces invalid reason without clearing selection or #d= hash, and accepts empty-on-empty noop", async () => {
    const invalidActive = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"existing".padEnd(window.width, " ")}\n`,
      onPerform: () => ({ kind: "invalid", reason: "import rejected by domain rule" }),
    });
    const invalidCandidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const invalidQueue: FakeSession[] = [invalidActive, invalidCandidate];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(validCandidate())));
    const first = render(<App openSession={() => invalidQueue.shift() ?? new FakeSession()} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    window.history.replaceState(null, "", "#d=keep-on-invalid");

    submitPrompt(first.container, "draw a login box");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "import rejected by domain rule",
    );
    expect(selectedText()).toBe("Selected shape: 1");
    expect(window.location.hash).toBe("#d=keep-on-invalid");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(invalidCandidate.freeCount).toBe(1);
    first.unmount();
    window.history.replaceState(null, "", "/");

    // Empty candidate on an empty canvas yields noop and succeeds without an error alert.
    const emptyJson = JSON.stringify({ next_id: 1, shapes: [] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(emptyJson)));
    const second = render(<App openSession={openSampleSession} />);
    openJsonFile(emptyJson);
    await waitFor(() => {
      expect(pictureText()).not.toContain("Hello");
    });

    submitPrompt(second.container, "keep it empty");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
