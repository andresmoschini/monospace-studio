import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Description,
  Footprint,
  OpenSession,
  PerformResult,
} from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";

interface ObserverHandle {
  trigger: () => void;
}

interface MockState {
  footprint: Footprint | null;
  records: FakeSession[];
  observers: ObserverHandle[];
  onPerform: ((command: { kind: string }) => PerformResult) | null;
  canUndo: boolean;
}

const mock = vi.hoisted(() => {
  const viewport = { width: 1000, height: 600 };
  const state: MockState = {
    footprint: null,
    records: [],
    observers: [],
    onPerform: null,
    canUndo: false,
  };
  return { state, viewport };
});

vi.mock("./canvas/measure.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas/measure.ts")>();
  return {
    ...actual,
    measureViewport: (input: { showGrid: boolean; zoomScale: number }) => ({
      viewportWidth: mock.viewport.width,
      viewportHeight: mock.viewport.height,
      charWidth: 10 * input.zoomScale,
      lineHeight: 20 * input.zoomScale,
      paddingX: 20,
      paddingY: 20,
      rulerHeight: input.showGrid ? 30 : 0,
      rootFontSize: 16,
    }),
  };
});

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

function textFor(rect: { x: number; y: number; width: number; height: number }): string {
  const rows: string[] = [];
  for (let row = 0; row < rect.height; row += 1) {
    const marker = row === 0 ? `@${rect.x},${rect.y} ${rect.width}x${rect.height}` : "";
    rows.push(marker.slice(0, rect.width).padEnd(rect.width, " "));
  }
  return `${rows.join("\n")}\n`;
}

function performHandler(command: { kind: string }): PerformResult {
  if (mock.state.onPerform !== null) {
    return mock.state.onPerform(command);
  }
  return command.kind === "clear" || command.kind === "import"
    ? { kind: "applied", affected: "whole" }
    : { kind: "noop" };
}

function candidateFootprintFrom(description: Description): Footprint | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const shape of description.shapes) {
    if (shape.kind !== "box") {
      continue;
    }
    minX = Math.min(minX, shape.at.x);
    minY = Math.min(minY, shape.at.y);
    maxX = Math.max(maxX, shape.at.x + shape.size.width - 1);
    maxY = Math.max(maxY, shape.at.y + shape.size.height - 1);
  }
  if (!Number.isFinite(minX)) {
    return null;
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

const openSimpleSession: OpenSession = (input) => {
  const candidateFootprint = typeof input === "object" ? candidateFootprintFrom(input) : null;
  const session = new FakeSession({
    description: {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    },
    footprint: candidateFootprint !== null ? candidateFootprint : () => mock.state.footprint,
    renderText: (rect) => textFor(rect),
    onPerform: performHandler,
    onUndo: () => "whole",
    onRedo: () => "whole",
    canUndo: () => mock.state.canUndo,
    canRedo: () => false,
  });
  mock.state.records.push(session);
  return session;
};

function isNegativeBoxCell(column: number, row: number): boolean {
  return column >= -15 && column <= -14 && row >= -3 && row <= -2;
}

const openOwnedSession: OpenSession = () => {
  const session = new FakeSession({
    description: {
      next_id: 8,
      shapes: [
        {
          kind: "box",
          id: 7,
          at: { x: -15, y: -3 },
          size: { width: 2, height: 2 },
          stroke: "light",
          text: "Neg",
        },
      ],
    },
    footprint: () => mock.state.footprint,
    renderText: (rect) => textFor(rect),
    owners: (rect) =>
      Array.from({ length: rect.height }, (_, rowIndex) =>
        Array.from({ length: rect.width }, (_, columnIndex) =>
          isNegativeBoxCell(rect.x + columnIndex, rect.y + rowIndex) ? 7 : null,
        ),
      ),
    onPerform: performHandler,
    onUndo: () => "whole",
    onRedo: () => "whole",
    canUndo: () => mock.state.canUndo,
    canRedo: () => false,
  });
  mock.state.records.push(session);
  return session;
};

let rafCallbacks: Map<number, FrameRequestCallback>;
let nextRafId: number;

function installAnimationFrame(): void {
  rafCallbacks = new Map();
  nextRafId = 1;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextRafId;
    nextRafId += 1;
    rafCallbacks.set(id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    rafCallbacks.delete(id);
  });
}

function flushFrames(): void {
  const callbacks = Array.from(rafCallbacks.values());
  rafCallbacks.clear();
  act(() => {
    for (const callback of callbacks) {
      callback(0);
    }
  });
}

function canvasViewport(container: HTMLElement): HTMLElement {
  const viewport = container.querySelector("main.canvas-viewport");
  if (viewport === null) {
    throw new Error("canvas viewport not found");
  }
  return viewport as HTMLElement;
}

function scrollTo(viewport: HTMLElement, left: number, top: number): void {
  viewport.scrollLeft = left;
  viewport.scrollTop = top;
  fireEvent.scroll(viewport);
}

function triggerResize(): void {
  const observer = mock.state.observers[mock.state.observers.length - 1];
  if (observer === undefined) {
    throw new Error("ResizeObserver was not installed");
  }
  act(() => {
    observer.trigger();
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function candidateJson(shapes: unknown[]): string {
  return JSON.stringify({ next_id: shapes.length + 1, shapes });
}

function boxShape(id: number, x: number, y: number, width: number, height: number): unknown {
  return {
    kind: "box",
    id,
    at: { x, y },
    size: { width, height },
    stroke: "light",
    text: "G",
  };
}

function successResponse(candidate: string): Response {
  return jsonResponse({
    candidate,
    telemetry: {
      model: "test-model",
      latencyMs: 50,
      tokensPerSec: 40,
      profile: "luna-medium",
      effort: "medium",
    },
  });
}

function stubPreRect(pre: HTMLElement): void {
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
}

beforeEach(() => {
  mock.viewport.width = 1000;
  mock.viewport.height = 600;
  mock.state.footprint = { min: { x: -15, y: -3 }, max: { x: -4, y: -2 } };
  mock.state.records = [];
  mock.state.observers = [];
  mock.state.onPerform = null;
  mock.state.canUndo = false;
  installAnimationFrame();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("canvas-viewport") ? mock.viewport.width : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("canvas-viewport") ? mock.viewport.height : 0;
  });
  class FakeResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      mock.state.observers.push({
        trigger: () => {
          callback([], this);
        },
      });
    }

    observe(): void {}

    unobserve(): void {}

    disconnect(): void {}
  }
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("App negative coordinate scrolling (spec 0030)", () => {
  it("0030-A1 0030-A3: nonnegative content keeps contentMin 0,0 with no scroll", () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 4, y: 2 } };
    const { container } = render(<App openSession={openSimpleSession} />);
    const viewport = canvasViewport(container);
    expect(container.querySelector(".ruler-corner")?.textContent).toBe("0,0");
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByTestId("diagram-output").style.left).toBe("0px");
    expect(screen.getByTestId("diagram-output").style.top).toBe("0px");
  });

  it("0030-A3: negative content positions canvas and rulers relative to contentMin with signed labels and hit-testing", () => {
    const { container } = render(<App openSession={openOwnedSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    expect(session.renderRects[0]).toEqual({ x: 0, y: 0, width: 93, height: 28 });
    expect(viewport.scrollLeft).toBe(150);
    expect(viewport.scrollTop).toBe(60);
    expect(container.querySelector(".ruler-corner")?.textContent).toBe("-15,-3");
    const pre = screen.getByTestId("diagram-output");
    expect((container.querySelector(".ruler-x-slice") as HTMLElement).style.left).toBe("150px");
    expect((container.querySelector(".ruler-y-slice") as HTMLElement).style.top).toBe("60px");
    expect(pre.style.left).toBe("150px");
    expect(pre.style.top).toBe("60px");
    const rulerY = container.querySelector(".ruler-y") as HTMLElement;
    expect(rulerY.style.width).toBe("54.44px");

    scrollTo(viewport, 0, 0);
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -15,
      y: -3,
      width: 93,
      height: 28,
    });
    const labels = container.querySelector(".ruler-x-slice > div")?.textContent ?? "";
    const ticks = container.querySelector(".ruler-x-ticks")?.textContent ?? "";
    expect(labels).toContain("-10");
    expect(labels).toContain("0");
    expect(labels).not.toContain("-0");
    expect(ticks[0]).toBe(":");
    expect(ticks[5]).toBe("|");
    expect(ticks[15]).toBe("|");
    const rowLines = (rulerY.textContent ?? "").split("\n");
    expect(rowLines).toHaveLength(28);
    expect(rowLines[0]).toBe("   .");
    expect(rowLines[3]).toBe(" 0 -");
    expect(new Set(rowLines.map((line) => line.length))).toEqual(new Set([4]));
    expect(pre.style.left).toBe("0px");
    expect(pre.style.top).toBe("0px");
    expect((container.querySelector(".ruler-x-slice") as HTMLElement).style.left).toBe("0px");

    stubPreRect(pre);
    fireEvent.mouseMove(pre, { clientX: 102, clientY: 102 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    fireEvent.click(pre, { clientX: 102, clientY: 102 });
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 7");
    fireEvent.mouseMove(pre, { clientX: 132, clientY: 102 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
    fireEvent.click(pre, { clientX: 132, clientY: 102 });
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
  });

  it("0030-A4: initial, replacement and New reset origin to (0,0) and sync scroll to contentMin", async () => {
    const { container } = render(<App openSession={openSimpleSession} />);
    const viewport = canvasViewport(container);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");
    expect(viewport.scrollLeft).toBe(150);
    expect(viewport.scrollTop).toBe(60);

    scrollTo(viewport, 50, 20);
    flushFrames();
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (-10, -2)");

    const contents = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 10, height: 3 },
          stroke: "light",
          text: "Opened",
        },
      ],
    });
    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([contents], "diagram.json", { type: "application/json" })] },
    });
    await waitFor(() => {
      expect(mock.state.records.length).toBe(2);
    });
    const replacement = mock.state.records[1];
    if (replacement === undefined) {
      throw new Error("replacement session was not opened");
    }
    expect(replacement.renderRects[replacement.renderRects.length - 1]).toEqual({
      x: 0,
      y: 0,
      width: 93,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(150);
    expect(viewport.scrollTop).toBe(60);

    mock.state.footprint = null;
    fireEvent.click(screen.getByRole("button", { name: "New diagram" }));
    fireEvent.click(screen.getByRole("button", { name: "Start empty diagram" }));
    await waitFor(() => {
      expect(mock.state.records.length).toBe(3);
    });
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");
    expect(container.querySelector(".ruler-corner")?.textContent).toBe("0,0");
  });

  it("0030-A4: zoom preserves negative origin, syncs relative scroll and ignores the programmatic scroll event", () => {
    const { container } = render(<App openSession={openSimpleSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollTo(viewport, 50, 20);
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -10,
      y: -2,
      width: 93,
      height: 28,
    });
    const rendersBeforeZoom = session.renderRects.length;

    fireEvent.click(screen.getByRole("button", { name: /Zoom \(100%\)/i }));
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -10,
      y: -2,
      width: 74,
      height: 22,
    });
    expect(viewport.scrollLeft).toBe(62.5);
    expect(viewport.scrollTop).toBe(25);
    expect(session.renderRects.length).toBe(rendersBeforeZoom + 1);

    viewport.scrollLeft = 62;
    viewport.scrollTop = 25;
    fireEvent.scroll(viewport);
    flushFrames();
    expect(session.renderRects.length).toBe(rendersBeforeZoom + 1);
  });

  it("0030-A4: ruler toggle and wide resize preserve negative origin and sync relative scroll", () => {
    const { container } = render(<App openSession={openSimpleSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollTo(viewport, 50, 20);
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -10,
      y: -2,
      width: 93,
      height: 28,
    });

    fireEvent.click(screen.getByRole("button", { name: /Grid & Rulers/i }));
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -10,
      y: -2,
      width: 98,
      height: 29,
    });
    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(20);

    mock.viewport.width = 1400;
    mock.viewport.height = 800;
    triggerResize();
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -10,
      y: -2,
      width: 138,
      height: 39,
    });
    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(20);
  });

  it("0030-A4: a recorded mutation updates scroll when bounds change and clamps negative to nonnegative", () => {
    mock.state.footprint = { min: { x: -15, y: -3 }, max: { x: -14, y: -2 } };
    mock.state.onPerform = (command) => {
      if (command.kind === "move") {
        mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 2, y: 2 } };
        return { kind: "applied", affected: 7 };
      }
      return { kind: "noop" };
    };
    const { container } = render(<App openSession={openOwnedSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    expect(viewport.scrollLeft).toBe(150);
    expect(viewport.scrollTop).toBe(60);
    scrollTo(viewport, 0, 0);
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: -15,
      y: -3,
      width: 93,
      height: 28,
    });

    const pre = screen.getByTestId("diagram-output");
    stubPreRect(pre);
    fireEvent.click(pre, { clientX: 102, clientY: 102 });
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 7");

    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 0,
      y: 0,
      width: 93,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");
  });

  it("0031-A1 0031-A2 0031-A4: Modify generation auto-scrolls once to the minimal target and reveals a far candidate", async () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 50, y: 20 } };
    const candidateFootprint: Footprint = { min: { x: 500, y: 500 }, max: { x: 519, y: 502 } };
    mock.state.onPerform = (command) => {
      if (command.kind === "clear") {
        mock.state.footprint = null;
        return { kind: "applied", affected: "whole" };
      }
      if (command.kind === "import") {
        mock.state.footprint = candidateFootprint;
        return { kind: "applied", affected: "whole" };
      }
      return { kind: "noop" };
    };
    mock.state.canUndo = true;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(candidateJson([boxShape(1, 500, 500, 20, 3)]))),
    );
    const { container } = render(<App openSession={openSimpleSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    expect(session.renderRects).toHaveLength(1);

    submitPrompt(container, "a far away login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    // One initial render plus one candidate render at the target; no extra settle render.
    expect(session.renderRects).toHaveLength(2);
    expect(session.renderRects[1]).toEqual({ x: 428, y: 475, width: 92, height: 28 });
    expect(viewport.scrollLeft).toBe(4280);
    expect(viewport.scrollTop).toBe(9500);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (428, 475)");
    expect(screen.getByTestId("diagram-output").textContent).toContain("@428,475 92x28");

    // Undo after auto-scroll keeps the normal preserved-origin behavior.
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 428,
      y: 475,
      width: 92,
      height: 28,
    });
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (428, 475)");

    // A resize after auto-scroll keeps the new origin cell.
    mock.viewport.width = 800;
    triggerResize();
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 428,
      y: 475,
      width: 72,
      height: 28,
    });
  });

  it("0031-A1: a footprint with at least one visible column and two rows does not scroll; one visible row does", async () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 199, y: 99 } };
    mock.state.onPerform = (command) => {
      if (command.kind === "clear") {
        mock.state.footprint = null;
        return { kind: "applied", affected: "whole" };
      }
      if (command.kind === "import") {
        mock.state.footprint = { min: { x: 4, y: 3 }, max: { x: 8, y: 60 } };
        return { kind: "applied", affected: "whole" };
      }
      return { kind: "noop" };
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(candidateJson([boxShape(1, 4, 3, 5, 58)]))),
    );
    const first = render(<App openSession={openSimpleSession} />);
    const firstSession = mock.state.records[0];
    if (firstSession === undefined) {
      throw new Error("session was not opened");
    }
    submitPrompt(first.container, "many visible rows");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    // 25 rows visible (3..27) and 5 columns visible: no scroll.
    expect(firstSession.renderRects[firstSession.renderRects.length - 1]).toEqual({
      x: 0,
      y: 0,
      width: 93,
      height: 28,
    });
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");
    first.unmount();
    window.localStorage.clear();
    mock.state.records = [];

    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 199, y: 99 } };
    mock.state.onPerform = (command) => {
      if (command.kind === "clear") {
        mock.state.footprint = null;
        return { kind: "applied", affected: "whole" };
      }
      if (command.kind === "import") {
        mock.state.footprint = { min: { x: 4, y: 27 }, max: { x: 8, y: 35 } };
        return { kind: "applied", affected: "whole" };
      }
      return { kind: "noop" };
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(candidateJson([boxShape(1, 4, 27, 5, 9)]))),
    );
    const second = render(<App openSession={openSimpleSession} />);
    const viewport = canvasViewport(second.container);
    submitPrompt(second.container, "only one visible row");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    const secondSession = mock.state.records[0];
    if (secondSession === undefined) {
      throw new Error("second session was not opened");
    }
    expect(secondSession.renderRects[secondSession.renderRects.length - 1]).toEqual({
      x: 0,
      y: 8,
      width: 93,
      height: 28,
    });
    expect(viewport.scrollTop).toBe(160);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 8)");
  });

  it("0031-A4: a mixed-sign result in Add mode auto-scrolls through signed bounds and keeps the origin on resize", async () => {
    // Existing drawing has negative X and rows 100..102; the Add candidate is positive.
    mock.state.footprint = { min: { x: -20, y: 100 }, max: { x: -15, y: 102 } };
    mock.state.onPerform = (command) => {
      if (command.kind === "import") {
        mock.state.footprint = { min: { x: -20, y: 100 }, max: { x: 505, y: 102 } };
        return { kind: "applied", affected: "whole" };
      }
      return { kind: "noop" };
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(candidateJson([boxShape(1, 500, 100, 6, 3)]))),
    );
    const { container } = render(<App openSession={openSimpleSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    expect(viewport.scrollLeft).toBe(200);
    fireEvent.click(screen.getByRole("radio", { name: "Add" }));
    submitPrompt(container, "add a box far down");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 414,
      y: 75,
      width: 92,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(4340);
    expect(viewport.scrollTop).toBe(1500);
    expect(container.querySelector(".ruler-corner")?.textContent).toBe("-20,0");
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (414, 75)");

    mock.viewport.width = 1200;
    triggerResize();
    flushFrames();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 394,
      y: 75,
      width: 112,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(4140);
    expect(viewport.scrollTop).toBe(1500);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (394, 75)");
  });

  it("0031-A1 0031-A2: an Add candidate below a visible diagram scrolls to reveal the candidate", async () => {
    // The existing diagram is fully visible; the Add candidate lands below the viewport.
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 8, y: 16 } };
    mock.state.onPerform = (command) => {
      if (command.kind === "import") {
        mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 8, y: 42 } };
        return { kind: "applied", affected: "whole" };
      }
      return { kind: "noop" };
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(candidateJson([boxShape(1, 4, 40, 5, 3)]))),
    );
    const { container } = render(<App openSession={openSimpleSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");

    fireEvent.click(screen.getByRole("radio", { name: "Add" }));
    submitPrompt(container, "add a box below the diagram");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 0,
      y: 15,
      width: 93,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(300);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 15)");
  });

  it("0031-A3: failed generation never moves the viewport", async () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 199, y: 99 } };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ error: "provider down" }, 502)),
    );
    const { container } = render(<App openSession={openSimpleSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollTo(viewport, 30, 20);
    flushFrames();
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (3, 1)");
    const rendersBefore = session.renderRects.length;

    submitPrompt(container, "fails");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(session.renderRects).toHaveLength(rendersBefore);
    expect(viewport.scrollLeft).toBe(30);
    expect(viewport.scrollTop).toBe(20);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (3, 1)");
  });

  it("0031-A4: adopting a candidate with no live session renders once at the target origin", async () => {
    const validationSessions: FakeSession[] = [];
    const openAdoptionSession: OpenSession = (input) => {
      if (typeof input !== "string" && input.shapes.length === 0) {
        throw new Error("no initial session");
      }
      const description = (typeof input === "string" ? JSON.parse(input) : input) as Description;
      const box = description.shapes.find((shape) => shape.kind === "box");
      const footprintOption =
        box === undefined
          ? null
          : {
              min: { x: box.at.x, y: box.at.y },
              max: { x: box.at.x + box.size.width - 1, y: box.at.y + box.size.height - 1 },
            };
      const session = new FakeSession({
        description,
        footprint: footprintOption,
        renderText: (rect) => textFor(rect),
        onPerform: () => ({ kind: "applied", affected: "whole" }),
      });
      validationSessions.push(session);
      return session;
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(successResponse(candidateJson([boxShape(1, 500, 500, 20, 3)]))),
    );
    const { container } = render(<App openSession={openAdoptionSession} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    const viewport = canvasViewport(container);

    submitPrompt(container, "a far away login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    const adopted = validationSessions[validationSessions.length - 1];
    if (adopted === undefined) {
      throw new Error("candidate session was not opened");
    }
    // Proof render at the candidate's tight box, then adoption directly at the target origin.
    expect(adopted.renderRects).toEqual([
      { x: 500, y: 500, width: 20, height: 3 },
      { x: 428, y: 475, width: 92, height: 28 },
    ]);
    expect(viewport.scrollLeft).toBe(4280);
    expect(viewport.scrollTop).toBe(9500);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (428, 475)");
  });
});
