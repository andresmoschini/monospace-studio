import type { CSSProperties, RefObject } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pos, WindowRect } from "../session/diagram-session.ts";
import { screenToCell } from "./camera.ts";
import { CanvasViewport } from "./CanvasViewport.tsx";

function refObject<T extends HTMLElement>(): RefObject<T | null> {
  return { current: null };
}

interface RenderViewportOptions {
  pictureText?: string | null;
  owners?: (number | null)[][];
  selectedShapeId?: number | null;
  renderedWindow?: WindowRect | null;
  offsetPx?: { x: number; y: number };
  panX?: number;
  panY?: number;
  showGrid?: boolean;
  isPanning?: boolean;
  isSpacePressed?: boolean;
  consumeSuppressedClick?: (clientX: number, clientY: number) => boolean;
}

function viewportElement(
  onCellPress: (cell: { row: number; column: number }) => void,
  options: RenderViewportOptions = {},
) {
  const renderedWindow =
    options.renderedWindow !== undefined
      ? options.renderedWindow
      : { x: 10, y: 20, width: 5, height: 4 };
  const offsetPx = options.offsetPx ?? { x: 0, y: 0 };
  const originX = renderedWindow?.x ?? 0;
  const originY = renderedWindow?.y ?? 0;
  const panX = options.panX ?? offsetPx.x - originX * 10;
  const panY = options.panY ?? offsetPx.y - originY * 20;
  const stageRef = refObject<HTMLDivElement>();

  const projectClientPoint = (clientX: number, clientY: number): Pos | null => {
    const stage = stageRef.current;
    if (stage === null) {
      return null;
    }
    const rect = stage.getBoundingClientRect();
    return screenToCell(
      { x: clientX - rect.left, y: clientY - rect.top },
      { panX, panY, zoomIndex: 2 },
      { charWidth: 10, lineHeight: 20 },
    );
  };

  return (
    <CanvasViewport
      viewportRef={refObject<HTMLElement>()}
      stageRef={stageRef}
      probeRef={refObject<HTMLDivElement>()}
      showGrid={options.showGrid ?? true}
      canvasStyle={{ "--zoom": "1" } as CSSProperties}
      gridBackgroundStyle={{ backgroundSize: "10px 20px", backgroundPosition: "0px 0px" }}
      error={null}
      pictureText={options.pictureText !== undefined ? options.pictureText : "diagram"}
      owners={options.owners ?? []}
      selectedShapeId={options.selectedShapeId ?? null}
      renderedWindow={renderedWindow}
      originX={originX}
      originY={originY}
      offsetPx={offsetPx}
      rulerWidth={64}
      columnRuler={{ labels: "10", ticks: "|...." }}
      rowRuler={"20 -"}
      isPanning={options.isPanning ?? false}
      isSpacePressed={options.isSpacePressed ?? false}
      projectClientPoint={projectClientPoint}
      consumeSuppressedClick={options.consumeSuppressedClick ?? (() => false)}
      onPointerDown={vi.fn()}
      onPointerMove={vi.fn()}
      onPointerUp={vi.fn()}
      onPointerCancel={vi.fn()}
      onCellPress={onCellPress}
    />
  );
}

function renderViewport(
  onCellPress: (cell: { row: number; column: number }) => void,
  options: RenderViewportOptions = {},
): ReturnType<typeof render> {
  return render(viewportElement(onCellPress, options));
}

function stubStageGeometry(): HTMLElement {
  const stage = screen.getByTestId("diagram-stage");
  const rect = {
    x: 100,
    y: 100,
    left: 100,
    top: 100,
    width: 200,
    height: 160,
    right: 300,
    bottom: 260,
    toJSON: () => ({}),
  } as unknown as DOMRect;
  Object.defineProperty(stage, "getBoundingClientRect", { configurable: true, value: () => rect });
  return stage;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CanvasViewport cell press and fixed-stage projection", () => {
  it("0010-A5 0042-A2: projects clicks against the fixed stage rect regardless of translate3d on pre", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress, { offsetPx: { x: -4, y: -6 } });
    const stage = stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");

    expect(pre.style.transform).toMatch(/^translate3d\(-4px, -6px, 0(?:px)?\)$/);

    // With offsetPx (-4, -6) and window origin (10, 20), cell (10, 20) starts at stage (-4, -6),
    // so stage (0, 0) (client 100, 100) still lies inside cell (10, 20), and stage (7, 15) lies
    // inside cell (11, 21).
    fireEvent.click(stage, { clientX: 101, clientY: 101 });
    expect(onCellPress).toHaveBeenCalledWith({ row: 20, column: 10 });

    fireEvent.click(stage, { clientX: 107, clientY: 115 });
    expect(onCellPress).toHaveBeenCalledWith({ row: 21, column: 11 });
  });

  it("0042-A2: ignores clicks outside the rendered window and suppresses handled pointer clicks", () => {
    const onCellPress = vi.fn();
    const consumeSuppressedClick = vi.fn(() => false);
    renderViewport(onCellPress, { consumeSuppressedClick });
    const stage = stubStageGeometry();

    // Past the right edge of the 5-cell window (5 * 10 = 50px).
    fireEvent.click(stage, { clientX: 200, clientY: 110 });
    expect(onCellPress).not.toHaveBeenCalled();

    // Before the left edge of the stage.
    fireEvent.click(stage, { clientX: 90, clientY: 110 });
    expect(onCellPress).not.toHaveBeenCalled();

    consumeSuppressedClick.mockReturnValueOnce(true);
    fireEvent.click(stage, { clientX: 105, clientY: 110 });
    expect(onCellPress).not.toHaveBeenCalled();
  });

  it("0042-A3: renders synchronized rulers, dot grid background, and pan cursor classes", () => {
    const { container, rerender } = renderViewport(vi.fn(), {
      offsetPx: { x: -3, y: -7 },
      isSpacePressed: true,
    });

    const main = screen.getByRole("main", { name: "Diagram canvas" });
    expect(main.tabIndex).toBe(0);
    expect(main.classList.contains("is-space-pan")).toBe(true);
    expect(container.querySelector(".ruler-corner")?.textContent).toBe("10,20");
    expect((container.querySelector(".ruler-x-slice") as HTMLElement).style.transform).toMatch(
      /^translate3d\(-3px, 0(?:px)?, 0(?:px)?\)$/,
    );
    expect((container.querySelector(".ruler-y-slice") as HTMLElement).style.transform).toMatch(
      /^translate3d\(0(?:px)?, -7px, 0(?:px)?\)$/,
    );
    const stage = screen.getByTestId("diagram-stage");
    expect(stage.classList.contains("has-grid")).toBe(true);
    expect(stage.style.backgroundSize).toBe("10px 20px");
    const grid = container.querySelector(".canvas-grid");
    expect(grid?.classList.contains("show-rulers")).toBe(true);
    expect(grid?.classList.contains("hide-rulers")).toBe(false);

    rerender(viewportElement(vi.fn(), { showGrid: false, isPanning: true }));
    expect(main.classList.contains("is-panning")).toBe(true);
    expect(container.querySelector(".ruler-corner")).toBeNull();
    expect(stage.classList.contains("has-grid")).toBe(false);
    expect(grid?.classList.contains("hide-rulers")).toBe(true);
    expect(grid?.classList.contains("show-rulers")).toBe(false);

    rerender(viewportElement(vi.fn(), { showGrid: true, pictureText: null, renderedWindow: null }));
    expect(container.querySelector(".ruler-corner")).toBeNull();
    expect(grid?.classList.contains("hide-rulers")).toBe(true);
    expect(grid?.classList.contains("show-rulers")).toBe(false);
  });
});

describe("CanvasViewport selection highlight", () => {
  it("0016-A1 0016-A5: renders marks without changing textContent and no marks without selection", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress, {
      pictureText: "AB..\nCD..",
      owners: [
        [1, 1, null, null],
        [1, 1, null, null],
      ],
      selectedShapeId: 1,
    });
    const pre = screen.getByTestId("diagram-output");
    expect(pre.textContent).toBe("AB..\nCD..");
    const marks = pre.querySelectorAll("mark.diagram-selection");
    expect(Array.from(marks, (mark) => mark.textContent)).toEqual(["AB", "CD"]);

    cleanup();
    renderViewport(onCellPress, {
      pictureText: "AB..\nCD..",
      owners: [
        [1, 1, null, null],
        [1, 1, null, null],
      ],
      selectedShapeId: null,
    });
    const unselected = screen.getByTestId("diagram-output");
    expect(unselected.querySelectorAll("mark.diagram-selection")).toHaveLength(0);
    expect(unselected.textContent).toBe("AB..\nCD..");
  });

  it("0016-A5: clicking inside a mark still dispatches the exact cell", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress, {
      pictureText: "AB..\nCD..",
      owners: [
        [1, 1, null, null],
        [1, 1, null, null],
      ],
      selectedShapeId: 1,
    });
    stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");
    const mark = pre.querySelector("mark.diagram-selection");
    if (mark === null) {
      throw new Error("selection mark not found");
    }

    fireEvent.click(mark, { clientX: 105, clientY: 110 });

    expect(onCellPress).toHaveBeenCalledTimes(1);
    expect(onCellPress).toHaveBeenCalledWith({ row: 20, column: 10 });
  });
});

describe("CanvasViewport pointer cursor", () => {
  const OWNERS: (number | null)[][] = [
    [1, 2, null, null, null],
    [1, 2, null, null, null],
  ];

  it("0017-A1: hovering owned cells applies has-clickable-cell for selected or unselected shapes", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress, {
      pictureText: "AB...",
      owners: OWNERS,
      selectedShapeId: null,
    });
    const stage = stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    fireEvent.mouseMove(stage, { clientX: 115, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
  });

  it("0017-A2: hovering an unowned cell or outside the grid removes has-clickable-cell", () => {
    renderViewport(vi.fn(), {
      pictureText: "AB...",
      owners: OWNERS,
      selectedShapeId: null,
    });
    const stage = stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    fireEvent.mouseMove(stage, { clientX: 125, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    fireEvent.mouseMove(stage, { clientX: 200, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
  });

  it("0017-A3: leaving the stage removes has-clickable-cell", () => {
    renderViewport(vi.fn(), {
      pictureText: "AB...",
      owners: OWNERS,
      selectedShapeId: null,
    });
    const stage = stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    fireEvent.mouseLeave(stage);
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
  });

  it("0017-A4: changing owners or the rendered window clears the hover class until the next move", () => {
    const onCellPress = vi.fn();
    const ownersA: (number | null)[][] = [[1, null, null, null, null]];
    const ownersB: (number | null)[][] = [[1, null, null, null, null]];
    const windowA: WindowRect = { x: 10, y: 20, width: 5, height: 4 };
    const windowB: WindowRect = { x: 10, y: 20, width: 5, height: 4 };
    const result = renderViewport(onCellPress, {
      pictureText: "A....",
      owners: ownersA,
      renderedWindow: windowA,
    });
    const stage = stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    result.rerender(
      viewportElement(onCellPress, {
        pictureText: "A....",
        owners: ownersB,
        renderedWindow: windowA,
      }),
    );
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    result.rerender(
      viewportElement(onCellPress, {
        pictureText: "A....",
        owners: ownersB,
        renderedWindow: windowB,
      }),
    );
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
  });

  it("0017-A5: hovering never clicks, changes the text or disturbs the selection mark", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress, {
      pictureText: "AB...",
      owners: OWNERS,
      selectedShapeId: 1,
    });
    const stage = stubStageGeometry();
    const pre = screen.getByTestId("diagram-output");
    const before = pre.textContent;
    const marksBefore = pre.querySelectorAll("mark.diagram-selection").length;

    fireEvent.mouseMove(stage, { clientX: 105, clientY: 110 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    expect(onCellPress).not.toHaveBeenCalled();
    expect(pre.textContent).toBe(before);
    expect(pre.querySelectorAll("mark.diagram-selection").length).toBe(marksBefore);

    fireEvent.mouseLeave(stage);
    expect(onCellPress).not.toHaveBeenCalled();
    expect(pre.textContent).toBe(before);
    expect(pre.querySelectorAll("mark.diagram-selection").length).toBe(marksBefore);
  });
});
