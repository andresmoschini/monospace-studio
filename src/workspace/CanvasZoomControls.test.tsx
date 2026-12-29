import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ZOOM_INDEX, ZOOM_LEVELS } from "../config.ts";
import { CanvasZoomControls } from "./CanvasZoomControls.tsx";

afterEach(() => {
  cleanup();
});

describe("CanvasZoomControls", () => {
  it("0042-A4: exposes 8 discrete ZOOM_LEVELS starting at 100% (index 2)", () => {
    expect(ZOOM_LEVELS).toEqual([75, 85, 100, 115, 125, 150, 175, 200]);
    expect(DEFAULT_ZOOM_INDEX).toBe(2);
    expect(ZOOM_LEVELS[DEFAULT_ZOOM_INDEX]).toBe(100);
  });

  it("0042-A4: renders zoom out, reset percentage, zoom in, and Center view actions", () => {
    const onZoomOut = vi.fn();
    const onResetZoom = vi.fn();
    const onZoomIn = vi.fn();
    const onCenterView = vi.fn();

    render(
      <CanvasZoomControls
        zoomPercent={115}
        canZoomOut={true}
        canZoomIn={true}
        onZoomOut={onZoomOut}
        onResetZoom={onResetZoom}
        onZoomIn={onZoomIn}
        onCenterView={onCenterView}
      />,
    );

    const zoomOut = screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" });
    const reset = screen.getByRole<HTMLButtonElement>("button", { name: "Reset zoom (115%)" });
    const zoomIn = screen.getByRole<HTMLButtonElement>("button", { name: "Zoom in" });
    const center = screen.getByRole<HTMLButtonElement>("button", { name: /Center view/i });

    expect(zoomOut.disabled).toBe(false);
    expect(reset.disabled).toBe(false);
    expect(reset.textContent).toBe("115%");
    expect(zoomIn.disabled).toBe(false);
    expect(center.disabled).toBe(false);

    fireEvent.click(zoomOut);
    fireEvent.click(reset);
    fireEvent.click(zoomIn);
    fireEvent.click(center);

    expect(onZoomOut).toHaveBeenCalledTimes(1);
    expect(onResetZoom).toHaveBeenCalledTimes(1);
    expect(onZoomIn).toHaveBeenCalledTimes(1);
    expect(onCenterView).toHaveBeenCalledTimes(1);
  });

  it("0042-A4: disables Zoom out at minimum zoom and Zoom in at maximum zoom while keeping reset and Center view active", () => {
    const { rerender } = render(
      <CanvasZoomControls
        zoomPercent={75}
        canZoomOut={false}
        canZoomIn={true}
        onZoomOut={vi.fn()}
        onResetZoom={vi.fn()}
        onZoomIn={vi.fn()}
        onCenterView={vi.fn()}
      />,
    );

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom in" }).disabled).toBe(false);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Reset zoom (75%)" }).disabled,
    ).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Center view/i }).disabled).toBe(
      false,
    );

    rerender(
      <CanvasZoomControls
        zoomPercent={200}
        canZoomOut={true}
        canZoomIn={false}
        onZoomOut={vi.fn()}
        onResetZoom={vi.fn()}
        onZoomIn={vi.fn()}
        onCenterView={vi.fn()}
      />,
    );

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" }).disabled).toBe(
      false,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom in" }).disabled).toBe(true);
  });
});
