import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Description,
  PictureGeometry,
  ShapeGeometry,
  WindowRect,
} from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { createPointerEvent, setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import {
  clickDiagramCell,
  clientPointForCell,
  stubStageRect,
} from "./test/support/stage-hit-test.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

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

function lineDiagram(): Description {
  return {
    next_id: 2,
    shapes: [
      {
        kind: "line",
        id: 1,
        at: { x: 5, y: 5 },
        len: 5,
        orientation: "horizontal",
        stroke: "light",
      },
    ],
  };
}

function unitLineDiagram(): Description {
  return {
    next_id: 2,
    shapes: [
      {
        kind: "line",
        id: 1,
        at: { x: 5, y: 5 },
        len: 1,
        orientation: "horizontal",
        stroke: "light",
      },
    ],
  };
}

function attachedConnectorsDiagram(): Description {
  const anchors = ["top", "right", "bottom", "left"] as const;
  const connectors: Description["shapes"] = anchors.map((anchor, index) => ({
    kind: "connector",
    id: 2 + index,
    from: { at: { kind: "reference", shape: 1, anchor }, terminal: { kind: "arm" } },
    to: {
      at: { kind: "point", x: 25, y: 5 + index },
      leaving: "left",
      terminal: { kind: "arm" },
    },
    stroke: "light",
  }));
  return {
    next_id: 6,
    shapes: [
      {
        kind: "line",
        id: 1,
        at: { x: 5, y: 5 },
        len: 5,
        orientation: "horizontal",
        stroke: "light",
      },
      ...connectors,
    ],
  };
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

interface Point {
  clientX: number;
  clientY: number;
}

function down(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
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

function move(stage: HTMLElement, pointerId: number, point: Point): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointermove", {
        pointerId,
        button: 0,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function up(stage: HTMLElement, pointerId: number, point: Point, buttonValue = 0): void {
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

function connectorAnchorCells(
  geometry: PictureGeometry,
): Record<number, { x: number; y: number } | null> {
  const cells: Record<number, { x: number; y: number } | null> = {};
  for (const shape of geometry.all()) {
    if (shape.kind === "connector" && shape.from !== null) {
      cells[shape.id] =
        shape.from.anchorCell === null
          ? null
          : { x: shape.from.anchorCell.x, y: shape.from.anchorCell.y };
    }
  }
  return cells;
}

function fakeInvalidLineSession(): FakeSession {
  const geometry: readonly ShapeGeometry[] = [
    {
      id: 1,
      kind: "line",
      bounds: { x: 5, y: 5, width: 5, height: 1 },
      orientation: "horizontal",
      anchors: [] as never,
    },
  ];
  const blankText = (window: WindowRect): string =>
    Array.from({ length: window.height }, () => " ".repeat(window.width)).join("\n");
  return new FakeSession({
    description: lineDiagram(),
    footprint: { min: { x: 5, y: 5 }, max: { x: 9, y: 5 } },
    geometry,
    renderText: blankText,
    owners: (window) =>
      Array.from({ length: window.height }, (_row, rowIndex) =>
        Array.from({ length: window.width }, (_column, columnIndex) => {
          const x = window.x + columnIndex;
          const y = window.y + rowIndex;
          return y === 5 && x >= 5 && x <= 9 ? 1 : null;
        }),
      ),
    onPreview: () => ({ kind: "invalid", reason: "cannot rotate there" }),
    onPerform: () => ({ kind: "applied", affected: 1 }),
  });
}

describe("App line endpoint auto-orientation (spec 0048)", () => {
  setupPointerEventsSupport();

  it("0048-A3: previews cross-axis rotation with a len N badge, commits once, and reverts in one Undo/Redo step", async () => {
    const session = openWasmSession(lineDiagram());
    render(<App openSession={() => session} />);
    await waitFor(() => {
      expect(pictureText()).not.toBe("");
    });
    clickDiagramCell(5, 7);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    performSpy.mockClear();

    const start = clientPointForCell(5, 9);
    const end = clientPointForCell(10, 5);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingResize");
    expect(screen.getByTestId("drag-badge").textContent).toBe("len 6");
    const previewed = pictureText();
    expect(previewed).not.toBe(before);

    up(stage, 1, end);
    expect(performSpy).toHaveBeenCalledTimes(1);
    expect(performSpy.mock.calls[0]?.[0]).toEqual({
      kind: "batch",
      commands: [
        { kind: "rotateLine", id: 1 },
        { kind: "resize", id: 1, by: { dx: 0, dy: 1 } },
      ],
    });
    expect(session.describe().shapes[0]).toMatchObject({
      kind: "line",
      id: 1,
      at: { x: 5, y: 5 },
      len: 6,
      orientation: "vertical",
    });
    expect(pictureText()).toBe(previewed);

    // The synthetic click after a line endpoint drag is suppressed.
    fireEvent.click(stage, end);
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(button("Undo"));
    expect(session.describe().shapes[0]).toMatchObject({
      at: { x: 5, y: 5 },
      len: 5,
      orientation: "horizontal",
    });
    expect(pictureText()).toBe(before);
    fireEvent.click(button("Redo"));
    expect(session.describe().shapes[0]).toMatchObject({
      at: { x: 5, y: 5 },
      len: 6,
      orientation: "vertical",
    });
    expect(pictureText()).toBe(previewed);
  });

  it("0048-A4: flips a line past its pivot and extends a len 1 line in all four directions", async () => {
    const session = openWasmSession(lineDiagram());
    render(<App openSession={() => session} />);
    await waitFor(() => {
      expect(pictureText()).not.toBe("");
    });
    clickDiagramCell(5, 7);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const start = clientPointForCell(5, 9);
    const end = clientPointForCell(5, 3);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").textContent).toBe("len 3");
    up(stage, 1, end);
    expect(session.describe().shapes[0]).toMatchObject({
      at: { x: 3, y: 5 },
      len: 3,
      orientation: "horizontal",
    });
    fireEvent.click(button("Undo"));
    expect(session.describe().shapes[0]).toMatchObject({
      at: { x: 5, y: 5 },
      len: 5,
      orientation: "horizontal",
    });
    cleanup();

    const unitSession = openWasmSession(unitLineDiagram());
    render(<App openSession={() => unitSession} />);
    await waitFor(() => {
      expect(pictureText()).not.toBe("");
    });
    clickDiagramCell(5, 5);
    expect(selectedText()).toBe("Selected shape: 1");
    const unitStage = stubStageRect();
    const directions = [
      { row: 5, column: 9, at: { x: 5, y: 5 }, orientation: "horizontal" },
      { row: 5, column: 1, at: { x: 1, y: 5 }, orientation: "horizontal" },
      { row: 9, column: 5, at: { x: 5, y: 5 }, orientation: "vertical" },
      { row: 1, column: 5, at: { x: 5, y: 1 }, orientation: "vertical" },
    ];
    let pointerId = 1;
    for (const direction of directions) {
      const from = clientPointForCell(5, 5);
      const to = clientPointForCell(direction.row, direction.column);
      down(unitStage, pointerId, from);
      move(unitStage, pointerId, to);
      expect(screen.getByTestId("drag-badge").textContent).toBe("len 5");
      up(unitStage, pointerId, to);
      expect(unitSession.describe().shapes[0]).toMatchObject({
        at: direction.at,
        len: 5,
        orientation: direction.orientation,
      });
      fireEvent.click(button("Undo"));
      expect(unitSession.describe().shapes[0]).toMatchObject({
        at: { x: 5, y: 5 },
        len: 1,
        orientation: "horizontal",
      });
      pointerId += 1;
    }
  });

  it("0048-A5: preserves line id and connectors on all anchors and updates anchor cells in one Undo step", async () => {
    const session = openWasmSession(attachedConnectorsDiagram());
    render(<App openSession={() => session} />);
    await waitFor(() => {
      expect(pictureText()).not.toBe("");
    });
    // Cell (5, 6) is owned by the line while the connectors cross nearby cells.
    clickDiagramCell(5, 6);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const beforeAnchors = {
      2: { x: 7, y: 5 },
      3: { x: 9, y: 5 },
      4: { x: 7, y: 5 },
      5: { x: 5, y: 5 },
    };
    expect(connectorAnchorCells(session.geometry())).toEqual(beforeAnchors);

    const start = clientPointForCell(5, 9);
    const end = clientPointForCell(9, 5);
    down(stage, 1, start);
    move(stage, 1, end);
    expect(screen.getByTestId("drag-badge").textContent).toBe("len 5");
    up(stage, 1, end);

    const description = session.describe();
    expect(description.shapes.find((shape) => shape.id === 1)).toMatchObject({
      kind: "line",
      id: 1,
      at: { x: 5, y: 5 },
      len: 5,
      orientation: "vertical",
    });
    const anchors = ["top", "right", "bottom", "left"];
    for (const [index, anchor] of anchors.entries()) {
      const connector = description.shapes.find((shape) => shape.id === 2 + index);
      expect(connector).toMatchObject({
        kind: "connector",
        id: 2 + index,
        from: { at: { kind: "reference", shape: 1, anchor } },
      });
    }
    expect(connectorAnchorCells(session.geometry())).toEqual({
      2: { x: 5, y: 5 },
      3: { x: 5, y: 7 },
      4: { x: 5, y: 9 },
      5: { x: 5, y: 7 },
    });

    fireEvent.click(button("Undo"));
    expect(session.describe().shapes.find((shape) => shape.id === 1)).toMatchObject({
      at: { x: 5, y: 5 },
      len: 5,
      orientation: "horizontal",
    });
    expect(connectorAnchorCells(session.geometry())).toEqual(beforeAnchors);
  });

  it("0048-A5: marks the badge invalid and emits zero perform calls for an invalid preview", () => {
    const fake = fakeInvalidLineSession();
    render(<App openSession={() => fake} />);
    clickDiagramCell(5, 7);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(5, 9);
    const end = clientPointForCell(9, 5);
    down(stage, 1, start);
    move(stage, 1, end);
    const badge = screen.getByTestId("drag-badge");
    expect(badge.className).toContain("is-invalid");
    expect(badge.textContent).toBe("len 5");
    expect(pictureText()).toBe(before);
    up(stage, 1, end);
    expect(fake.commands).toHaveLength(0);
    expect(fake.previewCalls.length).toBeGreaterThan(0);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
  });

  it("0048-A5: Escape, blur, right-click, contextmenu, and mutationsLocked keep working for line endpoint drags", async () => {
    render(<App openSession={() => openWasmSession(lineDiagram())} />);
    await waitFor(() => {
      expect(pictureText()).not.toBe("");
    });
    clickDiagramCell(5, 7);
    expect(selectedText()).toBe("Selected shape: 1");
    const stage = stubStageRect();
    const before = pictureText();
    const start = clientPointForCell(5, 9);
    const end = clientPointForCell(10, 5);

    // Escape cancels.
    down(stage, 1, start);
    move(stage, 1, end);
    expect(pictureText()).not.toBe(before);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(pictureText()).toBe(before);
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    expect(button("Undo").disabled).toBe(true);
    up(stage, 1, end);

    // Window blur cancels.
    down(stage, 2, start);
    move(stage, 2, end);
    expect(pictureText()).not.toBe(before);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
    up(stage, 2, end);

    // Right-button pointerdown during a drag cancels.
    down(stage, 3, start);
    move(stage, 3, end);
    down(stage, 3, end, 2);
    expect(pictureText()).toBe(before);
    expect(button("Undo").disabled).toBe(true);
    up(stage, 3, end);

    // contextmenu during a drag is prevented and cancels.
    down(stage, 4, start);
    move(stage, 4, end);
    const contextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => {
      stage.dispatchEvent(contextMenu);
    });
    expect(contextMenu.defaultPrevented).toBe(true);
    expect(pictureText()).toBe(before);
    up(stage, 4, end);

    // mutationsLocked prevents starting a line endpoint drag.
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
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw again" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    performSpy.mockClear();
    down(stage, 5, start);
    move(stage, 5, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    expect(screen.queryByTestId("drag-badge")).toBeNull();
    up(stage, 5, end);
    expect(performSpy).not.toHaveBeenCalled();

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

  it("0048-A6: baselines hold no new entries", () => {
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
  });
});
