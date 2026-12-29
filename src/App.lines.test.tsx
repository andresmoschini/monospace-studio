import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Description,
  DiagramSession,
  ShapeInput,
  WindowRect,
} from "./session/diagram-session.ts";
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
  fireEvent.click(pre, {
    clientX: 100 + (column + 0.5) * (16 * 0.6),
    clientY: 100 + (row + 0.5) * (16 * 1.15),
  });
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

const MIXED_SHAPES_DESCRIPTION: Description = {
  next_id: 5,
  shapes: [
    { kind: "box", id: 1, at: { x: 2, y: 2 }, size: { width: 8, height: 3 }, stroke: "light" },
    {
      kind: "line",
      id: 2,
      at: { x: 14, y: 2 },
      len: 4,
      orientation: "vertical",
      stroke: "light",
    },
    {
      kind: "connector",
      id: 3,
      from: { at: { kind: "point", x: 20, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 26, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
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
    const renderSpy = vi.spyOn(MonospaceSession.prototype, "render");
    const { container } = render(<App openSession={openWasmSession} />);

    const scrollableTwoBoxes: Description = {
      next_id: 3,
      shapes: [
        { kind: "box", id: 1, at: { x: 2, y: 2 }, size: { width: 8, height: 3 }, stroke: "light" },
        {
          kind: "box",
          id: 2,
          at: { x: 180, y: 60 },
          size: { width: 8, height: 3 },
          stroke: "light",
        },
      ],
    };
    await generateDiagram(container, JSON.stringify(scrollableTwoBoxes));
    window.history.replaceState(null, "", `/${sharedHash}`);
    expect(window.location.hash.startsWith("#d=")).toBe(true);

    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    viewport.scrollLeft = 40;
    viewport.scrollTop = 44;
    fireEvent.scroll(viewport);
    await waitFor(
      () => {
        const latest = renderSpy.mock.calls.at(-1)?.[0];
        expect(latest).toBeDefined();
        expect(latest?.x).toBeGreaterThan(0);
        expect(latest?.y).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );
    const renderedWindow = renderSpy.mock.calls.at(-1)?.[0];
    if (renderedWindow === undefined) {
      throw new Error("expected rendered window");
    }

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
    expect(addedShape).toEqual({
      kind: "line",
      at: {
        x: renderedWindow.x + Math.floor((renderedWindow.width - 1) / 2),
        y: renderedWindow.y + Math.floor((renderedWindow.height - 5) / 2),
      },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    });

    const addIndex = performSpy.mock.calls.indexOf(addCall!);
    const addResult = performSpy.mock.results[addIndex]?.value as {
      kind: string;
      affected?: number;
    };
    expect(addResult.kind).toBe("applied");
    const addedId = addResult.affected as number;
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
      onPerform: (command) =>
        command.kind === "add" ? { kind: "applied", affected: 3 } : { kind: "noop" },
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
          return { kind: "noop" };
        },
      });
      const rendered = render(<App openSession={() => fake} />);
      clickCell(0, 0);
      expect(selectedText()).toBe("Selected shape: 1");
      const before = pictureText();
      const renderCallsBefore = fake.renderCalls.length;
      const undoDisabledBefore = namedButton("Undo").disabled;
      const redoDisabledBefore = namedButton("Redo").disabled;

      fireEvent.click(namedButton("Add line"));

      if (outcome === "null") {
        expect(screen.queryByRole("alert")).toBeNull();
      } else {
        expect(screen.getByRole("alert").textContent).toContain("add line refused");
      }
      expect(fake.renderCalls).toHaveLength(renderCallsBefore);
      expect(pictureText()).toBe(before);
      expect(selectedText()).toBe("Selected shape: 1");
      expect(namedButton("Undo").disabled).toBe(undoDisabledBefore);
      expect(namedButton("Redo").disabled).toBe(redoDisabledBefore);
      rendered.unmount();
    }
  });

  it("0037-A3: Rotate line is enabled only for lines, displays R shortcut hint, toggles vertical/horizontal keeping selection, and supports Undo/Redo", () => {
    const fake = new FakeSession({
      description: MIXED_SHAPES_DESCRIPTION,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 2],
        [0, 2, 3],
      ]),
      renderText: (window) => `${"rotate".padEnd(window.width, " ")}\n`,
    });
    render(<App openSession={() => fake} />);

    const rotateBtn = namedButton("Rotate line");
    expect(rotateBtn.getAttribute("aria-keyshortcuts")).toBe("r");
    const kbd = rotateBtn.querySelector("kbd.tool-shortcut");
    expect(kbd?.getAttribute("aria-hidden")).toBe("true");
    expect(kbd?.textContent).toBe("R");

    // Disabled for empty selection, box, and connector
    expect(rotateBtn.disabled).toBe(true);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(rotateBtn.disabled).toBe(true);
    clickCell(0, 2);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(rotateBtn.disabled).toBe(true);
    clickCell(0, 1);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(rotateBtn.disabled).toBe(false);
    cleanup();

    const liveSession: { current: DiagramSession | null } = { current: null };
    const { container } = render(
      <App
        openSession={() => {
          liveSession.current = openWasmSession(MIXED_SHAPES_DESCRIPTION);
          return liveSession.current;
        }}
      />,
    );

    // Select vertical line at (14, 2)
    clickCell(2, 14);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(namedButton("Rotate line").disabled).toBe(false);

    const viewport = container.querySelector(".canvas-viewport");
    expect(viewport).not.toBeNull();
    if (viewport !== null) {
      viewport.scrollLeft = 20;
      viewport.scrollTop = 10;
    }

    const beforeVertical = pictureText();
    expect(beforeVertical).toContain("│");

    fireEvent.click(namedButton("Rotate line"));
    expect(selectedText()).toBe("Selected shape: 2");
    const afterHorizontal = pictureText();
    expect(afterHorizontal).not.toBe(beforeVertical);
    expect(afterHorizontal).toContain("─");
    expect(viewport?.scrollLeft).toBe(20);
    expect(viewport?.scrollTop).toBe(10);
    expect(liveSession.current?.describe().shapes.find((shape) => shape.id === 2)).toMatchObject({
      orientation: "horizontal",
    });

    fireEvent.click(namedButton("Rotate line"));
    expect(selectedText()).toBe("Selected shape: 2");
    expect(pictureText()).toBe(beforeVertical);
    expect(liveSession.current?.describe().shapes.find((shape) => shape.id === 2)).toMatchObject({
      orientation: "vertical",
    });

    fireEvent.click(namedButton("Undo"));
    expect(selectedText()).toBe("Selected shape: 2");
    expect(pictureText()).toBe(afterHorizontal);

    fireEvent.click(namedButton("Redo"));
    expect(selectedText()).toBe("Selected shape: 2");
    expect(pictureText()).toBe(beforeVertical);
  });

  it("0037-A4: plain R rotates the selected line under spec 0021 guards and ignores modifiers and non-line selections", () => {
    const fake = new FakeSession({
      description: MIXED_SHAPES_DESCRIPTION,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 2],
        [0, 2, 3],
      ]),
      renderText: (window) => `${"keys".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "rotateLine"
          ? { kind: "applied", affected: command.id }
          : { kind: "noop" },
    });
    const { container } = render(<App openSession={() => fake} />);

    // Empty selection -> no-op, not defaultPrevented
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);

    // Box selection -> no-op
    clickCell(0, 0);
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);

    // Connector selection -> no-op
    clickCell(0, 2);
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);

    // Line selection -> modified R keys are ignored
    clickCell(0, 1);
    expect(fireEvent.keyDown(window, { key: "r", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "r", metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "r", altKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "R", shiftKey: true })).toBe(true);

    // Editable target guard (#diagram-prompt)
    const promptInput = screen.getByPlaceholderText(
      "A login box with a field above a button, both inside a frame",
    );
    expect(fireEvent.keyDown(promptInput, { key: "r" })).toBe(true);

    // IME composition guard
    expect(fireEvent.keyDown(window, { key: "r", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "r", keyCode: 229 })).toBe(true);

    // RoadmapDrawer target guard (desktop docked drawer stays open, target inside drawer blocks)
    const roadmapDrawer = container.querySelector("#roadmap-drawer");
    expect(roadmapDrawer).not.toBeNull();
    if (roadmapDrawer !== null) {
      expect(fireEvent.keyDown(roadmapDrawer, { key: "r" })).toBe(true);
    }

    // Desktop docked RoadmapDrawer open does NOT block R when target is outside #roadmap-drawer
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(false);
    // Uppercase R without Shift (e.g. CapsLock) also works and prevents default
    expect(fireEvent.keyDown(window, { key: "R" })).toBe(false);
    // Holding R emits repeat keydown events; repeats are ignored so orientation does not flip again
    expect(fireEvent.keyDown(window, { key: "r", repeat: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "R", repeat: true })).toBe(true);

    // Mobile RoadmapDrawer overlay guard
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("max-width"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);
    fireEvent.click(namedButton("Close roadmap"));
    vi.unstubAllGlobals();

    // Non-line no-op while the text editor modal is open (text editing only opens for boxes)
    clickCell(0, 0);
    fireEvent.click(namedButton("Edit text"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);
    fireEvent.click(namedButton("Cancel"));

    // New diagram modal guard (fake has shapes so New diagram opens modal)
    clickCell(0, 1);
    fireEvent.click(namedButton("New diagram"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);
    fireEvent.click(namedButton("Cancel"));

    expect(fake.commands).toEqual([
      { kind: "rotateLine", id: 2 },
      { kind: "rotateLine", id: 2 },
    ]);
    cleanup();

    // Add connector pick mode guard (requires >= 2 boxes plus 1 line)
    const pickModeFake = new FakeSession({
      description: {
        next_id: 4,
        shapes: [
          ...TWO_BOXES_DESCRIPTION.shapes,
          {
            kind: "line",
            id: 3,
            at: { x: 10, y: 0 },
            len: 4,
            orientation: "vertical",
            stroke: "light",
          },
        ],
      },
      owners: ownersWith([[0, 0, 3]]),
      renderText: (window) => `${"pick".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "rotateLine"
          ? { kind: "applied", affected: command.id }
          : { kind: "noop" },
    });
    render(<App openSession={() => pickModeFake} />);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 3");
    fireEvent.click(namedButton("Add connector"));
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);
    expect(pickModeFake.commands).toEqual([]);
  });

  it("0037-A5: Rotate line button and R obey the generation mutation lock, treat null as silent no-op, and alert on throw", async () => {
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
      description: MIXED_SHAPES_DESCRIPTION,
      owners: ownersWith([[0, 0, 2]]),
      renderText: (window) => `${"lock".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "rotateLine"
          ? { kind: "applied", affected: command.id }
          : { kind: "noop" },
    });
    const { container } = render(<App openSession={() => lockFake} />);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(namedButton("Rotate line").disabled).toBe(false);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "add a box" } },
    );
    const form = container.querySelector("form.prompt-bar");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);

    await waitFor(() => {
      expect(namedButton("Rotate line").disabled).toBe(true);
    });
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);
    expect(lockFake.commands).toEqual([]);

    deferred.resolve?.(new Response("error", { status: 500 }));
    await waitFor(() => {
      expect(namedButton("Rotate line").disabled).toBe(false);
    });
    cleanup();

    for (const outcome of ["null", "throw"] as const) {
      const fake = new FakeSession({
        description: MIXED_SHAPES_DESCRIPTION,
        owners: ownersWith([[0, 0, 2]]),
        renderText: (window) => `${"unchanged".padEnd(window.width, " ")}\n`,
        canUndo: outcome === "throw",
        canRedo: false,
        onPerform: () => {
          if (outcome === "throw") {
            throw new Error("rotate line refused");
          }
          return { kind: "noop" };
        },
      });
      const rendered = render(<App openSession={() => fake} />);
      clickCell(0, 0);
      expect(selectedText()).toBe("Selected shape: 2");
      const before = pictureText();
      const renderCallsBefore = fake.renderCalls.length;
      const undoDisabledBefore = namedButton("Undo").disabled;
      const redoDisabledBefore = namedButton("Redo").disabled;

      fireEvent.click(namedButton("Rotate line"));

      if (outcome === "null") {
        expect(screen.queryByRole("alert")).toBeNull();
      } else {
        expect(screen.getByRole("alert").textContent).toContain("rotate line refused");
      }
      expect(fake.renderCalls).toHaveLength(renderCallsBefore);
      expect(pictureText()).toBe(before);
      expect(selectedText()).toBe("Selected shape: 2");
      expect(namedButton("Undo").disabled).toBe(undoDisabledBefore);
      expect(namedButton("Redo").disabled).toBe(redoDisabledBefore);
      rendered.unmount();
    }
  });
});
