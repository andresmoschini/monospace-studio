import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CameraControls } from "./CameraControls.tsx";

afterEach(() => {
  cleanup();
});

describe("CameraControls", () => {
  it("0042-A4 0049-A4: composes zoom, reset, Center view, and Grid & Rulers controls", () => {
    const onZoomOut = vi.fn();
    const onResetZoom = vi.fn();
    const onZoomIn = vi.fn();
    const onCenterView = vi.fn();
    const onToggleGrid = vi.fn();

    const { rerender } = render(
      <CameraControls
        zoomPercent={115}
        canZoomOut={true}
        canZoomIn={true}
        onZoomOut={onZoomOut}
        onResetZoom={onResetZoom}
        onZoomIn={onZoomIn}
        onCenterView={onCenterView}
        showGrid={true}
        onToggleGrid={onToggleGrid}
      />,
    );

    const zoomOut = screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" });
    const reset = screen.getByRole<HTMLButtonElement>("button", { name: "Reset zoom (115%)" });
    const zoomIn = screen.getByRole<HTMLButtonElement>("button", { name: "Zoom in" });
    const center = screen.getByRole<HTMLButtonElement>("button", { name: /Center view/i });
    const grid = screen.getByRole<HTMLButtonElement>("button", { name: /Grid & Rulers/i });

    expect(zoomOut.querySelector('svg[data-icon="zoom-out"]')).not.toBeNull();
    expect(reset.textContent).toBe("115%");
    expect(zoomIn.querySelector('svg[data-icon="zoom-in"]')).not.toBeNull();
    expect(center.querySelector('svg[data-icon="center"]')).not.toBeNull();
    expect(grid.querySelector('svg[data-icon="grid"]')).not.toBeNull();
    expect(grid.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(zoomOut);
    fireEvent.click(reset);
    fireEvent.click(zoomIn);
    fireEvent.click(center);
    fireEvent.click(grid);

    expect(onZoomOut).toHaveBeenCalledTimes(1);
    expect(onResetZoom).toHaveBeenCalledTimes(1);
    expect(onZoomIn).toHaveBeenCalledTimes(1);
    expect(onCenterView).toHaveBeenCalledTimes(1);
    expect(onToggleGrid).toHaveBeenCalledTimes(1);

    rerender(
      <CameraControls
        zoomPercent={75}
        canZoomOut={false}
        canZoomIn={true}
        onZoomOut={onZoomOut}
        onResetZoom={onResetZoom}
        onZoomIn={onZoomIn}
        onCenterView={onCenterView}
        showGrid={false}
        onToggleGrid={onToggleGrid}
      />,
    );

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" }).disabled).toBe(true);
    expect(
      screen
        .getByRole<HTMLButtonElement>("button", { name: /Grid & Rulers/i })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });
});
