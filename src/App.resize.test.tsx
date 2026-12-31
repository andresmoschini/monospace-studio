import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, DiagramSession, WindowRect } from "./session/diagram-session.ts";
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

const BOX_AND_LINES: Description = {
  next_id: 5,
  shapes: [
    { kind: "box", id: 1, at: { x: 2, y: 2 }, size: { width: 6, height: 4 }, stroke: "light" },
    {
      kind: "line",
      id: 2,
      at: { x: 12, y: 2 },
      len: 4,
      orientation: "horizontal",
      stroke: "light",
    },
    {
      kind: "line",
      id: 3,
      at: { x: 20, y: 2 },
      len: 4,
      orientation: "vertical",
      stroke: "light",
    },
    {
      kind: "connector",
      id: 4,
      from: { at: { kind: "point", x: 26, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 32, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const MIN_SHAPES: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 2, height: 2 }, stroke: "light" },
    {
      kind: "line",
      id: 2,
      at: { x: 6, y: 0 },
      len: 1,
      orientation: "horizontal",
      stroke: "light",
    },
    {
      kind: "line",
      id: 3,
      at: { x: 10, y: 0 },
      len: 1,
      orientation: "vertical",
      stroke: "light",
    },
  ],
};

function validMinCandidate(): string {
  return JSON.stringify(MIN_SHAPES);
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
  fireEvent.change(
    screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
    { target: { value: "draw a box" } },
  );
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
  expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
}

describe("App resize controls (spec 0036)", () => {
  it("0036-A1: box selection reveals W-/W+/H-/H+ (hidden otherwise), resizes anchored at top-left, preserves selection and scroll, and supports undo/redo", () => {
    const fake = new FakeSession({
      description: BOX_AND_LINES,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 4],
      ]),
      renderText: (window) => `${"canvas".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "resize" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    const { container } = render(<App openSession={() => fake} />);

    expect(screen.queryByRole("group", { name: "Resize shape" })).toBeNull();

    clickCell(0, 1);
    expect(selectedText()).toBe("Selected shape: 4");
    expect(screen.queryByRole("group", { name: "Resize shape" })).toBeNull();

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Decrease width (W−)").textContent).toBe("W−");
    expect(namedButton("Decrease width (W−)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowLeft",
    );
    expect(namedButton("Increase width (W+)").textContent).toBe("W+");
    expect(namedButton("Increase width (W+)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowRight",
    );
    expect(namedButton("Decrease height (H−)").textContent).toBe("H−");
    expect(namedButton("Decrease height (H−)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowUp",
    );
    expect(namedButton("Increase height (H+)").textContent).toBe("H+");
    expect(namedButton("Increase height (H+)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowDown",
    );
    expect(screen.queryByRole("button", { name: "Decrease length (Len−)" })).toBeNull();

    const viewport = container.querySelector(".canvas-viewport");
    if (!(viewport instanceof HTMLElement)) {
      throw new Error("canvas viewport not found");
    }
    act(() => {
      panViewportByWheel(viewport, 40, 20);
    });
    const originBefore = readRenderedOrigin();
    const offsetBefore = readRenderedOffsetPx();

    fireEvent.click(namedButton("Decrease width (W−)"));
    fireEvent.click(namedButton("Increase width (W+)"));
    fireEvent.click(namedButton("Decrease height (H−)"));
    fireEvent.click(namedButton("Increase height (H+)"));

    expect(fake.commands).toEqual([
      { kind: "resize", id: 1, by: { dx: -1, dy: 0 } },
      { kind: "resize", id: 1, by: { dx: 1, dy: 0 } },
      { kind: "resize", id: 1, by: { dx: 0, dy: -1 } },
      { kind: "resize", id: 1, by: { dx: 0, dy: 1 } },
    ]);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(readRenderedOrigin()).toEqual(originBefore);
    expect(readRenderedOffsetPx()).toEqual(offsetBefore);

    cleanup();

    const liveSession: { current: DiagramSession | null } = { current: null };
    render(
      <App
        openSession={() => {
          liveSession.current = openWasmSession(BOX_AND_LINES);
          return liveSession.current;
        }}
      />,
    );
    clickCell(2, 2);
    expect(selectedText()).toBe("Selected shape: 1");
    const initial = pictureText();

    fireEvent.click(namedButton("Increase width (W+)"));
    fireEvent.click(namedButton("Increase height (H+)"));
    const grown = pictureText();
    expect(grown).not.toBe(initial);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(liveSession.current?.describe().shapes[0]).toMatchObject({
      at: { x: 2, y: 2 },
      size: { width: 7, height: 5 },
    });

    fireEvent.click(namedButton("Undo"));
    expect(liveSession.current?.describe().shapes[0]).toMatchObject({
      at: { x: 2, y: 2 },
      size: { width: 7, height: 4 },
    });
    fireEvent.click(namedButton("Redo"));
    expect(pictureText()).toBe(grown);
    expect(liveSession.current?.describe().shapes[0]).toMatchObject({
      at: { x: 2, y: 2 },
      size: { width: 7, height: 5 },
    });
  });

  it("0036-A2: line selection reveals Len-/Len+ along active axis and shrinking at minimum size is a silent no-op", () => {
    const fake = new FakeSession({
      description: BOX_AND_LINES,
      owners: ownersWith([
        [0, 0, 2],
        [0, 1, 3],
      ]),
      renderText: (window) => `${"line".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "resize" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    render(<App openSession={() => fake} />);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(namedButton("Decrease length (Len−)").textContent).toBe("Len−");
    expect(namedButton("Decrease length (Len−)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowLeft",
    );
    expect(namedButton("Increase length (Len+)").textContent).toBe("Len+");
    expect(namedButton("Increase length (Len+)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowRight",
    );
    expect(screen.queryByRole("button", { name: "Decrease width (W−)" })).toBeNull();
    fireEvent.click(namedButton("Decrease length (Len−)"));
    fireEvent.click(namedButton("Increase length (Len+)"));

    clickCell(0, 1);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(namedButton("Decrease length (Len−)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowUp",
    );
    expect(namedButton("Increase length (Len+)").getAttribute("aria-keyshortcuts")).toBe(
      "Shift+ArrowDown",
    );
    fireEvent.click(namedButton("Decrease length (Len−)"));
    fireEvent.click(namedButton("Increase length (Len+)"));

    expect(fake.commands).toEqual([
      { kind: "resize", id: 2, by: { dx: -1, dy: 0 } },
      { kind: "resize", id: 2, by: { dx: 1, dy: 0 } },
      { kind: "resize", id: 3, by: { dx: 0, dy: -1 } },
      { kind: "resize", id: 3, by: { dx: 0, dy: 1 } },
    ]);

    cleanup();

    render(<App openSession={() => openWasmSession(MIN_SHAPES)} />);
    clickCell(0, 0);
    const boxBefore = pictureText();
    fireEvent.click(namedButton("Decrease width (W−)"));
    fireEvent.click(namedButton("Decrease height (H−)"));
    expect(pictureText()).toBe(boxBefore);
    expect(namedButton("Undo").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();

    clickCell(0, 6);
    expect(selectedText()).toBe("Selected shape: 2");
    const lineBefore = pictureText();
    fireEvent.click(namedButton("Decrease length (Len−)"));
    expect(pictureText()).toBe(lineBefore);
    expect(namedButton("Undo").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0036-A5: null resize keeps telemetry and undo empty; thrown error alerts without changing state; recorded resize clears badge and hash and persists draft", async () => {
    const { container: minContainer } = render(<App openSession={openWasmSession} />);
    await generateDiagram(minContainer, validMinCandidate());
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    const minPicture = pictureText();
    fireEvent.click(namedButton("Decrease width (W−)"));
    expect(screen.getByTestId("generation-telemetry")).toBeTruthy();
    expect(pictureText()).toBe(minPicture);
    // If the null resize had pushed an undo step, the first Undo would stay on MIN_SHAPES.
    fireEvent.click(namedButton("Undo"));
    expect(pictureText().trim()).toBe("");

    cleanup();

    const throwing = new FakeSession({
      description: BOX_AND_LINES,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"unchanged".padEnd(window.width, " ")}\n`,
      canUndo: true,
      canRedo: false,
      onPerform: () => {
        throw new Error("resize refused for test");
      },
    });
    render(<App openSession={() => throwing} />);
    clickCell(0, 0);
    const beforeThrow = pictureText();
    fireEvent.click(namedButton("Increase width (W+)"));
    expect(screen.getByRole("alert").textContent).toContain("resize refused for test");
    expect(pictureText()).toBe(beforeThrow);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(namedButton("Undo").disabled).toBe(false);
    expect(namedButton("Redo").disabled).toBe(true);

    cleanup();

    const sharedHash = await encodeDiagramHash(validBoxCandidate());
    const { container } = render(<App openSession={openWasmSession} />);
    await generateDiagram(container, validBoxCandidate());
    window.history.replaceState(null, "", `/${sharedHash}`);
    await waitFor(() => {
      expect(window.location.hash.startsWith("#d=")).toBe(true);
    });

    clickCell(0, 0);
    const beforeResize = pictureText();
    fireEvent.click(namedButton("Increase width (W+)"));
    expect(pictureText()).not.toBe(beforeResize);
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(window.location.hash).toBe("");
    const draft = window.localStorage.getItem(DIAGRAM_STORAGE_KEY);
    expect(draft).not.toBeNull();
    expect(JSON.parse(draft ?? "")).toMatchObject({
      shapes: [{ id: 1, size: { width: 13, height: 3 } }],
    });
  });

  it("0036-A3: Shift+Arrow resizes boxes and lines along active axis and respects all shortcut guards", () => {
    const fake = new FakeSession({
      description: BOX_AND_LINES,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 2],
        [0, 2, 3],
        [0, 3, 4],
      ]),
      renderText: (window) => `${"keys".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "resize" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    render(<App openSession={() => fake} />);

    // Empty selection
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);
    expect(fake.commands).toEqual([]);

    // Box: all 4 directions, ignoring Ctrl/Meta/Alt
    clickCell(0, 0);
    expect(fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowUp", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowDown", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true, ctrlKey: true })).toBe(
      true,
    );
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true, metaKey: true })).toBe(
      true,
    );
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true, altKey: true })).toBe(
      true,
    );

    // Horizontal line: horizontal only
    clickCell(0, 1);
    expect(fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowUp", shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowDown", shiftKey: true })).toBe(true);

    // Vertical line: vertical only
    clickCell(0, 2);
    expect(fireEvent.keyDown(window, { key: "ArrowUp", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowDown", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowLeft", shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);

    // Connector: ignored
    clickCell(0, 3);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowDown", shiftKey: true })).toBe(true);

    // Guards while a box is selected
    clickCell(0, 0);
    const prompt = screen.getByPlaceholderText(
      "A login box with a field above a button, both inside a frame",
    );
    expect(fireEvent.keyDown(prompt, { key: "ArrowRight", shiftKey: true })).toBe(true);

    // Text editor modal
    fireEvent.click(namedButton("Edit text"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);
    fireEvent.click(namedButton("Cancel"));

    // New diagram confirmation modal
    fireEvent.click(namedButton("New diagram"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);
    fireEvent.click(namedButton("Cancel"));

    // RoadmapDrawer target guard
    const roadmapDrawer = document.querySelector("#roadmap-drawer");
    expect(roadmapDrawer).not.toBeNull();
    if (roadmapDrawer === null) {
      throw new Error("#roadmap-drawer not found");
    }
    expect(fireEvent.keyDown(roadmapDrawer, { key: "ArrowRight", shiftKey: true })).toBe(true);

    // Mobile RoadmapDrawer overlay guard (roadmap starts open)
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("max-width"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    expect(screen.getByRole("button", { name: /Hide/ })).toBeTruthy();
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Hide/ }));
    vi.unstubAllGlobals();

    // Creation tool guard: while a creation tool is active, Shift+Arrow does not resize
    cleanup();
    const twoBoxesFake = new FakeSession({
      description: {
        next_id: 3,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 4, height: 3 },
            stroke: "light",
          },
          {
            kind: "box",
            id: 2,
            at: { x: 8, y: 0 },
            size: { width: 4, height: 3 },
            stroke: "light",
          },
        ],
      },
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"pick".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "resize" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    render(<App openSession={() => twoBoxesFake} />);
    clickCell(0, 0);
    fireEvent.click(namedButton("Box"));
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);
    expect(twoBoxesFake.commands).toEqual([]);

    expect(fake.commands).toEqual([
      { kind: "resize", id: 1, by: { dx: -1, dy: 0 } },
      { kind: "resize", id: 1, by: { dx: 1, dy: 0 } },
      { kind: "resize", id: 1, by: { dx: 0, dy: -1 } },
      { kind: "resize", id: 1, by: { dx: 0, dy: 1 } },
      { kind: "resize", id: 2, by: { dx: -1, dy: 0 } },
      { kind: "resize", id: 2, by: { dx: 1, dy: 0 } },
      { kind: "resize", id: 3, by: { dx: 0, dy: -1 } },
      { kind: "resize", id: 3, by: { dx: 0, dy: 1 } },
    ]);
  });

  it("0036-A4: resize buttons and Shift+Arrow obey the generation mutation lock", async () => {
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
    const fake = new FakeSession({
      description: BOX_AND_LINES,
      owners: ownersWith([
        [0, 0, 1],
        [0, 1, 2],
      ]),
      renderText: (window) => `${"lock".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "resize" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    });
    const { container } = render(<App openSession={() => fake} />);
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
      expect(namedButton("Decrease width (W−)").disabled).toBe(true);
    });
    expect(namedButton("Increase width (W+)").disabled).toBe(true);
    expect(namedButton("Decrease height (H−)").disabled).toBe(true);
    expect(namedButton("Increase height (H+)").disabled).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);

    clickCell(0, 1);
    expect(namedButton("Decrease length (Len−)").disabled).toBe(true);
    expect(namedButton("Increase length (Len+)").disabled).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true })).toBe(true);

    expect(fake.commands).toEqual([]);

    deferred.resolve?.(new Response("error", { status: 500 }));
    await waitFor(() => {
      expect(namedButton("Decrease length (Len−)").disabled).toBe(false);
    });
  });
});
