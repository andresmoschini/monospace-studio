import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { DIAGRAM_STORAGE_KEY } from "./test/support/storage-isolation.ts";
import { COMING_NEXT_TOOLS } from "./workspace/tools.ts";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

function strokeSelect(): HTMLSelectElement {
  return screen.getByLabelText("Stroke") as unknown as HTMLSelectElement;
}

function optionSummary(
  select: HTMLSelectElement,
): { value: string; label: string; disabled: boolean }[] {
  return Array.from(select.options).map((option) => ({
    value: option.value,
    label: option.textContent ?? "",
    disabled: option.disabled,
  }));
}

function ownersAtOrigin(): (window: WindowRect) => (number | null)[][] {
  return (window) =>
    Array.from({ length: window.height }, (_, row) =>
      Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 1 : null)),
    );
}

describe("App stroke select (spec 0028)", () => {
  it("0028-A1: shows a labelled Stroke select with exactly the five standalone options", () => {
    render(<App openSession={openSampleSession} />);
    const select = strokeSelect();
    expect(select.disabled).toBe(true);

    clickCell(0, 0);
    expect(select.disabled).toBe(false);
    expect(select.value).toBe("light");
    expect(optionSummary(select)).toEqual([
      { value: "light", label: "Light", disabled: false },
      { value: "light-round", label: "Light round", disabled: false },
      { value: "heavy", label: "Heavy", disabled: false },
      { value: "double", label: "Double", disabled: false },
      { value: "ascii", label: "ASCII", disabled: false },
    ]);
  });

  it("0028-A1: is disabled with no session and shows an unknown current stroke as a selected disabled fallback", () => {
    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    const first = render(<App openSession={failingOpen} />);
    expect(strokeSelect().disabled).toBe(true);
    first.unmount();

    const description: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "thick" },
      ],
    };
    const fake = new FakeSession({ description, owners: ownersAtOrigin() });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);

    const select = strokeSelect();
    expect(select.disabled).toBe(false);
    expect(select.value).toBe("thick");
    expect(select.options[0]?.value).toBe("thick");
    expect(select.options[0]?.disabled).toBe(true);
    expect(select.options[0]?.selected).toBe(true);
    expect(select.options[1]?.value).toBe("light");
    expect(select.options[1]?.disabled).toBe(false);
  });

  it("0028-A1 0028-A2: line and connector shapes are eligible for stroke changes", () => {
    const cases: { description: Description; stroke: string }[] = [
      {
        description: {
          next_id: 2,
          shapes: [
            {
              kind: "line",
              id: 1,
              at: { x: 0, y: 0 },
              len: 6,
              orientation: "horizontal",
              stroke: "light",
            },
          ],
        },
        stroke: "double",
      },
      {
        description: {
          next_id: 2,
          shapes: [
            {
              kind: "connector",
              id: 1,
              from: {
                at: { kind: "point", x: 0, y: 0 },
                leaving: "right",
                terminal: { kind: "arm" },
              },
              to: {
                at: { kind: "point", x: 6, y: 0 },
                leaving: "left",
                terminal: { kind: "arm" },
              },
              stroke: "light",
            },
          ],
        },
        stroke: "ascii",
      },
    ];
    for (const testCase of cases) {
      const fake = new FakeSession({
        description: testCase.description,
        owners: ownersAtOrigin(),
        onPerform: (command) =>
          command.kind === "setStroke"
            ? { kind: "applied", affected: command.id }
            : { kind: "noop" },
      });
      const rendered = render(<App openSession={() => fake} />);
      clickCell(0, 0);
      const select = strokeSelect();
      expect(select.disabled).toBe(false);
      expect(select.value).toBe("light");

      fireEvent.change(select, { target: { value: testCase.stroke } });

      expect(fake.commands).toEqual([{ kind: "setStroke", id: 1, stroke: testCase.stroke }]);
      rendered.unmount();
    }
  });

  it("0028-A1: Stroke is disabled and ignores changes while a generation is in flight", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>(() => {
            // Never resolves: keep the generation request in flight for this assertion.
          }),
      ),
    );
    const description: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    const fake = new FakeSession({
      description,
      owners: ownersAtOrigin(),
      onPerform: (command) =>
        command.kind === "setStroke" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(strokeSelect().disabled).toBe(false);
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    await waitFor(() => {
      expect(strokeSelect().disabled).toBe(true);
    });

    fireEvent.change(strokeSelect(), { target: { value: "heavy" } });

    expect(fake.commands).toEqual([]);
    expect(strokeSelect().value).toBe("light");
  });

  it("0028-A2: choosing a stroke dispatches setStroke, preserves origin and selection, and round-trips Undo/Redo", () => {
    render(<App openSession={openSampleSession} />);
    clickCell(0, 0);
    const select = strokeSelect();
    const summaryBefore = screen.getByTestId("owners-summary").textContent;
    const textBefore = screen.getByTestId("diagram-output").textContent;
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.change(select, { target: { value: "heavy" } });

    expect(select.value).toBe("heavy");
    expect(screen.getByTestId("owners-summary").textContent).toBe(summaryBefore);
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
    expect(screen.getByTestId("diagram-output").textContent).not.toBe(textBefore);
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
    const storedAfter = JSON.parse(window.localStorage.getItem(DIAGRAM_STORAGE_KEY) ?? "{}") as {
      shapes: { id: number; stroke: string }[];
    };
    expect(storedAfter.shapes.find((shape) => shape.id === 1)?.stroke).toBe("heavy");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(select.value).toBe("light");
    expect(screen.getByTestId("diagram-output").textContent).toBe(textBefore);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(select.value).toBe("heavy");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0028-A3: a null setStroke is a silent no-op and snaps the select back", () => {
    const description: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    const fake = new FakeSession({
      description,
      owners: ownersAtOrigin(),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      onPerform: () => ({ kind: "noop" }),
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const select = strokeSelect();
    const rendersBefore = fake.renderCalls.length;

    fireEvent.change(select, { target: { value: "heavy" } });

    expect(fake.commands).toEqual([{ kind: "setStroke", id: 1, stroke: "heavy" }]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(select.value).toBe("light");
    expect(screen.getByTestId("diagram-output").textContent).toContain("still here");
    expect(fake.renderCalls.length).toBe(rendersBefore);
    expect(fake.undoCalls).toBe(0);
    expect(fake.redoCalls).toBe(0);
  });

  it("0028-A3: a throwing setStroke alerts and leaves picture, selection and history availability unchanged", () => {
    const description: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    const fake = new FakeSession({
      description,
      owners: ownersAtOrigin(),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      canUndo: false,
      canRedo: true,
      onPerform: () => {
        throw new Error("setStroke failed for test");
      },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const select = strokeSelect();
    const undoBefore = screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled");
    const redoBefore = screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled");

    fireEvent.change(select, { target: { value: "heavy" } });

    expect(screen.getByRole("alert").textContent).toContain("setStroke failed for test");
    expect(select.value).toBe("light");
    expect(screen.getByTestId("diagram-output").textContent).toContain("still here");
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(undoBefore);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(redoBefore);
  });

  it("0028-A4: a recorded stroke change clears the generation badge and the #d= hash", async () => {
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
                  size: { width: 10, height: 3 },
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
    render(<App openSession={openSampleSession} />);
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    window.history.replaceState(null, "", "#d=v1.fake");

    clickCell(0, 0);
    fireEvent.change(strokeSelect(), { target: { value: "heavy" } });

    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");
    window.history.replaceState(null, "", "/");
  });

  it("0028-A5: the change-stroke ghost tool and the Coming Next section are gone", () => {
    expect(COMING_NEXT_TOOLS.some((tool) => tool.id === "change-stroke")).toBe(false);
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByText("Coming Next")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change stroke/i })).toBeNull();
  });

  it("0041-A5: an invalid setStroke surfaces result.reason and snaps the controlled select back", () => {
    const description: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    const fake = new FakeSession({
      description,
      owners: ownersAtOrigin(),
      renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
      onPerform: () => ({ kind: "invalid", reason: "stroke not allowed on shape 1" }),
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const select = strokeSelect();
    const rendersBefore = fake.renderCalls.length;

    fireEvent.change(select, { target: { value: "heavy" } });

    expect(screen.getByRole("alert").textContent).toContain("stroke not allowed on shape 1");
    expect(select.value).toBe("light");
    expect(fake.renderCalls.length).toBe(rendersBefore);
  });
});
