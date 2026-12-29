import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Footprint, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";

interface ObserverHandle {
  trigger: () => void;
}

interface MockState {
  footprint: Footprint | null;
  records: FakeSession[];
  failRender: ((rect: WindowRect, callIndex: number) => boolean) | null;
  observers: ObserverHandle[];
  textFor: (rect: WindowRect) => string;
}

const mock = vi.hoisted(() => {
  const viewport = {
    width: 1000,
    height: 600,
    paddingX: 20,
    paddingY: 20,
    rulerWidth: 40,
    rulerHeight: 30,
  };
  const state: MockState = {
    footprint: null,
    records: [],
    failRender: null,
    observers: [],
    textFor(rect: WindowRect): string {
      if (rect.width <= 0 || rect.height <= 0) {
        return "";
      }
      const rows: string[] = [];
      for (let row = 0; row < rect.height; row += 1) {
        const marker = row === 0 ? `@${rect.x},${rect.y} ${rect.width}x${rect.height}` : "";
        rows.push(marker.slice(0, rect.width).padEnd(rect.width, " "));
      }
      return `${rows.join("\n")}\n`;
    },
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
      paddingX: mock.viewport.paddingX,
      paddingY: mock.viewport.paddingY,
      rulerHeight: input.showGrid ? mock.viewport.rulerHeight : 0,
      rootFontSize: 16,
    }),
  };
});

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { formatDiagramAsMarkdown } from "./canvas/complete-text.ts";

// Session seam (0010-A6): the fake is injected through the App prop instead
// of mocking the monospace-wasm package module. Measurement stays mocked
// below through canvas/measure, as before.
const openFakeSession: OpenSession = () => {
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
    footprint: () => mock.state.footprint,
    renderText: (rect) => mock.state.textFor(rect),
    onRender: (rect, callIndex) => {
      if (mock.state.failRender !== null && mock.state.failRender(rect, callIndex)) {
        throw new Error("render failed for test");
      }
    },
    onPerform: (command) =>
      command.kind === "clear" || command.kind === "import" || command.kind === "batch"
        ? { kind: "applied", affected: "whole" }
        : { kind: "noop" },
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

function scrollToOrigin(viewport: HTMLElement, originX: number, originY: number): void {
  scrollTo(viewport, originX * 10, originY * 20);
  flushFrames();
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

beforeEach(() => {
  mock.viewport.width = 1000;
  mock.viewport.height = 600;
  mock.viewport.paddingX = 20;
  mock.viewport.paddingY = 20;
  mock.viewport.rulerWidth = 40;
  mock.viewport.rulerHeight = 30;
  mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 199, y: 99 } };
  mock.state.records = [];
  mock.state.failRender = null;
  mock.state.observers = [];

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

describe("App viewport window", () => {
  it("0010-A6 0009-A3: initial render asks for the exact visible window with no extra margin", () => {
    render(<App openSession={openFakeSession} />);

    const session = mock.state.records[0];
    expect(session).toBeDefined();
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    // Row ruler is 4 * 10 + 0.84 * 16 + 1 = 54.44px wide (two-digit rows 0..99), so
    // floor((1000 - 54.44 - 20) / 10) would be 92 and ceil is 93 columns;
    // ceil((600 - 30 - 20) / 20) = 28 rows.
    expect(session.renderRects).toEqual([{ x: 0, y: 0, width: 93, height: 28 }]);
    expect(screen.getByTestId("diagram-output").textContent).toContain("@0,0 93x28");
  });

  it("0009-A4: scrolling inside a cell renders nothing; crossing a cell or jumping renders once per frame", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    expect(session.renderRects).toHaveLength(1);

    // Same origin cell: several scroll events coalesce to no session.render call at all.
    scrollTo(viewport, 5, 19);
    scrollTo(viewport, 9, 18);
    flushFrames();
    expect(session.renderRects).toHaveLength(1);
    expect(session.renderRects[0]).toEqual({ x: 0, y: 0, width: 93, height: 28 });
    expect(viewport.scrollLeft).toBe(9);
    expect(viewport.scrollTop).toBe(18);

    // Crossing into a new cell: many events in one frame produce one render of the destination.
    scrollTo(viewport, 10, 20);
    scrollTo(viewport, 20, 20);
    scrollTo(viewport, 30, 20);
    flushFrames();
    expect(session.renderRects).toHaveLength(2);
    expect(session.renderRects[1]).toEqual({ x: 3, y: 1, width: 93, height: 28 });

    // A large jump with several events in the same frame renders only the final window.
    scrollTo(viewport, 200, 400);
    scrollTo(viewport, 1000, 1000);
    flushFrames();
    expect(session.renderRects).toHaveLength(3);
    expect(session.renderRects[2]).toEqual({ x: 100, y: 50, width: 93, height: 28 });
  });

  it("0009-A5: zoom re-renders with new metrics, keeps the origin cell and syncs the pixel scroll", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 5, 3);
    expect(session.renderRects[1]).toEqual({
      x: 5,
      y: 3,
      width: 93,
      height: 28,
    });

    fireEvent.click(screen.getByRole("button", { name: /Zoom \(100%\)/i }));
    flushFrames();

    // 125%: charWidth 12.5, lineHeight 25, row ruler 4 * 12.5 + 13.44 + 1 = 64.44px.
    // ceil((1000 - 64.44 - 20) / 12.5) = 74 columns; ceil(550 / 25) = 22 rows.
    expect(session.renderRects[2]).toEqual({
      x: 5,
      y: 3,
      width: 74,
      height: 22,
    });
    expect(viewport.scrollLeft).toBe(5 * 12.5);
    expect(viewport.scrollTop).toBe(3 * 25);

    // A scroll event caused by that programmatic write, even with a sub-pixel browser rounding,
    // is ignored instead of re-interpreting the cell origin.
    viewport.scrollLeft = 62;
    viewport.scrollTop = 75;
    fireEvent.scroll(viewport);
    flushFrames();
    expect(session.renderRects).toHaveLength(3);
  });

  it("0009-A5: zoom at origin (0, 0) uses the new ruler width without a stale follow-up render", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const rulerYBefore = (container.querySelector(".ruler-y") as HTMLElement).style.width;
    fireEvent.click(screen.getByRole("button", { name: /Zoom \(100%\)/i }));
    flushFrames();

    expect(session.renderRects).toHaveLength(2);
    expect(session.renderRects[1]).toEqual({ x: 0, y: 0, width: 74, height: 22 });
    const rulerYAfter = (container.querySelector(".ruler-y") as HTMLElement).style.width;
    expect(rulerYAfter).not.toBe(rulerYBefore);
    expect(rulerYAfter).toBe("64.44px");
  });

  it("0009-A5: viewport resize re-renders with the new size and keeps the origin cell", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 5, 3);

    mock.viewport.width = 800;
    mock.viewport.height = 500;
    triggerResize();
    flushFrames();

    // ceil((800 - 54.44 - 20) / 10) = 73 columns; ceil((500 - 30 - 20) / 20) = 23 rows.
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 5,
      y: 3,
      width: 73,
      height: 23,
    });
    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(60);
  });

  it("0009-A5: roadmap drawer toggle re-renders with the new canvas width and keeps the origin cell", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 5, 3);

    mock.viewport.width = 1200;
    const toggle = container.querySelector(".roadmap-toggle");
    if (toggle === null) {
      throw new Error("roadmap toggle not found");
    }
    fireEvent.click(toggle);
    flushFrames();

    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 5,
      y: 3,
      width: 113,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(60);
  });

  it("0009-A5: StrictMode does not schedule a resize render on its simulated remount", () => {
    render(
      <StrictMode>
        <App openSession={openFakeSession} />
      </StrictMode>,
    );
    flushFrames();
    const active = mock.state.records.find((record) => !record.freed);
    expect(active).toBeDefined();
    expect(active?.renderRects).toHaveLength(1);
    expect(active?.renderRects[0]).toEqual({ x: 0, y: 0, width: 93, height: 28 });
  });

  it("0009-A5: scroll followed by resize in one frame preserves the scroll-derived origin cell", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    mock.viewport.width = 800;
    mock.viewport.height = 500;

    scrollTo(viewport, 50, 60);
    triggerResize();
    flushFrames();

    expect(session.renderRects).toHaveLength(2);
    expect(session.renderRects[1]).toEqual({ x: 5, y: 3, width: 73, height: 23 });
  });

  it("0009-A5: resize followed by scroll in one frame preserves the scroll-derived origin cell", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    mock.viewport.width = 800;
    mock.viewport.height = 500;

    triggerResize();
    scrollTo(viewport, 50, 60);
    flushFrames();

    expect(session.renderRects).toHaveLength(2);
    expect(session.renderRects[1]).toEqual({ x: 5, y: 3, width: 73, height: 23 });
  });

  it("0009-A5: grid and rulers toggle re-renders with the ruler space removed and keeps the origin cell", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 5, 3);

    fireEvent.click(screen.getByRole("button", { name: /Grid & Rulers/i }));
    flushFrames();

    // No rulers: (1000 - 20) / 10 = 98 columns; ceil((600 - 20) / 20) = 29 rows.
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 5,
      y: 3,
      width: 98,
      height: 29,
    });
    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(60);
  });

  it("0009-A5: a growing window clamps the preserved origin to the new extent and updates the scroll", () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 100, y: 20 } };
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 7, 0);
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 7,
      y: 0,
      width: 93,
      height: 28,
    });

    mock.viewport.width = 1400;
    mock.viewport.height = 800;
    triggerResize();
    flushFrames();

    // The window now covers the whole extent, so the origin clamps to (0, 0) and scroll follows.
    expect(session.renderRects[session.renderRects.length - 1]).toEqual({
      x: 0,
      y: 0,
      width: 133,
      height: 38,
    });
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
  });

  it("0009-A7: scrolled rulers label absolute coordinates with a stable row-ruler width", () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 199, y: 199 } };
    const { container } = render(<App openSession={openFakeSession} />);
    const viewport = canvasViewport(container);
    const rulerY = container.querySelector(".ruler-y");
    if (rulerY === null) {
      throw new Error("row ruler not found");
    }
    const widthBefore = (rulerY as HTMLElement).style.width;

    scrollToOrigin(viewport, 12, 105);

    const rulerXLabels = container.querySelector(".ruler-x-slice > div")?.textContent ?? "";
    const rulerXTicks = container.querySelector(".ruler-x-ticks")?.textContent ?? "";
    expect(rulerXLabels).toContain("20");
    expect(rulerXLabels).toContain("30");
    expect(rulerXLabels).toContain("100");
    expect(rulerXTicks[0]).toBe(".");
    expect(rulerXTicks[3]).toBe(":");
    expect(rulerXTicks[8]).toBe("|");

    const rowLines = (rulerY.textContent ?? "").split("\n");
    expect(rowLines).toHaveLength(28);
    expect(rowLines[0]).toBe("105 -");
    expect(rowLines[5]).toBe("110 -");
    expect(new Set(rowLines.map((line) => line.length))).toEqual(new Set([5]));
    expect((rulerY as HTMLElement).style.width).toBe(widthBefore);

    expect((container.querySelector(".ruler-x-slice") as HTMLElement).style.left).toBe(
      `${12 * 10}px`,
    );
    expect((container.querySelector(".ruler-y-slice") as HTMLElement).style.top).toBe(
      `${105 * 20}px`,
    );
    expect(screen.getByTestId("diagram-output").style.left).toBe(`${12 * 10}px`);
    expect(screen.getByTestId("diagram-output").style.top).toBe(`${105 * 20}px`);
  });

  it("0009-A8: status reports the window origin and dimensions and owners match height by width", () => {
    const { container } = render(<App openSession={openFakeSession} />);
    const viewport = canvasViewport(container);

    expect(screen.getByTestId("owners-summary").textContent).toContain(
      "28 rows x 93 columns at origin (0, 0)",
    );
    expect(screen.getByText("28 × 93 @ (0, 0)")).toBeTruthy();

    scrollToOrigin(viewport, 5, 3);

    expect(screen.getByTestId("owners-summary").textContent).toContain(
      "28 rows x 93 columns at origin (5, 3)",
    );
    expect(screen.getByText("28 × 93 @ (5, 3)")).toBeTruthy();
  });

  it("0009-A9: copy renders the footprint tight box regardless of scroll, viewport size and zoom", async () => {
    mock.state.footprint = { min: { x: 2, y: 1 }, max: { x: 150, y: 99 } };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const { container } = render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 10, 5);
    fireEvent.click(screen.getByRole("button", { name: /Zoom \(100%\)/i }));
    flushFrames();

    fireEvent.click(screen.getByRole("button", { name: /Copy as Markdown/i }));

    const tightRect = { x: 2, y: 1, width: 149, height: 99 };
    expect(session.renderRects[session.renderRects.length - 1]).toEqual(tightRect);
    expect(writeText).toHaveBeenCalledWith(formatDiagramAsMarkdown(mock.state.textFor(tightRect)));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Copied as Markdown/i })).toBeTruthy();
    });
  });

  it("0009-A9: copy with a null footprint copies an empty Markdown block without rendering", async () => {
    mock.state.footprint = null;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openFakeSession} />);
    const session = mock.state.records[0];
    if (session === undefined) {
      throw new Error("session was not opened");
    }
    const rendersBeforeCopy = session.renderRects.length;

    fireEvent.click(screen.getByRole("button", { name: /Copy as Markdown/i }));

    expect(writeText).toHaveBeenCalledWith(formatDiagramAsMarkdown(""));
    expect(session.renderRects).toHaveLength(rendersBeforeCopy);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Copied as Markdown/i })).toBeTruthy();
    });
  });

  it("0009-A9: a copy render failure shows the alert and keeps the visible picture intact", () => {
    mock.state.footprint = { min: { x: 0, y: 0 }, max: { x: 3, y: 2 } };
    mock.state.failRender = (rect) => rect.width === 4 && rect.height === 3;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openFakeSession} />);
    const before = screen.getByTestId("diagram-output").textContent;

    fireEvent.click(screen.getByRole("button", { name: /Copy as Markdown/i }));

    expect(screen.getByRole("alert").textContent).toContain("render failed for test");
    expect(screen.getByRole("alert").closest("main")).toBeNull();
    expect(screen.getByTestId("diagram-output").textContent).toBe(before);
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Copy as Markdown/i })).toBeTruthy();
  });

  it("0009-A10: opening a JSON file after scrolling replaces the session, asks its footprint and resets origin and scroll", async () => {
    const contents = JSON.stringify({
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
    });
    const { container } = render(<App openSession={openFakeSession} />);
    const initialSession = mock.state.records[0];
    if (initialSession === undefined) {
      throw new Error("initial session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 5, 3);
    expect(initialSession.renderRects[initialSession.renderRects.length - 1]).toEqual({
      x: 5,
      y: 3,
      width: 93,
      height: 28,
    });

    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File([contents], "diagram.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(mock.state.records.length).toBe(2);
    });
    const replacement = mock.state.records[1];
    if (replacement === undefined) {
      throw new Error("replacement session was not opened");
    }
    expect(initialSession.freed).toBe(true);
    // Adoption asks the new session's footprint once and renders the current window at the
    // reset origin.
    expect(replacement.footprintCalls).toBe(1);
    expect(replacement.renderRects[replacement.renderRects.length - 1]).toEqual({
      x: 0,
      y: 0,
      width: 93,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (0, 0)");
  });

  it("0013-A1: generating after scrolling mutates the live session and keeps origin and scroll", async () => {
    const candidate = JSON.stringify({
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
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate,
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      ),
    );
    const { container } = render(<App openSession={openFakeSession} />);
    const initialSession = mock.state.records[0];
    if (initialSession === undefined) {
      throw new Error("initial session was not opened");
    }
    const viewport = canvasViewport(container);
    scrollToOrigin(viewport, 5, 3);
    expect(initialSession.renderRects[initialSession.renderRects.length - 1]).toEqual({
      x: 5,
      y: 3,
      width: 93,
      height: 28,
    });

    submitPrompt(container, "draw a login box");

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(mock.state.records).toHaveLength(2);
    expect(initialSession.freed).toBe(false);
    expect(initialSession.commands.map((command) => command.kind)).toEqual(["batch"]);
    expect(initialSession.renderRects[initialSession.renderRects.length - 1]).toEqual({
      x: 5,
      y: 3,
      width: 93,
      height: 28,
    });
    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(60);
    expect(screen.getByTestId("owners-summary").textContent).toContain("origin (5, 3)");
  });
});
