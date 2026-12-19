import type { CSSProperties, RefObject } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WindowRect } from "../session/diagram-session.ts";
import { CanvasViewport } from "./CanvasViewport.tsx";

function refObject<T extends HTMLElement>(): RefObject<T | null> {
  return { current: null };
}

interface RenderViewportOptions {
  pictureText?: string;
  owners?: (number | null)[][];
  selectedShapeId?: number | null;
  renderedWindow?: WindowRect;
}

function viewportElement(
  onCellPress: (cell: { row: number; column: number }) => void,
  options: RenderViewportOptions = {},
) {
  return (
    <CanvasViewport
      viewportRef={refObject<HTMLElement>()}
      probeRef={refObject<HTMLDivElement>()}
      rulerXRef={refObject<HTMLDivElement>()}
      rulerYRef={refObject<HTMLDivElement>()}
      showGrid={true}
      canvasStyle={{ "--zoom": "1" } as CSSProperties}
      error={null}
      pictureText={options.pictureText ?? "diagram"}
      owners={options.owners ?? []}
      selectedShapeId={options.selectedShapeId ?? null}
      renderedWindow={options.renderedWindow ?? { x: 10, y: 20, width: 5, height: 4 }}
      originX={10}
      originY={20}
      contentMinX={0}
      contentMinY={0}
      scrollableSizePx={{ width: 500, height: 400 }}
      rulerWidth={64}
      charWidth={10}
      lineHeight={20}
      columnRuler={{ labels: "", ticks: "" }}
      rowRuler={""}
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

function stubPreGeometry(): HTMLElement {
  const pre = screen.getByTestId("diagram-output");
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
  Object.defineProperty(pre, "getBoundingClientRect", { configurable: true, value: () => rect });
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    paddingLeft: "14px",
    paddingTop: "12px",
  } as CSSStyleDeclaration);
  return pre;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CanvasViewport cell press", () => {
  it("reports the absolute pressed cell through the pure conversion", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress);
    const pre = stubPreGeometry();

    // Content box starts at (114, 112) after the 14px/12px padding; the
    // click at (119, 122) is the center of local cell (0, 0).
    fireEvent.click(pre, { clientX: 119, clientY: 122 });

    expect(onCellPress).toHaveBeenCalledTimes(1);
    expect(onCellPress).toHaveBeenCalledWith({ row: 20, column: 10 });
  });

  it("does not call onCellPress for clicks outside the window or before the content", () => {
    const onCellPress = vi.fn();
    renderViewport(onCellPress);
    const pre = stubPreGeometry();

    // Past the right edge of the 5-cell window.
    fireEvent.click(pre, { clientX: 200, clientY: 122 });
    expect(onCellPress).not.toHaveBeenCalled();

    // On the left padding, before the content box starts.
    fireEvent.click(pre, { clientX: 105, clientY: 122 });
    expect(onCellPress).not.toHaveBeenCalled();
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
    const pre = stubPreGeometry();
    const mark = pre.querySelector("mark.diagram-selection");
    if (mark === null) {
      throw new Error("selection mark not found");
    }

    fireEvent.click(mark, { clientX: 119, clientY: 122 });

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
    const pre = stubPreGeometry();

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    fireEvent.mouseMove(pre, { clientX: 129, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
  });

  it("0017-A2: hovering an unowned cell or outside the grid removes has-clickable-cell", () => {
    renderViewport(vi.fn(), {
      pictureText: "AB...",
      owners: OWNERS,
      selectedShapeId: null,
    });
    const pre = stubPreGeometry();

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    fireEvent.mouseMove(pre, { clientX: 139, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
    fireEvent.mouseMove(pre, { clientX: 200, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);
  });

  it("0017-A3: leaving the pre removes has-clickable-cell", () => {
    renderViewport(vi.fn(), {
      pictureText: "AB...",
      owners: OWNERS,
      selectedShapeId: null,
    });
    const pre = stubPreGeometry();

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    fireEvent.mouseLeave(pre);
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
    const pre = stubPreGeometry();

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);

    result.rerender(
      viewportElement(onCellPress, {
        pictureText: "A....",
        owners: ownersB,
        renderedWindow: windowA,
      }),
    );
    expect(pre.classList.contains("has-clickable-cell")).toBe(false);

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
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
    const pre = stubPreGeometry();
    const before = pre.textContent;
    const marksBefore = pre.querySelectorAll("mark.diagram-selection").length;

    fireEvent.mouseMove(pre, { clientX: 119, clientY: 122 });
    expect(pre.classList.contains("has-clickable-cell")).toBe(true);
    expect(onCellPress).not.toHaveBeenCalled();
    expect(pre.textContent).toBe(before);
    expect(pre.querySelectorAll("mark.diagram-selection").length).toBe(marksBefore);

    fireEvent.mouseLeave(pre);
    expect(onCellPress).not.toHaveBeenCalled();
    expect(pre.textContent).toBe(before);
    expect(pre.querySelectorAll("mark.diagram-selection").length).toBe(marksBefore);
  });
});
