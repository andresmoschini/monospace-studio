import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { validCandidate } from "./test/support/generation-fixtures.ts";
import App from "./App.tsx";
import { DIAGRAM_STORAGE_KEY, isolateDiagramStorage } from "./test/support/storage-isolation.ts";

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

function radio(name: string): HTMLInputElement {
  return screen.getByRole("radio", { name }) as unknown as HTMLInputElement;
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

function bodies(fetchFn: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return fetchFn.mock.calls.map((call) => {
    const [, init] = call as unknown as [string, RequestInit];
    return JSON.parse(init.body as string) as Record<string, unknown>;
  });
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

const CANDIDATE_DESCRIPTION: Description = JSON.parse(validCandidate()) as Description;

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

describe("App iterative AI editing (spec 0023)", () => {
  it("0023-A1: renders Modify/Add/Replace, defaults to Modify, and selects Replace on an empty canvas", async () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    expect(screen.queryByLabelText("Keep current drawing")).toBeNull();
    expect(radio("Modify").checked).toBe(true);
    expect(radio("Add").checked).toBe(false);
    expect(radio("Replace").checked).toBe(false);

    fireEvent.click(radio("Add"));
    expect(radio("Add").checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();

    fireEvent.click(radio("Replace"));
    expect(radio("Replace").checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();

    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File([JSON.stringify({ next_id: 1, shapes: [] })], "empty.json", {
      type: "application/json",
    });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(radio("Modify").disabled).toBe(true);
    });
    expect(radio("Add").disabled).toBe(true);
    expect(radio("Replace").disabled).toBe(false);
    expect(radio("Replace").checked).toBe(true);
  });

  it("0023-A1: the mode captured at submit time controls how the in-flight response applies", async () => {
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
      description: ACTIVE_DESCRIPTION,
      renderText: (window) => `${"before".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "import" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    const openSession: OpenSession = () => queue.shift() ?? new FakeSession();
    const { container } = render(<App openSession={openSession} />);

    fireEvent.click(radio("Add"));
    submitPrompt(container, "a login box");
    expect(await screen.findByText("Generating your diagram…")).toBeTruthy();
    fireEvent.click(radio("Replace"));
    expect(radio("Replace").checked).toBe(true);

    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(successResponse(validCandidate()));
    await screen.findByTestId("generation-telemetry");

    expect(active.commands).toEqual([{ kind: "import", diagram: CANDIDATE_DESCRIPTION }]);
  });

  it("0023-A2: Modify sends currentDiagram on initial and repair, omits occupied, and applies clear + import", async () => {
    const active = new FakeSession({
      description: ACTIVE_DESCRIPTION,
      footprint: { min: { x: 0, y: 0 }, max: { x: 300, y: 120 } },
      owners: ownersWith([[0, 0, 1]]),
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
      .mockResolvedValueOnce(successResponse("not json"))
      .mockResolvedValueOnce(successResponse(validCandidate()));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSession} />);

    clickCell(0, 0);
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 1");

    const viewport = container.querySelector("main.canvas-viewport");
    if (viewport === null) {
      throw new Error("canvas viewport not found");
    }
    viewport.scrollLeft = 80;
    viewport.scrollTop = 60;
    fireEvent.scroll(viewport);
    await waitFor(() => {
      const latest = active.renderCalls[active.renderCalls.length - 1];
      expect(latest?.x).toBeGreaterThan(0);
      expect(latest?.y).toBeGreaterThan(0);
    });
    const rectBefore = active.renderCalls[active.renderCalls.length - 1];
    const summaryBefore = screen.getByTestId("owners-summary").textContent;
    const scrollLeftBefore = viewport.scrollLeft;
    const scrollTopBefore = viewport.scrollTop;
    const rendersBefore = active.renderCalls.length;

    submitPrompt(container, "rename Old to New");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const requestBodies = bodies(fetchFn);
    for (const body of requestBodies) {
      expect(body.currentDiagram).toBe(JSON.stringify(ACTIVE_DESCRIPTION));
      expect("occupied" in body).toBe(false);
    }
    expect(requestBodies[1]?.repair).toBeTruthy();
    expect(active.commands).toEqual([
      { kind: "clear" },
      { kind: "import", diagram: CANDIDATE_DESCRIPTION },
    ]);
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
    expect(active.renderCalls.length).toBeGreaterThan(rendersBefore);
    expect(active.renderCalls[active.renderCalls.length - 1]).toEqual(rectBefore);
    expect(viewport.scrollLeft).toBe(scrollLeftBefore);
    expect(viewport.scrollTop).toBe(scrollTopBefore);
    expect(screen.getByTestId("owners-summary").textContent).toBe(summaryBefore);
  });

  it("0023-A2: Modify rolls back the clear when import throws", async () => {
    const active = new FakeSession({
      description: ACTIVE_DESCRIPTION,
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind === "clear") {
          return { kind: "applied", affected: "whole" };
        }
        if (command.kind === "import") {
          throw new Error("import refused for test");
        }
        return { kind: "noop" };
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const queue: FakeSession[] = [active, candidate];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse(validCandidate())));
    const { container } = render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    submitPrompt(container, "rename Old to New");

    expect((await screen.findByRole("alert")).textContent).toContain("import refused for test");
    expect(active.undoCalls).toBe(1);
    expect(candidate.freeCount).toBe(1);
  });

  it("0023-A2: aborts Modify submit, preserves the canvas, and alerts if session.serialize throws", async () => {
    const active = new FakeSession({
      description: ACTIVE_DESCRIPTION,
      renderText: (window) => `${"Old diagram".padEnd(window.width, " ")}\n`,
    });
    vi.spyOn(active, "serialize").mockImplementation(() => {
      throw new Error("serialize failed for test");
    });
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={() => active} />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "rename Old to New" } },
    );
    const form = container.querySelector("form.prompt-bar");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    const notCancelled = fireEvent.submit(form);

    expect(notCancelled).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(active.commands).toEqual([]);
    expect(screen.getByTestId("diagram-output").textContent).toContain("Old diagram");
    expect((await screen.findByRole("alert")).textContent).toContain("serialize failed for test");
  });

  it("0023-A3: Add sends occupied without currentDiagram and imports only; Replace sends neither and clears then imports", async () => {
    const footprint = { min: { x: 1, y: 2 }, max: { x: 10, y: 5 } };
    const fetchFn = vi
      .fn()
      .mockImplementation(() => Promise.resolve(successResponse(validCandidate())));
    vi.stubGlobal("fetch", fetchFn);

    const addActive = new FakeSession({
      description: ACTIVE_DESCRIPTION,
      footprint,
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const addCandidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const addQueue: FakeSession[] = [addActive, addCandidate];
    const addRender = render(<App openSession={() => addQueue.shift() ?? new FakeSession()} />);
    fireEvent.click(radio("Add"));
    submitPrompt(addRender.container, "add a box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const addBody = bodies(fetchFn)[0];
    expect(addBody?.occupied).toEqual(footprint);
    expect("currentDiagram" in (addBody ?? {})).toBe(false);
    expect(addActive.commands).toEqual([{ kind: "import", diagram: CANDIDATE_DESCRIPTION }]);
    addRender.unmount();
    window.localStorage.removeItem(DIAGRAM_STORAGE_KEY);

    fetchFn.mockClear();
    const replaceActive = new FakeSession({
      description: ACTIVE_DESCRIPTION,
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const replaceCandidate = new FakeSession({ description: CANDIDATE_DESCRIPTION });
    const replaceQueue: FakeSession[] = [replaceActive, replaceCandidate];
    const replaceRender = render(
      <App openSession={() => replaceQueue.shift() ?? new FakeSession()} />,
    );
    fireEvent.click(radio("Replace"));
    submitPrompt(replaceRender.container, "a fresh box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const replaceBody = bodies(fetchFn)[0];
    expect("occupied" in (replaceBody ?? {})).toBe(false);
    expect("currentDiagram" in (replaceBody ?? {})).toBe(false);
    expect(replaceActive.commands).toEqual([
      { kind: "clear" },
      { kind: "import", diagram: CANDIDATE_DESCRIPTION },
    ]);
  });
});
