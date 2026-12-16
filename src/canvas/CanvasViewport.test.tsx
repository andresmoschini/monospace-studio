import type { CSSProperties, RefObject } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasViewport } from "./CanvasViewport.tsx";

function refObject<T extends HTMLElement>(): RefObject<T | null> {
  return { current: null };
}

function renderViewport(onCellPress: (cell: { row: number; column: number }) => void): void {
  render(
    <CanvasViewport
      viewportRef={refObject<HTMLElement>()}
      probeRef={refObject<HTMLDivElement>()}
      rulerXRef={refObject<HTMLDivElement>()}
      rulerYRef={refObject<HTMLDivElement>()}
      showGrid={true}
      canvasStyle={{ "--zoom": "1" } as CSSProperties}
      error={null}
      pictureText={"diagram"}
      renderedWindow={{ x: 10, y: 20, width: 5, height: 4 }}
      originX={10}
      originY={20}
      scrollableSizePx={{ width: 500, height: 400 }}
      rulerWidth={64}
      charWidth={10}
      lineHeight={20}
      columnRuler={{ labels: "", ticks: "" }}
      rowRuler={""}
      onCellPress={onCellPress}
    />,
  );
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
