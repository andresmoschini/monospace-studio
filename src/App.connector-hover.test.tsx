import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, ShapeInput } from "./session/diagram-session.ts";
import { openWasmSession, WasmDiagramSession } from "./session/wasm-session.ts";
import type { RawWasmSession } from "./session/wasm-session.ts";
import { createPointerEvent, setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import { clientPointForCell, stubStageRect } from "./test/support/stage-hit-test.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import App from "./App.tsx";
import { submitAiPrompt } from "./test/support/ai-modal.ts";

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

function twoBoxDiagram(): Description {
  return {
    next_id: 3,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
      {
        kind: "box",
        id: 2,
        at: { x: 14, y: 0 },
        size: { width: 6, height: 3 },
        stroke: "light",
      },
    ],
  };
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

interface Point {
  clientX: number;
  clientY: number;
}

function pointerDown(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointerdown", {
        pointerId,
        button: buttonValue,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function pointerMove(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointermove", {
        pointerId,
        button: buttonValue,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function pointerUp(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointerup", {
        pointerId,
        button: buttonValue,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function nearAnchors(): NodeListOf<Element> {
  return document.querySelectorAll("[data-near-anchor]");
}

function hoverBoxRightAnchor(stage: HTMLElement): void {
  pointerMove(stage, 1, clientPointForCell(1, 5));
}

async function renderConnectorHoverApp(
  description: Description = twoBoxDiagram(),
): Promise<HTMLElement> {
  render(<App openSession={() => openWasmSession(description)} />);
  await waitFor(() => {
    expect(screen.getByTestId("diagram-output").textContent).not.toBe("");
  });
  fireEvent.click(button("Connector"));
  const stage = stubStageRect();
  return stage;
}

function spiedRawSession(description: Description): {
  session: WasmDiagramSession;
  geometrySpy: ReturnType<typeof vi.fn>;
} {
  const inner = MonospaceSession.open(description);
  const geometrySpy = vi.fn(() => inner.geometry());
  const raw: RawWasmSession = {
    footprint: () => inner.footprint(),
    render: (window) => inner.render(window),
    geometry: geometrySpy,
    describe: () => inner.describe(),
    serialize: () => inner.serialize(),
    perform: (command) => inner.perform(command),
    preview: (command, window) => inner.preview(command, window),
    undo: () => inner.undo(),
    redo: () => inner.redo(),
    canUndo: () => inner.canUndo(),
    canRedo: () => inner.canRedo(),
    free: () => inner.free(),
  };
  return { session: new WasmDiagramSession(raw), geometrySpy };
}

describe("App connector hover anchor preview (spec 0047)", () => {
  setupPointerEventsSupport();

  it("0047-A2: hovering with the connector tool previews nearby and snap anchors without a badge and keeps the geometry cache", async () => {
    const { session, geometrySpy } = spiedRawSession(twoBoxDiagram());
    render(<App openSession={() => session} />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).not.toBe("");
    });
    fireEvent.click(button("Connector"));
    const stage = stubStageRect();

    hoverBoxRightAnchor(stage);
    expect(screen.getByTestId("status-selection").textContent).not.toContain("#1");
    expect(nearAnchors()).toHaveLength(4);
    expect(document.querySelector('[data-snap-anchor="1-right"]')?.getAttribute("r")).toBe("5");
    expect(document.querySelector('[data-near-anchor="1-top"]')?.getAttribute("r")).toBe("3");
    expect(screen.queryByTestId("drag-badge")).toBeNull();

    // Reading geometry across multiple hover moves must not bypass the 0041 cache.
    const geometryCalls = geometrySpy.mock.calls.length;
    pointerMove(stage, 1, clientPointForCell(2, 3));
    pointerMove(stage, 1, clientPointForCell(0, 3));
    pointerMove(stage, 1, clientPointForCell(1, 5));
    expect(geometrySpy.mock.calls.length).toBe(geometryCalls);
  });

  it("0047-A4: clears hover on pointerleave and on Space pan without reviving a stale highlight", async () => {
    const stage = await renderConnectorHoverApp();
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    fireEvent.pointerOut(stage, { relatedTarget: document.body, pointerId: 1 });
    expect(nearAnchors()).toHaveLength(0);

    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    fireEvent.keyDown(window, { key: " " });
    expect(nearAnchors()).toHaveLength(0);
    fireEvent.keyUp(window, { key: " " });
    // Re-enabling hover without moving the pointer must not show the old highlight.
    expect(nearAnchors()).toHaveLength(0);

    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);
  });

  it("0047-A4: clears hover on tool switch, window blur, and middle-button pan start", async () => {
    const stage = await renderConnectorHoverApp();
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    fireEvent.keyDown(window, { key: "v" });
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(nearAnchors()).toHaveLength(0);

    fireEvent.click(button("Connector"));
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(nearAnchors()).toHaveLength(0);

    fireEvent.click(button("Connector"));
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);
    const point = clientPointForCell(1, 10);
    pointerDown(stage, 2, point, 1);
    expect(nearAnchors()).toHaveLength(0);
    pointerUp(stage, 2, point, 1);
  });

  it("0047-A4: clears hover when mutationsLocked becomes true during AI generation", async () => {
    const stage = await renderConnectorHoverApp();
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    let resolvePending: ((response: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolvePending = resolve;
          }),
      ),
    );
    submitAiPrompt("draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expect(nearAnchors()).toHaveLength(0);

    if (resolvePending !== null) {
      (resolvePending as (response: Response) => void)(
        new Response(JSON.stringify({ error: "Cancelled" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Cancelled");
    });
  });

  it("0047-A5 0052-A4: dragging from a hovered snap cell anchors from the previewed anchor, commits once, keeps Connector active, and leaves no stale rings", async () => {
    const stage = await renderConnectorHoverApp();
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    hoverBoxRightAnchor(stage);
    expect(document.querySelector('[data-snap-anchor="1-right"]')).toBeTruthy();

    const start = clientPointForCell(1, 5);
    const end = clientPointForCell(1, 14);
    pointerDown(stage, 1, start);
    pointerMove(stage, 1, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingCreate");
    expect(screen.queryByTestId("drag-badge")?.textContent).toContain("#1 right");

    pointerUp(stage, 1, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    expect(button("Connector").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    expect(nearAnchors()).toHaveLength(0);
    expect(document.querySelector("[data-snap-anchor]")).toBeNull();

    const addCall = performSpy.mock.calls.find(([command]) => command.kind === "add");
    expect(addCall).toBeDefined();
    const added = (addCall?.[0] as { kind: "add"; shape: ShapeInput }).shape;
    expect(added).toMatchObject({
      kind: "connector",
      from: { at: { kind: "reference", shape: 1, anchor: "right" } },
      to: { at: { kind: "reference", shape: 2, anchor: "left" } },
    });
    expect(performSpy.mock.calls.filter(([command]) => command.kind === "add")).toHaveLength(1);

    // The connector creation is one undoable step.
    fireEvent.click(button("Undo"));
    expect(performSpy.mock.calls.filter(([command]) => command.kind === "add")).toHaveLength(1);
    expect(screen.getByTestId("status-selection").textContent).not.toContain("#3");
  });

  it("0050-A6 0050-A7: shows a destination outline with the ghost and explains a return to the origin anchor", async () => {
    const stage = await renderConnectorHoverApp();
    const initial = screen.getByTestId("diagram-output").textContent;
    const perform = vi.spyOn(MonospaceSession.prototype, "perform");
    const start = clientPointForCell(1, 5);
    const target = clientPointForCell(1, 14);

    pointerMove(stage, 1, start);
    expect(nearAnchors()).toHaveLength(4);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(stage.querySelector("[data-snap-target-outline]")).toBeNull();

    pointerDown(stage, 1, start);
    pointerMove(stage, 1, target);
    expect(screen.getByTestId("diagram-output").textContent).not.toBe(initial);
    expect(nearAnchors()).toHaveLength(8);
    expect(stage.querySelector('[data-snap-anchor="2-left"]')).not.toBeNull();
    expect(stage.querySelector('[data-snap-target-outline="2"]')).not.toBeNull();
    expect(stage.querySelectorAll("[data-snap-target-outline]")).toHaveLength(1);

    pointerMove(stage, 1, start);
    expect(screen.getByTestId("drag-badge").textContent).toBe("Same anchor — pick another target");
    expect(screen.getByTestId("drag-badge").className).toContain("is-invalid");
    expect(screen.getByTestId("diagram-output").textContent).toBe(initial);
    expect(stage.querySelector("[data-snap-target-outline]")).toBeNull();
    expect(stage.querySelector("[data-snap-anchor]")).toBeNull();
    expect(nearAnchors()).toHaveLength(4);

    pointerUp(stage, 1, start);
    expect(perform).not.toHaveBeenCalled();
    expect(screen.queryByTestId("drag-badge")).toBeNull();
  });

  it("0047-A6: baselines hold no new entries and use-canvas-pointer stays within the hook budget", () => {
    const architecture = JSON.parse(
      readFileSync(join(process.cwd(), "tools/architecture-baseline.json"), "utf8"),
    ) as {
      complexity: Record<string, number>;
      fanOut: Record<string, number>;
      hooks: Record<string, number>;
      layerViolations: unknown[];
    };
    expect(architecture.complexity).toEqual({});
    expect(architecture.fanOut).toEqual({});
    expect(architecture.hooks).toEqual({});
    expect(architecture.layerViolations).toEqual([]);

    const crap = JSON.parse(
      readFileSync(join(process.cwd(), "tools/crap-baseline.json"), "utf8"),
    ) as {
      ceiling: number;
      functions: Record<string, number>;
    };
    expect(crap.ceiling).toBe(30);
    expect(crap.functions).toEqual({});

    const source = readFileSync(join(process.cwd(), "src/canvas/use-canvas-pointer.ts"), "utf8");
    const hookCalls = source.match(/\buse(?:State|Ref|Reducer|Effect|Callback|Memo)\s*\(/gu) ?? [];
    expect(hookCalls.length).toBeLessThanOrEqual(12);
  });

  it("0047-A4: switching away and back without moving does not revive hover", async () => {
    const stage = await renderConnectorHoverApp();
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    fireEvent.keyDown(window, { key: "v" });
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(nearAnchors()).toHaveLength(0);

    fireEvent.click(button("Connector"));
    expect(nearAnchors()).toHaveLength(0);

    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);
  });

  it("0047-A4: zooming while hovering clears hover until the pointer moves again", async () => {
    const stage = await renderConnectorHoverApp();
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    fireEvent.click(button("Zoom in"));
    expect(nearAnchors()).toHaveLength(0);

    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);
  });

  it("0047-A4: pointerdown clears hover and cancelling the press leaves no rings", async () => {
    const stage = await renderConnectorHoverApp();
    hoverBoxRightAnchor(stage);
    expect(nearAnchors()).toHaveLength(4);

    const start = clientPointForCell(1, 5);
    pointerDown(stage, 1, start);
    expect(nearAnchors()).toHaveLength(0);

    pointerUp(stage, 1, start);
    expect(nearAnchors()).toHaveLength(0);
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
  });
});
