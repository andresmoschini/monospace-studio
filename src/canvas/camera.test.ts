import { describe, expect, it } from "vitest";
import {
  DEFAULT_CAMERA_ZOOM_INDEX,
  DEFAULT_CAMERA_ZOOM_LEVELS,
  I16_MAX,
  I16_MIN,
  U16_MAX,
  cameraForAiCandidate,
  cellToScreen,
  centerCameraOnFootprint,
  clampCameraPan,
  clampZoomIndex,
  classifyPointerPanStart,
  columnRulerTicks,
  ensureBoundsVisible,
  exceedsPanThreshold,
  footprintIntersectsStage,
  gridBackgroundStyleForCamera,
  rowRulerDigitsForWindow,
  rowRulerTicks,
  screenToCell,
  stepZoomIndex,
  synchronizedRulersForWindow,
  wheelPanDelta,
  wheelZoomDelta,
  windowRectForCamera,
  zoomCameraAtPoint,
  zoomPercentForIndex,
  zoomScaleForIndex,
} from "./camera.ts";
import type { Camera, StageSize } from "./camera.ts";
import type { CellMetrics } from "./geometry.ts";

const METRICS: CellMetrics = { charWidth: 10, lineHeight: 20 };
const STAGE: StageSize = { width: 200, height: 100 };

describe("camera core math", () => {
  it("0042-A1: clamps pan and window origins strictly to i16 bounds without -0", () => {
    const extremeNegativeOrigin = windowRectForCamera(
      { panX: 1e9, panY: 1e9, zoomIndex: 2 },
      STAGE,
      METRICS,
    );
    expect(extremeNegativeOrigin.window.x).toBe(I16_MIN);
    expect(extremeNegativeOrigin.window.y).toBe(I16_MIN);
    expect(extremeNegativeOrigin.offsetPx).toEqual({ x: 0, y: 0 });
    expect(Object.is(extremeNegativeOrigin.offsetPx.x, -0)).toBe(false);
    expect(Object.is(extremeNegativeOrigin.offsetPx.y, -0)).toBe(false);

    const extremePositiveOrigin = windowRectForCamera(
      { panX: -1e9, panY: -1e9, zoomIndex: 2 },
      STAGE,
      METRICS,
    );
    expect(extremePositiveOrigin.window.x).toBe(I16_MAX);
    expect(extremePositiveOrigin.window.y).toBe(I16_MAX);
    expect(extremePositiveOrigin.offsetPx).toEqual({ x: 0, y: 0 });

    const exactMinBoundary = windowRectForCamera(
      { panX: -I16_MIN * METRICS.charWidth, panY: -I16_MIN * METRICS.lineHeight, zoomIndex: 2 },
      STAGE,
      METRICS,
    );
    expect(exactMinBoundary.window.x).toBe(I16_MIN);
    expect(exactMinBoundary.window.y).toBe(I16_MIN);

    const exactMaxBoundary = windowRectForCamera(
      { panX: -I16_MAX * METRICS.charWidth, panY: -I16_MAX * METRICS.lineHeight, zoomIndex: 2 },
      STAGE,
      METRICS,
    );
    expect(exactMaxBoundary.window.x).toBe(I16_MAX);
    expect(exactMaxBoundary.window.y).toBe(I16_MAX);

    const negZeroClamped = clampCameraPan({ panX: -0, panY: -0, zoomIndex: 2 }, METRICS);
    expect(Object.is(negZeroClamped.panX, 0)).toBe(true);
    expect(Object.is(negZeroClamped.panY, 0)).toBe(true);

    const nonFinite = clampCameraPan(
      { panX: Number.NaN, panY: Number.POSITIVE_INFINITY, zoomIndex: 2 },
      { charWidth: 0, lineHeight: -5 },
    );
    expect(nonFinite).toEqual({ panX: 0, panY: 0, zoomIndex: 2 });
  });

  it("0042-A1: computes sub-cell offsetPx in (-cellSize, 0] and adds +1 cell when pan exposes a trailing edge", () => {
    const aligned = windowRectForCamera({ panX: 0, panY: 0, zoomIndex: 2 }, STAGE, METRICS);
    expect(aligned.window).toEqual({ x: 0, y: 0, width: 20, height: 5 });
    expect(aligned.offsetPx).toEqual({ x: 0, y: 0 });

    // Pan left by 3px and up by 7px: origin stays (0, 0), offsetPx = (-3, -7), size expands by +1.
    const shiftedNeg = windowRectForCamera({ panX: -3, panY: -7, zoomIndex: 2 }, STAGE, METRICS);
    expect(shiftedNeg.window).toEqual({ x: 0, y: 0, width: 21, height: 6 });
    expect(shiftedNeg.offsetPx).toEqual({ x: -3, y: -7 });
    expect(shiftedNeg.offsetPx.x).toBeGreaterThan(-METRICS.charWidth);
    expect(shiftedNeg.offsetPx.x).toBeLessThanOrEqual(0);
    expect(shiftedNeg.offsetPx.y).toBeGreaterThan(-METRICS.lineHeight);
    expect(shiftedNeg.offsetPx.y).toBeLessThanOrEqual(0);

    // Pan right by 3px and down by 5px: origin shifts to (-1, -1), offsetPx = (-7, -15), size +1.
    const shiftedPos = windowRectForCamera({ panX: 3, panY: 5, zoomIndex: 2 }, STAGE, METRICS);
    expect(shiftedPos.window).toEqual({ x: -1, y: -1, width: 21, height: 6 });
    expect(shiftedPos.offsetPx).toEqual({ x: -7, y: -15 });

    // Exact negative cell boundary: panX = +10 -> originX = -1, offsetPx.x = 0, no extra cell.
    const exactNeg = windowRectForCamera({ panX: 10, panY: 20, zoomIndex: 2 }, STAGE, METRICS);
    expect(exactNeg.window).toEqual({ x: -1, y: -1, width: 20, height: 5 });
    expect(exactNeg.offsetPx).toEqual({ x: 0, y: 0 });

    // Degenerate zero stage clamps to at least 1x1, huge stage clamps to U16_MAX.
    const tiny = windowRectForCamera(
      { panX: 0, panY: 0, zoomIndex: 2 },
      { width: 0, height: -10 },
      METRICS,
    );
    expect(tiny.window).toEqual({ x: 0, y: 0, width: 1, height: 1 });

    const huge = windowRectForCamera(
      { panX: 0, panY: 0, zoomIndex: 2 },
      { width: 1e9, height: 1e9 },
      METRICS,
    );
    expect(huge.window.width).toBe(U16_MAX);
    expect(huge.window.height).toBe(U16_MAX);
  });

  it("0042-A1: handles floating-point boundary drift near i16 extremes without escaping offsetPx range", () => {
    const floatMetrics: CellMetrics = {
      charWidth: 7.800000000000001,
      lineHeight: 14.950000000000001,
    };
    for (const pan of [
      -I16_MIN * floatMetrics.charWidth,
      -I16_MAX * floatMetrics.charWidth,
      -I16_MAX * floatMetrics.charWidth + 1e-12,
      -I16_MIN * floatMetrics.charWidth - 1e-12,
      -1e-12,
      1e-12,
    ]) {
      const result = windowRectForCamera(
        { panX: pan, panY: pan, zoomIndex: 2 },
        STAGE,
        floatMetrics,
      );
      expect(result.window.x).toBeGreaterThanOrEqual(I16_MIN);
      expect(result.window.x).toBeLessThanOrEqual(I16_MAX);
      expect(result.offsetPx.x).toBeGreaterThan(-floatMetrics.charWidth);
      expect(result.offsetPx.x).toBeLessThanOrEqual(0);
      expect(Object.is(result.window.x, -0)).toBe(false);
      expect(Object.is(result.offsetPx.x, -0)).toBe(false);
    }
  });

  it("0042-A2: round-trips cellToScreen and screenToCell across positive, zero, and negative coordinates", () => {
    const cameras: Camera[] = [
      { panX: 0, panY: 0, zoomIndex: 2 },
      { panX: 43.5, panY: -27.25, zoomIndex: 4 },
      { panX: -120, panY: 85, zoomIndex: 0 },
    ];
    const cells = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: -1, y: -1 },
      { x: -15, y: 22 },
      { x: 35, y: -9 },
    ];

    for (const camera of cameras) {
      for (const cell of cells) {
        const screen = cellToScreen(cell, camera, METRICS);
        expect(screenToCell(screen, camera, METRICS)).toEqual(cell);
        // Interior point near the far corner of the cell still maps to the same cell.
        expect(
          screenToCell(
            { x: screen.x + METRICS.charWidth - 0.01, y: screen.y + METRICS.lineHeight - 0.01 },
            camera,
            METRICS,
          ),
        ).toEqual(cell);
        // One pixel past the trailing edge maps to the next cell.
        expect(
          screenToCell({ x: screen.x + METRICS.charWidth, y: screen.y }, camera, METRICS),
        ).toEqual({ x: cell.x + 1, y: cell.y });
      }
    }

    const negZeroCell = screenToCell({ x: 0, y: 0 }, { panX: 0, panY: 0, zoomIndex: 2 }, METRICS);
    expect(Object.is(negZeroCell.x, 0)).toBe(true);
    expect(Object.is(negZeroCell.y, 0)).toBe(true);
  });

  it("zoomCameraAtPoint preserves the fractional cell under the cursor anchor", () => {
    const prevCamera: Camera = { panX: 40, panY: -30, zoomIndex: 2 };
    const prevMetrics: CellMetrics = { charWidth: 10, lineHeight: 20 };
    const nextMetrics: CellMetrics = { charWidth: 15, lineHeight: 30 };
    const anchor = { x: 125, y: 95 };

    const beforeCellX = (anchor.x - prevCamera.panX) / prevMetrics.charWidth;
    const beforeCellY = (anchor.y - prevCamera.panY) / prevMetrics.lineHeight;

    const nextCamera = zoomCameraAtPoint(prevCamera, 5, anchor, prevMetrics, nextMetrics);
    expect(nextCamera.zoomIndex).toBe(5);

    const afterCellX = (anchor.x - nextCamera.panX) / nextMetrics.charWidth;
    const afterCellY = (anchor.y - nextCamera.panY) / nextMetrics.lineHeight;
    expect(afterCellX).toBeCloseTo(beforeCellX, 10);
    expect(afterCellY).toBeCloseTo(beforeCellY, 10);
  });

  it("0042-A6: centerCameraOnFootprint handles null, fitting, negative, and overflowing footprints", () => {
    expect(centerCameraOnFootprint(null, STAGE, METRICS, 3)).toEqual({
      panX: 0,
      panY: 0,
      zoomIndex: 3,
    });

    // Footprint [0..9] x [0..2] -> 100x60 px inside 200x100 stage -> centered at (50, 20).
    const centered = centerCameraOnFootprint(
      { min: { x: 0, y: 0 }, max: { x: 9, y: 2 } },
      STAGE,
      METRICS,
      2,
    );
    expect(centered).toEqual({ panX: 50, panY: 20, zoomIndex: 2 });

    // Negative footprint [-10..-1] x [-4..-2] -> 100x60 px inside 200x100 stage.
    const centeredNeg = centerCameraOnFootprint(
      { min: { x: -10, y: -4 }, max: { x: -1, y: -2 } },
      STAGE,
      METRICS,
      2,
    );
    expect(cellToScreen({ x: -10, y: -4 }, centeredNeg, METRICS)).toEqual({ x: 50, y: 20 });
    expect(cellToScreen({ x: 0, y: -1 }, centeredNeg, METRICS)).toEqual({ x: 150, y: 80 });

    // Overflowing on X (40 cells = 400px > 200px) and Y (10 rows = 200px > 100px): aligns min with 2-cell margin.
    const overflow = centerCameraOnFootprint(
      { min: { x: 10, y: -5 }, max: { x: 49, y: 4 } },
      STAGE,
      METRICS,
      2,
    );
    expect(cellToScreen({ x: 10, y: -5 }, overflow, METRICS)).toEqual({ x: 20, y: 40 });
  });

  it("0042-A7: ensureBoundsVisible shifts pan minimally only when outside the visible stage margin", () => {
    const base: Camera = { panX: 0, panY: 0, zoomIndex: 2 };

    // Null bounds or empty stage returns the exact same camera reference.
    expect(ensureBoundsVisible(base, null, STAGE, METRICS)).toBe(base);
    expect(
      ensureBoundsVisible(
        base,
        { x: 40, y: 10, width: 4, height: 2 },
        { width: 0, height: 0 },
        METRICS,
      ),
    ).toBe(base);

    // Already well inside 200x100 stage with 2-cell margin ([20..180] x [40..60]): unchanged.
    const inside = { x: 4, y: 2, width: 6, height: 1 };
    expect(ensureBoundsVisible(base, inside, STAGE, METRICS, 2)).toBe(base);

    // Off to the right: x=22, width=4 -> ends at 260px > 180px -> panX shifts by -80px.
    const rightOut = ensureBoundsVisible(
      base,
      { x: 22, y: 2, width: 4, height: 1 },
      STAGE,
      METRICS,
      2,
    );
    expect(rightOut.panX).toBe(-80);
    expect(rightOut.panY).toBe(0);
    // Calling again is idempotent (same reference).
    expect(
      ensureBoundsVisible(rightOut, { x: 22, y: 2, width: 4, height: 1 }, STAGE, METRICS, 2),
    ).toBe(rightOut);

    // Off to the left and top: x=-5, y=-3 -> aligns start to margin (20px, 40px).
    const topLeftOut = ensureBoundsVisible(
      base,
      { x: -5, y: -3, width: 3, height: 1 },
      STAGE,
      METRICS,
      2,
    );
    expect(cellToScreen({ x: -5, y: -3 }, topLeftOut, METRICS)).toEqual({ x: 20, y: 40 });

    // Oversized shape wider than stage: covers stage -> unchanged; shifted right -> aligns left to 0; shifted left -> aligns right to stage.
    const wide = { x: -2, y: 0, width: 30, height: 10 };
    expect(ensureBoundsVisible(base, wide, STAGE, METRICS, 2)).toBe(base);

    const wideRight = ensureBoundsVisible(
      base,
      { x: 5, y: 2, width: 30, height: 10 },
      STAGE,
      METRICS,
      2,
    );
    expect(cellToScreen({ x: 5, y: 2 }, wideRight, METRICS)).toEqual({ x: 0, y: 0 });

    const wideLeft = ensureBoundsVisible(
      base,
      { x: -35, y: -12, width: 30, height: 10 },
      STAGE,
      METRICS,
      2,
    );
    expect(cellToScreen({ x: -5, y: -2 }, wideLeft, METRICS)).toEqual({
      x: STAGE.width,
      y: STAGE.height,
    });
  });

  it("0042-A6: cameraForAiCandidate applies replace, modify, and add visibility rules", () => {
    const camera: Camera = { panX: 0, panY: 0, zoomIndex: 2 };
    const onScreen = { min: { x: 2, y: 1 }, max: { x: 8, y: 3 } };
    const offScreen = { min: { x: 50, y: 20 }, max: { x: 59, y: 22 } };

    // Replace always centers resultFootprint even when already on screen.
    const replaced = cameraForAiCandidate("replace", camera, onScreen, onScreen, STAGE, METRICS);
    expect(replaced).toEqual(centerCameraOnFootprint(onScreen, STAGE, METRICS, camera.zoomIndex));
    expect(replaced).not.toEqual(camera);

    // Modify stays steady when resultFootprint intersects stage; centers when off-screen.
    expect(cameraForAiCandidate("modify", camera, offScreen, onScreen, STAGE, METRICS)).toBe(
      camera,
    );
    expect(cameraForAiCandidate("modify", camera, null, null, STAGE, METRICS)).toBe(camera);
    expect(cameraForAiCandidate("modify", camera, onScreen, offScreen, STAGE, METRICS)).toEqual(
      centerCameraOnFootprint(offScreen, STAGE, METRICS, camera.zoomIndex),
    );

    // Add stays steady when candidateFootprint intersects stage; centers candidateFootprint when off-screen.
    expect(cameraForAiCandidate("add", camera, onScreen, offScreen, STAGE, METRICS)).toBe(camera);
    expect(cameraForAiCandidate("add", camera, null, offScreen, STAGE, METRICS)).toBe(camera);
    expect(cameraForAiCandidate("add", camera, offScreen, onScreen, STAGE, METRICS)).toEqual(
      centerCameraOnFootprint(offScreen, STAGE, METRICS, camera.zoomIndex),
    );

    // Degenerate stage never intersects.
    expect(footprintIntersectsStage(onScreen, camera, { width: 0, height: 100 }, METRICS)).toBe(
      false,
    );
    // Touching edge without overlap (right === 0) does not intersect.
    expect(
      footprintIntersectsStage(
        { min: { x: -5, y: 0 }, max: { x: -1, y: 2 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);

    // Off-right exact touch (left === stageWidth) and strictly past do not intersect.
    expect(
      footprintIntersectsStage(
        { min: { x: 20, y: 0 }, max: { x: 22, y: 2 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);
    expect(
      footprintIntersectsStage(
        { min: { x: 21, y: 0 }, max: { x: 23, y: 2 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);

    // Off-top exact touch (bottom === 0) and strictly above do not intersect.
    expect(
      footprintIntersectsStage(
        { min: { x: 2, y: -3 }, max: { x: 5, y: -1 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);
    expect(
      footprintIntersectsStage(
        { min: { x: 2, y: -4 }, max: { x: 5, y: -2 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);

    // Off-bottom exact touch (top === stageHeight) and strictly below do not intersect.
    expect(
      footprintIntersectsStage(
        { min: { x: 2, y: 5 }, max: { x: 5, y: 7 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);
    expect(
      footprintIntersectsStage(
        { min: { x: 2, y: 6 }, max: { x: 5, y: 8 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(false);

    // Single-cell corner overlap inside the far boundary still intersects.
    expect(
      footprintIntersectsStage(
        { min: { x: 19, y: 4 }, max: { x: 22, y: 6 } },
        camera,
        STAGE,
        METRICS,
      ),
    ).toBe(true);
  });

  it("produces synchronized ruler ticks, row digits, and dot-grid background style across negative origins", () => {
    const { window, offsetPx } = windowRectForCamera(
      { panX: 23, panY: 45, zoomIndex: 2 },
      { width: 60, height: 60 },
      METRICS,
    );
    const rulers = synchronizedRulersForWindow(window, offsetPx, METRICS);
    expect(rulers.columns).toHaveLength(window.width);
    expect(rulers.rows).toHaveLength(window.height);
    expect(rulers.columns[0]).toEqual({
      cell: window.x,
      screenPx: offsetPx.x,
      label: null,
      kind: "tick",
    });

    const colsAroundZero = columnRulerTicks(
      { x: -10, y: 0, width: 16, height: 1 },
      { x: -4, y: 0 },
      METRICS,
    );
    expect(colsAroundZero[0]).toEqual({ cell: -10, screenPx: -4, label: "-10", kind: "major" });
    expect(colsAroundZero[5]).toEqual({ cell: -5, screenPx: 46, label: null, kind: "minor" });
    expect(colsAroundZero[10]).toEqual({ cell: 0, screenPx: 96, label: "0", kind: "major" });

    const rowsAroundZero = rowRulerTicks(
      { x: 0, y: -5, width: 1, height: 7 },
      { x: 0, y: -6 },
      METRICS,
    );
    expect(rowsAroundZero[0]).toEqual({ cell: -5, screenPx: -6, label: "-5", kind: "major" });
    expect(rowsAroundZero[1]).toEqual({ cell: -4, screenPx: 14, label: null, kind: "tick" });
    expect(rowsAroundZero[5]).toEqual({ cell: 0, screenPx: 94, label: "0", kind: "major" });

    expect(rowRulerDigitsForWindow({ x: 0, y: 0, width: 1, height: 5 })).toBe(2);
    expect(rowRulerDigitsForWindow({ x: 0, y: -120, width: 1, height: 5 })).toBe(4);

    expect(gridBackgroundStyleForCamera({ panX: -3, panY: 25, zoomIndex: 2 }, METRICS)).toEqual({
      backgroundSize: "10px 20px",
      backgroundPosition: "7px 5px",
    });
  });

  it("provides pure zoom, wheel, and pointer gesture helpers", () => {
    expect(DEFAULT_CAMERA_ZOOM_LEVELS).toEqual([75, 85, 100, 115, 125, 150, 175, 200]);
    expect(DEFAULT_CAMERA_ZOOM_INDEX).toBe(2);
    expect(clampZoomIndex(-5)).toBe(0);
    expect(clampZoomIndex(99)).toBe(7);
    expect(clampZoomIndex(Number.NaN)).toBe(0);
    expect(clampZoomIndex(3, [])).toBe(0);
    expect(zoomPercentForIndex(2)).toBe(100);
    expect(zoomPercentForIndex(0, [])).toBe(100);
    expect(zoomScaleForIndex(5)).toBe(1.5);
    expect(stepZoomIndex(2, 1)).toBe(3);
    expect(stepZoomIndex(0, -1)).toBe(0);

    expect(wheelZoomDelta(-120)).toBe(1);
    expect(wheelZoomDelta(120)).toBe(-1);
    expect(wheelZoomDelta(0)).toBe(0);

    expect(wheelPanDelta(15, -30, 0, METRICS, STAGE)).toEqual({ x: -15, y: 30 });
    expect(wheelPanDelta(2, 3, 1, METRICS, STAGE)).toEqual({ x: -20, y: -60 });
    expect(wheelPanDelta(1, -1, 2, METRICS, STAGE)).toEqual({ x: -200, y: 100 });

    expect(exceedsPanThreshold({ x: 10, y: 10 }, { x: 13, y: 12 })).toBe(false);
    expect(exceedsPanThreshold({ x: 10, y: 10 }, { x: 14, y: 10 })).toBe(true);
    expect(exceedsPanThreshold({ x: 10, y: 10 }, { x: 13, y: 14 })).toBe(true);

    expect(classifyPointerPanStart({ button: 1, spacePressed: false, overShape: true })).toBe(
      "immediate",
    );
    expect(classifyPointerPanStart({ button: 0, spacePressed: true, overShape: true })).toBe(
      "immediate",
    );
    expect(classifyPointerPanStart({ button: 0, spacePressed: false, overShape: false })).toBe(
      "pending",
    );
    expect(classifyPointerPanStart({ button: 0, spacePressed: false, overShape: true })).toBe(
      "none",
    );
    expect(classifyPointerPanStart({ button: 2, spacePressed: false, overShape: false })).toBe(
      "none",
    );
  });
});
