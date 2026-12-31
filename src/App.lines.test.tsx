import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import {
  clickDiagramCell,
  panViewportByWheel,
  readRenderedOffsetPx,
  readRenderedOrigin,
} from "./test/support/stage-hit-test.ts";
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
  clickDiagramCell(row, column);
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

describe("App line tool and rotation (spec 0045)", () => {
  it("0045-A1 0045-A9: Line, Box, and Connector creation tools are disabled when no session is open", () => {
    render(
      <App
        openSession={() => {
          throw new Error("failed to open");
        }}
      />,
    );
    expect(namedButton("Box").disabled).toBe(true);
    expect(namedButton("Line").disabled).toBe(true);
    expect(namedButton("Connector").disabled).toBe(true);
    expect(namedButton("Select").disabled).toBe(false);
  });

  it("0045-A8: Enter with the Line tool cancels the previous tool, adds a centered vertical line, returns to Select, selects it, preserves scroll, clears badge and hash, persists draft, and supports Undo/Redo", async () => {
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
    act(() => {
      panViewportByWheel(viewport, 40, 44);
    });
    const renderedWindow = renderSpy.mock.calls.at(-1)?.[0];
    if (renderedWindow === undefined) {
      throw new Error("expected rendered window");
    }
    expect(renderedWindow.x).toBeGreaterThan(0);
    expect(renderedWindow.y).toBeGreaterThan(0);

    expect(namedButton("Connector").disabled).toBe(false);
    fireEvent.click(namedButton("Connector"));
    expect(namedButton("Connector").getAttribute("aria-pressed")).toBe("true");

    performSpy.mockClear();
    const before = pictureText();
    const originBefore = readRenderedOrigin();
    const offsetBefore = readRenderedOffsetPx();

    expect(namedButton("Line").disabled).toBe(false);
    fireEvent.click(namedButton("Line"));
    expect(namedButton("Line").getAttribute("aria-pressed")).toBe("true");
    expect(namedButton("Connector").getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(window, { key: "Enter" });

    expect(namedButton("Select").getAttribute("aria-pressed")).toBe("true");
    expect(namedButton("Line").getAttribute("aria-pressed")).toBe("false");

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
    expect(readRenderedOrigin()).toEqual(originBefore);
    expect(readRenderedOffsetPx()).toEqual(offsetBefore);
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

  it("0045-A8 0045-A9: the Line tool obeys the generation mutation lock, treats null as silent no-op, and alerts on throw", async () => {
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
      expect(namedButton("Box").disabled).toBe(true);
      expect(namedButton("Line").disabled).toBe(true);
      expect(namedButton("Connector").disabled).toBe(true);
    });
    expect(lockFake.commands).toEqual([]);

    deferred.resolve?.(new Response("error", { status: 500 }));
    await waitFor(() => {
      expect(namedButton("Box").disabled).toBe(false);
      expect(namedButton("Line").disabled).toBe(false);
      expect(namedButton("Connector").disabled).toBe(false);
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

      fireEvent.click(namedButton("Line"));
      fireEvent.keyDown(window, { key: "Enter" });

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

  it("0045-A11: Rotate line is enabled only for lines, displays R shortcut hint, toggles vertical/horizontal keeping selection, and supports Undo/Redo", () => {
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
    if (!(viewport instanceof HTMLElement)) {
      throw new Error("canvas viewport not found");
    }
    act(() => {
      panViewportByWheel(viewport, 20, 10);
    });
    const originBefore = readRenderedOrigin();
    const offsetBefore = readRenderedOffsetPx();

    const beforeVertical = pictureText();
    expect(beforeVertical).toContain("│");

    fireEvent.click(namedButton("Rotate line"));
    expect(selectedText()).toBe("Selected shape: 2");
    const afterHorizontal = pictureText();
    expect(afterHorizontal).not.toBe(beforeVertical);
    expect(afterHorizontal).toContain("─");
    expect(readRenderedOrigin()).toEqual(originBefore);
    expect(readRenderedOffsetPx()).toEqual(offsetBefore);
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

  it("0045-A11: plain R rotates the selected line under spec 0021 guards and ignores modifiers and non-line selections", () => {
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
    fireEvent.click(screen.getByRole("button", { name: /Hide/ }));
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

    // Creation tool guard: while a creation tool is active, R does not rotate the line
    const creationToolFake = new FakeSession({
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
      renderText: (window) => `${"tool".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "rotateLine"
          ? { kind: "applied", affected: command.id }
          : { kind: "noop" },
    });
    render(<App openSession={() => creationToolFake} />);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 3");
    fireEvent.click(namedButton("Box"));
    expect(fireEvent.keyDown(window, { key: "r" })).toBe(true);
    expect(creationToolFake.commands).toEqual([]);
  });

  it("0045-A11: Rotate line button and R obey the generation mutation lock, treat null as silent no-op, and alert on throw", async () => {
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
