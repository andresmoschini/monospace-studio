import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, Footprint, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import {
  clickDiagramCell,
  panViewportByWheel,
  readRenderedOffsetPx,
  readRenderedOrigin,
} from "./test/support/stage-hit-test.ts";

vi.mock("./canvas/measure.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas/measure.ts")>();
  return {
    ...actual,
    measureCellMetrics: (_probeEl: HTMLElement, zoomScale: number) => ({
      charWidth: 10 * zoomScale,
      lineHeight: 20 * zoomScale,
    }),
  };
});

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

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

function radio(name: string): HTMLInputElement {
  return screen.getByRole("radio", { name });
}

function boxDescription(
  id: number,
  x: number,
  y: number,
  width: number,
  height: number,
): Description {
  return {
    next_id: id + 1,
    shapes: [{ kind: "box", id, at: { x, y }, size: { width, height }, stroke: "light" }],
  };
}

function footprintOf(description: Description): Footprint | null {
  const session = openWasmSession(description);
  try {
    return session.footprint();
  } finally {
    session.free();
  }
}

describe("App negative coordinates and AI free-camera navigation (spec 0042)", () => {
  it("0042-A1 0042-A2 0042-A3: centers negative diagrams, labels signed rulers cleanly, and selects negative cells under pan and zoom", () => {
    const negativeDiagram: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: -15, y: -6 },
          size: { width: 10, height: 4 },
          stroke: "light",
          text: "Neg",
        },
      ],
    };

    const { container } = render(<App openSession={() => openWasmSession(negativeDiagram)} />);
    const origin = readRenderedOrigin();
    expect(origin.x).toBeLessThan(-15);
    expect(origin.y).toBeLessThan(-6);
    expect(container.querySelector(".ruler-corner")?.textContent).toBe(`${origin.x},${origin.y}`);

    const labels = container.querySelector(".ruler-x-slice > div")?.textContent ?? "";
    expect(labels).toContain("-10");
    expect(labels).toContain("0");
    expect(labels).not.toContain("-0");

    const rowLines = (container.querySelector(".ruler-y-slice")?.textContent ?? "").split("\n");
    expect(rowLines.some((line) => line.includes("-5 -"))).toBe(true);
    expect(rowLines.some((line) => line.includes(" 0 -"))).toBe(true);

    // Pan and zoom to 115%, then select the box at negative coordinates (-15, -6).
    act(() => {
      panViewportByWheel(screen.getByRole("main", { name: "Diagram canvas" }), 25, 15);
    });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: "Reset zoom (115%)" })).toBeTruthy();

    clickDiagramCell(-6, -15);
    expect(screen.getByTestId("status-selection").textContent).toContain("#1 ·");

    // Clicking an empty negative cell clears selection.
    clickDiagramCell(-10, -25);
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
  });

  it("0042-A6 0013-A1: Replace always centers resultFootprint, while Modify stays steady when visible and centers when off-screen", async () => {
    const initial = boxDescription(1, 0, 0, 8, 3);
    const visibleModified = boxDescription(1, 2, 1, 10, 3);
    const farModified = boxDescription(1, 220, 90, 10, 4);
    const replacedFar = boxDescription(1, 420, 180, 12, 4);

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({
            candidate: JSON.stringify(visibleModified),
            telemetry: {
              model: "m",
              latencyMs: 10,
              tokensPerSec: 10,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            candidate: JSON.stringify(farModified),
            telemetry: {
              model: "m",
              latencyMs: 10,
              tokensPerSec: 10,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            candidate: JSON.stringify(replacedFar),
            telemetry: {
              model: "m",
              latencyMs: 10,
              tokensPerSec: 10,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
        ),
    );

    const openSession: OpenSession = (desc) =>
      desc === initial || (typeof desc === "object" && desc.shapes.length === 0)
        ? openWasmSession(initial)
        : openWasmSession(desc);
    const { container } = render(<App openSession={openSession} />);

    // Pan slightly while keeping visibleModified intersecting the stage.
    act(() => {
      panViewportByWheel(screen.getByRole("main", { name: "Diagram canvas" }), 40, 20);
    });
    const beforeModifyOrigin = readRenderedOrigin();
    const beforeModifyOffset = readRenderedOffsetPx();

    // Modify with intersecting resultFootprint keeps the camera steady.
    expect(radio("Modify").checked).toBe(true);
    submitPrompt(container, "nudge the box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    });
    expect(readRenderedOrigin()).toEqual(beforeModifyOrigin);
    expect(readRenderedOffsetPx()).toEqual(beforeModifyOffset);

    // Modify with completely off-screen resultFootprint centers it into view.
    submitPrompt(container, "move box far away");
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
      expect(readRenderedOrigin().x).toBeGreaterThan(120);
      expect(readRenderedOrigin().y).toBeGreaterThan(50);
    });

    // Replace always centers resultFootprint even when replacing with a distant diagram.
    fireEvent.click(radio("Replace"));
    submitPrompt(container, "replace with distant box");
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
      expect(readRenderedOrigin().x).toBeGreaterThan(320);
      expect(readRenderedOrigin().y).toBeGreaterThan(140);
    });
  });

  it("0042-A6: Add keeps camera steady when candidateFootprint is visible and centers candidateFootprint when completely off-screen", async () => {
    const initial = boxDescription(1, 0, 0, 8, 3);
    const visibleCandidate = boxDescription(1, 10, 0, 6, 3);
    const offscreenCandidate = boxDescription(1, 280, 120, 10, 4);

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({
            candidate: JSON.stringify(visibleCandidate),
            telemetry: {
              model: "m",
              latencyMs: 10,
              tokensPerSec: 10,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            candidate: JSON.stringify(offscreenCandidate),
            telemetry: {
              model: "m",
              latencyMs: 10,
              tokensPerSec: 10,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
        ),
    );

    const openSession: OpenSession = (desc) =>
      typeof desc === "object" && desc.shapes.length === 0
        ? openWasmSession(initial)
        : openWasmSession(desc);
    const { container } = render(<App openSession={openSession} />);

    fireEvent.click(radio("Add"));
    const originBefore = readRenderedOrigin();
    const offsetBefore = readRenderedOffsetPx();

    // Visible Add candidate keeps camera steady.
    submitPrompt(container, "add nearby box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
    });
    expect(readRenderedOrigin()).toEqual(originBefore);
    expect(readRenderedOffsetPx()).toEqual(offsetBefore);

    // Off-screen Add candidate centers candidateFootprint into view.
    submitPrompt(container, "add far box");
    await waitFor(() => {
      expect(screen.queryByTestId("prompt-spinner")).toBeNull();
      expect(readRenderedOrigin().x).toBeGreaterThan(200);
      expect(readRenderedOrigin().y).toBeGreaterThan(80);
    });
  });

  it("0042-A6: failed generation leaves camera steady, and adoption with no live session renders directly at the centered camera", async () => {
    const farCandidate = boxDescription(1, 140, 60, 10, 4);
    const farFootprint = footprintOf(farCandidate);
    const candidateRenders: WindowRect[] = [];

    let openCalls = 0;
    const openSession: OpenSession = (desc) => {
      openCalls += 1;
      if (openCalls === 1) {
        throw new Error("initial open refused");
      }
      return new FakeSession({
        description: typeof desc === "string" ? (JSON.parse(desc) as Description) : desc,
        footprint: farFootprint,
        onRender: (rect) => {
          candidateRenders.push(rect);
        },
      });
    };

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ error: "provider down" }, 500))
        .mockResolvedValueOnce(
          jsonResponse({
            candidate: JSON.stringify(farCandidate),
            telemetry: {
              model: "m",
              latencyMs: 10,
              tokensPerSec: 10,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
        ),
    );

    const { container } = render(<App openSession={openSession} />);
    expect(screen.getByRole("alert").textContent).toContain("initial open refused");

    // Failed generation leaves no rendered candidate.
    submitPrompt(container, "fail first");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(candidateRenders).toHaveLength(0);

    // Adoption with no live session: validation render (footprintRect) + single centered stage
    // render directly at the centered camera (no intermediate (0, 0) render).
    submitPrompt(container, "far box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(candidateRenders).toHaveLength(2);
    const adoptedWindow = candidateRenders[1];
    expect(adoptedWindow).toBeDefined();
    expect(adoptedWindow.x).toBeGreaterThan(80);
    expect(adoptedWindow.y).toBeGreaterThan(30);
    expect(readRenderedOrigin()).toEqual({ x: adoptedWindow.x, y: adoptedWindow.y });
  });
});
