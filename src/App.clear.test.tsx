import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command, Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { clickDiagramCell } from "./test/support/stage-hit-test.ts";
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

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
}

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    for (const [row, column, id] of assignments) {
      const localRow = row - window.y;
      const localColumn = column - window.x;
      const cells = owners[localRow];
      if (cells !== undefined && localColumn >= 0 && localColumn < window.width) {
        cells[localColumn] = id;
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

describe("App clear canvas (spec 0012)", () => {
  it("0012-A3: standalone Clear is retired, File → New stays live without a session or shapes, and Undo/Redo follow canUndo/canRedo", () => {
    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    const first = render(<App openSession={failingOpen} />);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
    first.unmount();

    const empty = new FakeSession({
      description: { next_id: 1, shapes: [] },
      canUndo: true,
      canRedo: true,
    });
    const emptyRender = render(<App openSession={() => empty} />);
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);
    emptyRender.unmount();

    const filled = new FakeSession({
      description: TWO_BOXES,
      canUndo: false,
      canRedo: true,
    });
    render(<App openSession={() => filled} />);
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);
  });

  it("0012-A1 0012-A2 0012-A3: File → New dispatches one clear, empties, and Undo/Redo restore and empty again", () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const confirmSpy = vi.spyOn(window, "confirm");
    render(<App openSession={openSampleSession} />);

    const original = pictureText();
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "New" }));

    const clearCalls = performSpy.mock.calls.filter(
      ([command]) => (command as { kind: string }).kind === "clear",
    );
    expect(clearCalls).toHaveLength(1);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(pictureText()).not.toContain("Hello");
    expect(pictureText()).not.toContain("World!");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).toContain("Hello");
    expect(pictureText()).toContain("World!");
    fireEvent.click(screen.getByRole("button", { name: /Center view/i }));
    expect(pictureText()).toBe(original);
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).not.toContain("Hello");
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0012-A4: a successful clear clears the telemetry badge and any active alert", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidate: JSON.stringify({
              next_id: 2,
              shapes: [
                {
                  kind: "box",
                  id: 1,
                  at: { x: 0, y: 0 },
                  size: { width: 16, height: 3 },
                  stroke: "light",
                  text: "Login",
                },
              ],
            }),
            telemetry: {
              model: "test-model",
              latencyMs: 123,
              tokensPerSec: 45,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchFn);
    render(<App openSession={openSampleSession} />);

    const prompt = screen.getByPlaceholderText(
      "A login box with a field above a button, both inside a frame",
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.change(prompt, { target: { value: "a login box" } });
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    fireEvent.change(prompt, { target: { value: "another diagram" } });
    fireEvent.submit(form);
    expect((await screen.findByRole("alert")).textContent).toContain("Rate limit exceeded");
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "New" }));

    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0012-A4: a clear whose re-render fails still clears the generation badge", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidate: JSON.stringify({
              next_id: 2,
              shapes: [
                {
                  kind: "box",
                  id: 1,
                  at: { x: 0, y: 0 },
                  size: { width: 16, height: 3 },
                  stroke: "light",
                  text: "Login",
                },
              ],
            }),
            telemetry: {
              model: "test-model",
              latencyMs: 123,
              tokensPerSec: 45,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    let failRender = false;
    let failClear = false;
    const onPerform = (command: Command) => {
      if (command.kind === "clear") {
        if (failClear) {
          failRender = true;
        }
        return { kind: "applied", affected: "whole" } as const;
      }
      if (command.kind === "import" || command.kind === "batch") {
        return { kind: "applied", affected: "whole" } as const;
      }
      return { kind: "noop" } as const;
    };
    const renderText = (window: WindowRect): string =>
      `${window.width > 0 ? "Login" : ""}`.padEnd(window.width, " ") + "\n";
    const onRender = (): void => {
      if (failRender) {
        throw new Error("render failed after clear");
      }
    };
    const candidate = new FakeSession({
      description: {
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 16, height: 3 },
            stroke: "light",
            text: "Login",
          },
        ],
      },
      owners: ownersWith([[0, 0, 1]]),
      renderText,
      onRender,
      onPerform,
      canUndo: true,
    });
    const initial = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText,
      onRender,
      onPerform,
      canUndo: true,
    });
    const queue: FakeSession[] = [initial, candidate];
    render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    failClear = true;
    fireEvent.click(screen.getByRole("button", { name: "New" }));

    expect(screen.getByRole("alert").textContent).toContain("render failed after clear");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });

  it("0012-A5: a throwing clear shows an alert and leaves picture, selection and availability unchanged", () => {
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) =>
        `${window.width > 0 ? "still here" : ""}`.padEnd(window.width, " ") + "\n",
      canUndo: true,
      canRedo: false,
      onPerform: (command) => {
        if (command.kind === "clear") {
          throw new Error("clear refused for test");
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    const before = pictureText();
    fireEvent.click(screen.getByRole("button", { name: "New" }));

    expect(screen.getByRole("alert").textContent).toContain("clear refused for test");
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0012-A6: a null clear answer changes nothing", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidate: JSON.stringify({
            next_id: 2,
            shapes: [
              {
                kind: "box",
                id: 1,
                at: { x: 0, y: 0 },
                size: { width: 16, height: 3 },
                stroke: "light",
                text: "Login",
              },
            ],
          }),
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchFn);
    const active = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${window.width > 0 ? "Login" : ""}`.padEnd(window.width, " ") + "\n",
      canUndo: true,
      canRedo: false,
      onPerform: (command) =>
        command.kind === "import" || command.kind === "batch"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({
      description: {
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 16, height: 3 },
            stroke: "light",
            text: "Login",
          },
        ],
      },
    });
    const queue: FakeSession[] = [active, candidate];
    render(<App openSession={() => queue.shift() ?? new FakeSession()} />);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(candidate.freeCount).toBe(1);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    const before = pictureText();
    const rendersBefore = active.renderCalls.length;
    const commandsBefore = active.commands.length;

    fireEvent.click(screen.getByRole("button", { name: "New" }));

    expect(active.commands.slice(commandsBefore)).toEqual([{ kind: "clear" }]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toBe(before);
    expect(active.renderCalls).toHaveLength(rendersBefore);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0012-A7: undo answering whole clears the selection and re-renders the picture", () => {
    let label = "before undo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canUndo: true,
      onUndo: () => {
        label = "after undo";
        return "whole";
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toContain("before undo");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(fake.undoCalls).toBe(1);
    expect(pictureText()).toContain("after undo");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0012-A7: redo answering whole clears the selection and re-renders the picture", () => {
    let label = "before redo";
    const fake = new FakeSession({
      description: TWO_BOXES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      canRedo: true,
      onRedo: () => {
        label = "after redo";
        return "whole";
      },
    });
    const openSession: OpenSession = () => fake;
    render(<App openSession={openSession} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(pictureText()).toContain("before redo");

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));

    expect(fake.redoCalls).toBe(1);
    expect(pictureText()).toContain("after redo");
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
