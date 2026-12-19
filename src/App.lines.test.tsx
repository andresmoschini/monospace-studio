import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, ShapeInput, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { encodeDiagramHash } from "./share/url-codec.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { DIAGRAM_STORAGE_KEY, isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import App from "./App.tsx";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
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

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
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

function validBoxCandidate(): string {
  return JSON.stringify({
    next_id: 2,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 0, y: 0 },
        size: { width: 12, height: 3 },
        stroke: "light",
        text: "API",
      },
    ],
  });
}

async function generateDiagram(container: HTMLElement, candidate: string): Promise<void> {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidate,
          telemetry: {
            model: "test-model",
            latencyMs: 50,
            tokensPerSec: 40,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ),
  );
  fireEvent.change(
    screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
    { target: { value: "a box" } },
  );
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
  expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
}

const TWO_BOXES_DESCRIPTION: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 2, y: 2 }, size: { width: 8, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 16, y: 2 }, size: { width: 8, height: 3 }, stroke: "light" },
  ],
};

describe("App line creation and rotation (spec 0037)", () => {
  it("0037-A2: Add line is disabled when no session is open", () => {
    render(
      <App
        openSession={() => {
          throw new Error("failed to open");
        }}
      />,
    );
    expect(namedButton("Add line").disabled).toBe(true);
  });

  it("0037-A2: Add line cancels pick mode, adds a centered vertical line, selects it, preserves scroll, clears badge and hash, persists draft, and supports Undo/Redo", async () => {
    const sharedHash = await encodeDiagramHash(validBoxCandidate());
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const { container } = render(
      <App openSession={() => openWasmSession(TWO_BOXES_DESCRIPTION)} />,
    );

    await generateDiagram(
      container,
      JSON.stringify({
        ...TWO_BOXES_DESCRIPTION,
      }),
    );
    window.history.replaceState(null, "", `/${sharedHash}`);
    expect(window.location.hash.startsWith("#d=")).toBe(true);

    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    viewport.scrollLeft = 40;
    viewport.scrollTop = 44;
    fireEvent.scroll(viewport);

    expect(namedButton("Add connector").disabled).toBe(false);
    fireEvent.click(namedButton("Add connector"));
    expect(screen.getByText(/Click source box/i)).toBeTruthy();

    performSpy.mockClear();
    const before = pictureText();
    const scrollLeftBefore = viewport.scrollLeft;
    const scrollTopBefore = viewport.scrollTop;

    expect(namedButton("Add line").disabled).toBe(false);
    fireEvent.click(namedButton("Add line"));

    expect(screen.queryByText(/Click source box/i)).toBeNull();
    expect(namedButton("Add connector").getAttribute("aria-pressed")).toBe("false");

    const addCall = performSpy.mock.calls.find(
      ([command]) => (command as { kind: string }).kind === "add",
    );
    expect(addCall).toBeDefined();
    const addedShape = (addCall?.[0] as { kind: "add"; shape: ShapeInput }).shape;
    expect(addedShape).toMatchObject({
      kind: "line",
      len: 5,
      orientation: "vertical",
      stroke: "light",
    });

    const addIndex = performSpy.mock.calls.indexOf(addCall!);
    const addedId = performSpy.mock.results[addIndex]?.value as number;
    expect(typeof addedId).toBe("number");
    expect(selectedText()).toBe(`Selected shape: ${String(addedId)}`);
    expect(pictureText()).not.toBe(before);
    expect(pictureText()).toContain("│");
    expect(viewport.scrollLeft).toBe(scrollLeftBefore);
    expect(viewport.scrollTop).toBe(scrollTopBefore);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");

    const saved = window.localStorage.getItem(DIAGRAM_STORAGE_KEY);
    expect(saved).not.toBeNull();
    const parsed = JSON.parse(saved!) as Description;
    expect(parsed.shapes.some((shape) => shape.id === addedId && shape.kind === "line")).toBe(true);

    expect(namedButton("Undo").disabled).toBe(false);
    fireEvent.click(namedButton("Undo"));
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("No shape selected");

    expect(namedButton("Redo").disabled).toBe(false);
    fireEvent.click(namedButton("Redo"));
    expect(pictureText()).toContain("│");
    expect(selectedText()).toBe(`Selected shape: ${String(addedId)}`);
  });

  it("0037-A5: Add line obeys the generation mutation lock, treats null as silent no-op, and alerts on throw", async () => {
    const deferred: { resolve: ((response: Response) => void) | null } = { resolve: null };
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            deferred.resolve = resolve;
          }),
      ),
    );
    const lockFake = new FakeSession({
      description: TWO_BOXES_DESCRIPTION,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"lock".padEnd(window.width, " ")}\n`,
      onPerform: (command) => (command.kind === "add" ? 3 : null),
    });
    const { container } = render(<App openSession={() => lockFake} />);
    clickCell(0, 0);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "add another box" } },
    );
    const form = container.querySelector("form.prompt-bar");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);

    await waitFor(() => {
      expect(namedButton("Add line").disabled).toBe(true);
    });
    expect(lockFake.commands).toEqual([]);

    deferred.resolve?.(new Response("error", { status: 500 }));
    await waitFor(() => {
      expect(namedButton("Add line").disabled).toBe(false);
    });
    cleanup();

    for (const outcome of ["null", "throw"] as const) {
      const fake = new FakeSession({
        description: TWO_BOXES_DESCRIPTION,
        owners: ownersWith([[0, 0, 1]]),
        renderText: (window) => `${"unchanged".padEnd(window.width, " ")}\n`,
        canUndo: outcome === "throw",
        canRedo: false,
        onPerform: () => {
          if (outcome === "throw") {
            throw new Error("add line refused");
          }
          return null;
        },
      });
      const rendered = render(<App openSession={() => fake} />);
      clickCell(0, 0);
      expect(selectedText()).toBe("Selected shape: 1");
      const before = pictureText();
      const undoDisabledBefore = namedButton("Undo").disabled;
      const redoDisabledBefore = namedButton("Redo").disabled;

      fireEvent.click(namedButton("Add line"));

      if (outcome === "null") {
        expect(screen.queryByRole("alert")).toBeNull();
      } else {
        expect(screen.getByRole("alert").textContent).toContain("add line refused");
      }
      expect(pictureText()).toBe(before);
      expect(selectedText()).toBe("Selected shape: 1");
      expect(namedButton("Undo").disabled).toBe(undoDisabledBefore);
      expect(namedButton("Redo").disabled).toBe(redoDisabledBefore);
      rendered.unmount();
    }
  });
});
