// cspell:ignore loadingdone
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { useRef } from "react";
import { createPointerEvent, setupPointerEventsSupport } from "../test/support/pointer-events.ts";
import type { Pos } from "../session/diagram-session.ts";
import type { CellMetrics } from "./geometry.ts";
import { useCanvasCamera } from "./use-canvas-camera.ts";
import type { CanvasCamera, CanvasCameraOptions } from "./use-canvas-camera.ts";

interface HarnessProps {
  onCamera: (camera: CanvasCamera) => void;
  stageWidth?: number;
  stageHeight?: number;
  isModalOpen?: boolean;
  isPointOverShape?: (cell: Pos) => boolean;
  onCellPress?: (cell: { row: number; column: number }) => void;
  measureMetrics?: (probeEl: HTMLElement | null, zoomScale: number) => CellMetrics;
}

function CameraHarness({
  onCamera,
  stageWidth = 400,
  stageHeight = 200,
  isModalOpen = false,
  isPointOverShape,
  onCellPress,
  measureMetrics,
}: HarnessProps): ReactElement {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);

  const camera = useCanvasCamera({
    viewportRef,
    stageRef,
    probeRef,
    isModalOpen,
    isPointOverShape,
    onCellPress,
    measureMetrics,
  });
  onCamera(camera);

  return (
    <div
      data-testid="viewport"
      ref={(node) => {
        viewportRef.current = node;
        if (node !== null) {
          Object.defineProperty(node, "clientWidth", { configurable: true, value: stageWidth });
          Object.defineProperty(node, "clientHeight", { configurable: true, value: stageHeight });
        }
      }}
    >
      <div
        data-testid="probe"
        ref={probeRef}
        style={{
          fontSize: `${13 * camera.zoomScale}px`,
          lineHeight: `${13 * camera.zoomScale * 1.15}px`,
        }}
      >
        {"MMMMMMMMMM\nMMMMMMMMMM"}
      </div>
      <div
        data-testid="stage"
        ref={(node) => {
          stageRef.current = node;
          if (node !== null) {
            Object.defineProperty(node, "clientWidth", { configurable: true, value: stageWidth });
            Object.defineProperty(node, "clientHeight", { configurable: true, value: stageHeight });
            node.getBoundingClientRect = () => ({
              left: 50,
              top: 20,
              right: 50 + stageWidth,
              bottom: 20 + stageHeight,
              width: stageWidth,
              height: stageHeight,
              x: 50,
              y: 20,
              toJSON: () => ({}),
            });
          }
        }}
        onPointerDown={camera.handlePointerDown}
        onPointerMove={camera.handlePointerMove}
        onPointerUp={camera.handlePointerUp}
        onPointerCancel={camera.handlePointerCancel}
      />
    </div>
  );
}

const deterministicMetrics = (_probeEl: HTMLElement | null, zoomScale: number): CellMetrics => ({
  charWidth: 10 * zoomScale,
  lineHeight: 20 * zoomScale,
});

type FontListener = () => void;

interface FakeFontSet {
  ready: Promise<unknown>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  emitLoadingDone: () => void;
}

let restoreDocumentFonts: (() => void) | null = null;

function setDocumentFonts(fonts: unknown): void {
  const descriptor = Object.getOwnPropertyDescriptor(document, "fonts");
  restoreDocumentFonts = () => {
    if (descriptor === undefined) {
      Reflect.deleteProperty(document, "fonts");
    } else {
      Object.defineProperty(document, "fonts", descriptor);
    }
  };
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
}

function createFakeFontSet(ready: Promise<unknown>): FakeFontSet {
  const listeners = new Set<FontListener>();
  const addEventListener = vi.fn((type: string, listener: FontListener) => {
    if (type === "loadingdone") {
      listeners.add(listener);
    }
  });
  const removeEventListener = vi.fn((type: string, listener: FontListener) => {
    if (type === "loadingdone") {
      listeners.delete(listener);
    }
  });
  return {
    ready,
    addEventListener,
    removeEventListener,
    emitLoadingDone: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

afterEach(() => {
  cleanup();
  restoreDocumentFonts?.();
  restoreDocumentFonts = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useCanvasCamera", () => {
  setupPointerEventsSupport();

  it("0042-A4: starts at 100% (index 2) and zooms via Ctrl/Cmd+wheel preserving the fractional cell under cursor", () => {
    let latest!: CanvasCamera;
    const { getByTestId } = render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        measureMetrics={deterministicMetrics}
      />,
    );

    expect(latest.zoomIndex).toBe(2);
    expect(latest.zoomPercent).toBe(100);
    expect(latest.zoomScale).toBe(1);
    expect(latest.canZoomIn).toBe(true);
    expect(latest.canZoomOut).toBe(true);
    expect(latest.stageSize).toEqual({ width: 400, height: 200 });

    const viewport = getByTestId("viewport");
    const anchorClientX = 175; // stage-local x = 125
    const anchorClientY = 100; // stage-local y = 80
    const anchorStageX = 125;
    const anchorStageY = 80;

    const beforeCellX = (anchorStageX - latest.camera.panX) / latest.metrics.charWidth;
    const beforeCellY = (anchorStageY - latest.camera.panY) / latest.metrics.lineHeight;

    const zoomInEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -100,
      clientX: anchorClientX,
      clientY: anchorClientY,
    });
    act(() => {
      viewport.dispatchEvent(zoomInEvent);
    });

    expect(zoomInEvent.defaultPrevented).toBe(true);
    expect(latest.zoomIndex).toBe(3);
    expect(latest.zoomPercent).toBe(115);
    expect(latest.metrics).toEqual({ charWidth: 11.5, lineHeight: 23 });

    const afterCellX = (anchorStageX - latest.camera.panX) / latest.metrics.charWidth;
    const afterCellY = (anchorStageY - latest.camera.panY) / latest.metrics.lineHeight;
    expect(afterCellX).toBeCloseTo(beforeCellX, 8);
    expect(afterCellY).toBeCloseTo(beforeCellY, 8);

    // Meta + wheel zooms out; zero deltaY is a no-op.
    const zeroWheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      metaKey: true,
      deltaY: 0,
    });
    act(() => {
      viewport.dispatchEvent(zeroWheel);
    });
    expect(latest.zoomIndex).toBe(3);

    const zoomOutEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      metaKey: true,
      deltaY: 100,
      clientX: anchorClientX,
      clientY: anchorClientY,
    });
    act(() => {
      viewport.dispatchEvent(zoomOutEvent);
    });
    expect(zoomOutEvent.defaultPrevented).toBe(true);
    expect(latest.zoomIndex).toBe(2);
    expect(latest.camera.panX).toBeCloseTo(0, 8);
    expect(latest.camera.panY).toBeCloseTo(0, 8);
  });

  it("0042-A4: supports discrete zoomIn, zoomOut, resetZoom, and boundary clamping", () => {
    let latest!: CanvasCamera;
    render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        measureMetrics={deterministicMetrics}
      />,
    );

    // Zoom out to minimum (index 0, 75%).
    act(() => {
      latest.zoomOut();
      latest.zoomOut();
      latest.zoomOut();
    });
    expect(latest.zoomIndex).toBe(0);
    expect(latest.zoomPercent).toBe(75);
    expect(latest.canZoomOut).toBe(false);

    // Reset back to 100% (index 2).
    act(() => {
      latest.resetZoom();
    });
    expect(latest.zoomIndex).toBe(2);
    expect(latest.zoomPercent).toBe(100);

    // Zoom all the way in to 200% (index 7).
    for (let i = 0; i < 8; i += 1) {
      act(() => {
        latest.zoomIn();
      });
    }
    expect(latest.zoomIndex).toBe(7);
    expect(latest.zoomPercent).toBe(200);
    expect(latest.canZoomIn).toBe(false);
  });

  it("0042-A5: pans on empty-space drag >= 4px and delegates short clicks < 4px to onCellPress", () => {
    let latest!: CanvasCamera;
    const onCellPress = vi.fn();
    const { getByTestId } = render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        onCellPress={onCellPress}
        measureMetrics={deterministicMetrics}
      />,
    );

    const stage = getByTestId("stage");

    // Short click (< 4px movement): does not pan, delegates cell press to (row=2, column=3).
    // Stage rect left=50, top=20 -> client (85, 65) => stage (35, 45) => cell (3, 2).
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 1, button: 0, clientX: 85, clientY: 65 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 1, button: 0, clientX: 87, clientY: 66 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", { pointerId: 1, button: 0, clientX: 87, clientY: 66 }),
      );
    });
    expect(latest.camera.panX).toBe(0);
    expect(latest.camera.panY).toBe(0);
    expect(latest.isPanning).toBe(false);
    expect(onCellPress).toHaveBeenCalledTimes(1);
    expect(onCellPress).toHaveBeenCalledWith({ row: 2, column: 3 });

    // Empty-space drag >= 4px: pans camera and does NOT invoke onCellPress.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 2, button: 0, clientX: 100, clientY: 100 }),
      );
      // Mismatched pointerId is ignored.
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 99, button: 0, clientX: 200, clientY: 200 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 2, button: 0, clientX: 110, clientY: 115 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 2, button: 0, clientX: 130, clientY: 125 }),
      );
    });
    expect(latest.isPanning).toBe(true);
    expect(latest.camera.panX).toBe(30);
    expect(latest.camera.panY).toBe(25);

    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerup", { pointerId: 2, button: 0, clientX: 130, clientY: 125 }),
      );
    });
    expect(latest.isPanning).toBe(false);
    expect(onCellPress).toHaveBeenCalledTimes(1);

    // Pointer cancel aborts a pending press without invoking onCellPress.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 3, button: 0, clientX: 90, clientY: 70 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointercancel", { pointerId: 3, button: 0, clientX: 90, clientY: 70 }),
      );
    });
    expect(onCellPress).toHaveBeenCalledTimes(1);
  });

  it("0042-A5: supports Space+drag (ignoring editable inputs and modals), middle-click drag, and wheel panning", () => {
    let latest!: CanvasCamera;
    const onCellPress = vi.fn();
    const { getByTestId, rerender } = render(
      <>
        <input data-testid="text-input" />
        <button type="button" data-testid="toolbar-btn">
          Action
        </button>
        <CameraHarness
          onCamera={(cam) => {
            latest = cam;
          }}
          isPointOverShape={() => true}
          onCellPress={onCellPress}
          measureMetrics={deterministicMetrics}
        />
      </>,
    );

    const viewport = getByTestId("viewport");
    const stage = getByTestId("stage");
    const input = getByTestId("text-input");
    const button = getByTestId("toolbar-btn");

    // Left drag directly over a shape without Space does not pan.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 1, button: 0, clientX: 100, clientY: 100 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 1, button: 0, clientX: 140, clientY: 140 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", { pointerId: 1, button: 0, clientX: 140, clientY: 140 }),
      );
    });
    expect(latest.camera.panX).toBe(0);

    // Space pressed inside editable input or interactive button is ignored.
    fireEvent.keyDown(input, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(false);
    fireEvent.keyDown(button, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(false);

    // Space pressed on canvas enables Space+drag even over a shape; Space keyup clears it.
    fireEvent.keyDown(viewport, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(true);
    fireEvent.keyUp(viewport, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(false);

    fireEvent.keyDown(viewport, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(true);
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 2, button: 0, clientX: 100, clientY: 100 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 2, button: 0, clientX: 125, clientY: 80 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", { pointerId: 2, button: 0, clientX: 125, clientY: 80 }),
      );
    });
    expect(latest.camera.panX).toBe(25);
    expect(latest.camera.panY).toBe(-20);
    expect(onCellPress).not.toHaveBeenCalled();

    // Window blur releases Space state.
    fireEvent.blur(window);
    expect(latest.isSpacePressed).toBe(false);

    // Space is ignored while a modal is open.
    rerender(
      <>
        <input data-testid="text-input" />
        <button type="button" data-testid="toolbar-btn">
          Action
        </button>
        <CameraHarness
          onCamera={(cam) => {
            latest = cam;
          }}
          isModalOpen={true}
          isPointOverShape={() => true}
          onCellPress={onCellPress}
          measureMetrics={deterministicMetrics}
        />
      </>,
    );
    fireEvent.keyDown(viewport, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(false);

    // Middle-button drag pans immediately even over a shape.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 3, button: 1, clientX: 100, clientY: 100 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 3, button: 1, clientX: 90, clientY: 110 }),
      );
      stage.dispatchEvent(
        createPointerEvent("pointerup", { pointerId: 3, button: 1, clientX: 90, clientY: 110 }),
      );
    });
    expect(latest.camera.panX).toBe(15);
    expect(latest.camera.panY).toBe(-10);

    // Plain wheel / touchpad scroll pans the camera and prevents default scroll.
    const panWheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaX: 12,
      deltaY: -18,
    });
    act(() => {
      viewport.dispatchEvent(panWheel);
    });
    expect(panWheel.defaultPrevented).toBe(true);
    expect(latest.camera.panX).toBe(3);
    expect(latest.camera.panY).toBe(8);
  });

  it("0042-A5: ignores non-Space keys and repeated Space key presses while tracking Space+drag", () => {
    let latest!: CanvasCamera;
    const { getByTestId } = render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        measureMetrics={deterministicMetrics}
      />,
    );
    const viewport = getByTestId("viewport");

    // A non-Space keydown neither activates Space mode nor has its default prevented.
    expect(fireEvent.keyDown(viewport, { code: "KeyA", key: "a" })).toBe(true);
    expect(latest.isSpacePressed).toBe(false);

    // Space activates the mode and prevents default; a repeated Space keydown stays pressed.
    expect(fireEvent.keyDown(viewport, { code: "Space", key: " " })).toBe(false);
    expect(latest.isSpacePressed).toBe(true);
    expect(fireEvent.keyDown(viewport, { code: "Space", key: " ", repeat: true })).toBe(false);
    expect(latest.isSpacePressed).toBe(true);

    // Releasing a different key keeps Space mode; releasing Space clears it.
    fireEvent.keyUp(viewport, { code: "KeyA", key: "a" });
    expect(latest.isSpacePressed).toBe(true);
    fireEvent.keyUp(viewport, { code: "Space", key: " " });
    expect(latest.isSpacePressed).toBe(false);

    // Releasing Space or blurring while not pressed is a no-op.
    fireEvent.keyUp(viewport, { code: "Space", key: " " });
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(latest.isSpacePressed).toBe(false);
  });

  it("0042-A5: pointerdown only claims gestures that can pan and starts panning at once for Space or middle button", () => {
    let latest!: CanvasCamera;
    let overShape = true;
    const { getByTestId } = render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        isPointOverShape={() => overShape}
        measureMetrics={deterministicMetrics}
      />,
    );
    const stage = getByTestId("stage");
    const viewport = getByTestId("viewport");
    const setPointerCapture = vi.fn();
    stage.setPointerCapture = setPointerCapture;

    const press = (pointerId: number, button: number): PointerEvent => {
      const event = createPointerEvent("pointerdown", {
        pointerId,
        button,
        clientX: 85,
        clientY: 65,
      });
      act(() => {
        stage.dispatchEvent(event);
      });
      return event;
    };
    const release = (pointerId: number, button: number): void => {
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointerup", { pointerId, button, clientX: 85, clientY: 65 }),
        );
      });
    };

    const nudge = (pointerId: number, button: number): void => {
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointermove", { pointerId, button, clientX: 87, clientY: 65 }),
        );
      });
    };
    // A left press over a shape without Space is left to the shape: no claim, no capture, no pan.
    const overShapePress = press(1, 0);
    expect(overShapePress.defaultPrevented).toBe(false);
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(latest.isPanning).toBe(false);
    release(1, 0);

    // A left press on empty space claims the gesture and captures the pointer, but only starts
    // panning after the drag threshold, so it is not panning yet.
    overShape = false;
    const emptyPress = press(2, 0);
    expect(emptyPress.defaultPrevented).toBe(true);
    expect(setPointerCapture).toHaveBeenCalledTimes(1);
    expect(setPointerCapture).toHaveBeenLastCalledWith(2);
    expect(latest.isPanning).toBe(false);
    nudge(2, 0);
    expect(latest.camera.panX).toBe(0);
    release(2, 0);

    // A middle press pans immediately, even over a shape.
    overShape = true;
    const middlePress = press(3, 1);
    expect(middlePress.defaultPrevented).toBe(true);
    expect(setPointerCapture).toHaveBeenCalledTimes(2);
    expect(setPointerCapture).toHaveBeenLastCalledWith(3);
    expect(latest.isPanning).toBe(true);
    nudge(3, 1);
    expect(latest.camera.panX).not.toBe(0);
    release(3, 1);
    expect(latest.isPanning).toBe(false);

    // Space + left press pans immediately, even over a shape.
    fireEvent.keyDown(viewport, { code: "Space", key: " " });
    const spacePress = press(4, 0);
    expect(spacePress.defaultPrevented).toBe(true);
    expect(setPointerCapture).toHaveBeenCalledTimes(3);
    expect(latest.isPanning).toBe(true);
    release(4, 0);
    expect(latest.isPanning).toBe(false);
  });

  it("exposes centerOnFootprint, ensureBoundsVisible, and applyAiCamera actions", () => {
    let latest!: CanvasCamera;
    render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        stageWidth={200}
        stageHeight={100}
        measureMetrics={deterministicMetrics}
      />,
    );

    act(() => {
      latest.centerOnFootprint({ min: { x: 0, y: 0 }, max: { x: 9, y: 2 } });
    });
    expect(latest.camera).toEqual({ panX: 50, panY: 20, zoomIndex: 2 });

    act(() => {
      latest.ensureBoundsVisible({ x: 30, y: 1, width: 4, height: 1 }, 2);
    });
    expect(latest.camera.panX).toBe(-160);

    act(() => {
      latest.applyAiCamera("replace", null, { min: { x: 0, y: 0 }, max: { x: 9, y: 2 } });
    });
    expect(latest.camera).toEqual({ panX: 50, panY: 20, zoomIndex: 2 });
  });

  it("0042-A9: guards missing ResizeObserver and throwing/missing pointer capture safely", () => {
    vi.stubGlobal("ResizeObserver", undefined);

    const viewport = document.createElement("div");
    const probe = document.createElement("div");
    probe.textContent = "MMMMMMMMMM\nMMMMMMMMMM";
    viewport.setPointerCapture = () => {
      throw new Error("not active");
    };
    viewport.releasePointerCapture = () => {
      throw new Error("not captured");
    };

    const options: CanvasCameraOptions = {
      viewportRef: { current: viewport },
      probeRef: { current: probe },
    };
    const { result, unmount } = renderHook(() => useCanvasCamera(options));
    expect(result.current.zoomPercent).toBe(100);
    expect(result.current.window.width).toBeGreaterThanOrEqual(1);

    // Synthetic pointer event with throwing capture methods never crashes.
    const fakeEvent = {
      button: 1,
      pointerId: 5,
      clientX: 10,
      clientY: 10,
      currentTarget: viewport,
      preventDefault: vi.fn(),
    } as unknown as Parameters<CanvasCamera["handlePointerDown"]>[0];

    act(() => {
      result.current.handlePointerDown(fakeEvent);
      result.current.handlePointerUp(fakeEvent);
    });
    expect(result.current.isPanning).toBe(false);

    // Missing pointer capture methods and null viewport/stage refs degrade safely.
    const emptyHook = renderHook(() =>
      useCanvasCamera({
        viewportRef: { current: null },
        probeRef: { current: null },
      }),
    );
    expect(emptyHook.result.current.projectClientPoint(10, 10)).toBeNull();
    const noCaptureTarget = document.createElement("div");
    Object.defineProperty(noCaptureTarget, "setPointerCapture", { value: undefined });
    Object.defineProperty(noCaptureTarget, "releasePointerCapture", { value: undefined });
    act(() => {
      emptyHook.result.current.handlePointerDown({
        button: 1,
        pointerId: 9,
        clientX: 0,
        clientY: 0,
        currentTarget: noCaptureTarget,
        preventDefault: vi.fn(),
      } as unknown as Parameters<CanvasCamera["handlePointerDown"]>[0]);
      emptyHook.result.current.handlePointerUp({
        button: 1,
        pointerId: 9,
        clientX: 0,
        clientY: 0,
        currentTarget: noCaptureTarget,
        preventDefault: vi.fn(),
      } as unknown as Parameters<CanvasCamera["handlePointerUp"]>[0]);
    });
    emptyHook.unmount();

    // Missing ResizeObserver still allows clean unmount; with ResizeObserver it observes & disconnects.
    unmount();

    const observe = vi.fn();
    const disconnect = vi.fn();
    let resizeCallback: ResizeObserverCallback | null = null;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);

    const hook2 = renderHook(() => useCanvasCamera(options));
    expect(observe).toHaveBeenCalledWith(viewport);
    Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 320 });
    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 180 });
    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
    });
    expect(hook2.result.current.stageSize).toEqual({ width: 320, height: 180 });
    hook2.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("re-measures and updates window and clamping when document.fonts.ready resolves", async () => {
    let charWidth = 12;
    const measureMetrics = vi.fn((_probeEl: HTMLElement | null, zoomScale: number) => ({
      charWidth: charWidth * zoomScale,
      lineHeight: charWidth * 2 * zoomScale,
    }));
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const fonts = createFakeFontSet(ready);
    setDocumentFonts(fonts);
    let latest!: CanvasCamera;
    render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        measureMetrics={measureMetrics}
      />,
    );
    expect(latest.metrics).toEqual({ charWidth: 12, lineHeight: 24 });
    act(() => {
      latest.commitCamera({ panX: -380000, panY: 0, zoomIndex: 2 });
    });
    expect(latest.camera.panX).toBe(-380000);
    const windowBeforeFontLoad = latest.window;

    charWidth = 10;
    await act(async () => {
      resolveReady();
      await ready;
    });

    expect(fonts.addEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
    expect(latest.metrics).toEqual({ charWidth: 10, lineHeight: 20 });
    expect(latest.camera.panX).toBe(-327670);
    expect(latest.window).not.toEqual(windowBeforeFontLoad);
  });

  it("re-measures when document.fonts emits loadingdone", () => {
    let charWidth = 10;
    const measureMetrics = vi.fn((_probeEl: HTMLElement | null, zoomScale: number) => ({
      charWidth: charWidth * zoomScale,
      lineHeight: charWidth * 2 * zoomScale,
    }));
    const fonts = createFakeFontSet(new Promise(() => {}));
    setDocumentFonts(fonts);
    let latest!: CanvasCamera;
    render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        measureMetrics={measureMetrics}
      />,
    );
    expect(latest.metrics).toEqual({ charWidth: 10, lineHeight: 20 });
    const cameraBeforeFontLoad = latest.camera;
    const windowBeforeFontLoad = latest.window;

    charWidth = 11;
    act(() => {
      fonts.emitLoadingDone();
    });

    expect(latest.metrics).toEqual({ charWidth: 11, lineHeight: 22 });
    expect(latest.camera).toBe(cameraBeforeFontLoad);
    expect(latest.window).not.toEqual(windowBeforeFontLoad);
  });

  it("does not re-render when a font load finishes with unchanged metrics", () => {
    const measureMetrics = vi.fn(deterministicMetrics);
    const fonts = createFakeFontSet(new Promise(() => {}));
    setDocumentFonts(fonts);
    let latest!: CanvasCamera;
    let renders = 0;
    render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
          renders += 1;
        }}
        measureMetrics={measureMetrics}
      />,
    );
    const measureCallsAfterMount = measureMetrics.mock.calls.length;
    const rendersAfterMount = renders;

    act(() => {
      fonts.emitLoadingDone();
    });

    expect(measureMetrics.mock.calls.length).toBe(measureCallsAfterMount + 1);
    expect(renders).toBe(rendersAfterMount);
    expect(latest.metrics).toEqual({ charWidth: 10, lineHeight: 20 });
  });

  it("renders and unmounts safely when document.fonts is absent in jsdom", () => {
    setDocumentFonts(undefined);
    let latest!: CanvasCamera;
    const { unmount } = render(
      <CameraHarness
        onCamera={(cam) => {
          latest = cam;
        }}
        measureMetrics={deterministicMetrics}
      />,
    );

    expect(latest.metrics).toEqual({ charWidth: 10, lineHeight: 20 });
    expect(() => unmount()).not.toThrow();
  });

  it("cleans up document.fonts listeners and ready handling on unmount", async () => {
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const fonts = createFakeFontSet(ready);
    setDocumentFonts(fonts);
    const measureMetrics = vi.fn(deterministicMetrics);
    const { unmount } = render(
      <CameraHarness onCamera={() => {}} measureMetrics={measureMetrics} />,
    );
    const measureCallsBeforeUnmount = measureMetrics.mock.calls.length;

    unmount();
    expect(fonts.removeEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));

    fonts.emitLoadingDone();
    await act(async () => {
      resolveReady();
      await ready;
    });
    expect(measureMetrics).toHaveBeenCalledTimes(measureCallsBeforeUnmount);
  });

  it("re-subscribes document.fonts measurement when probeRef changes", () => {
    const fonts = createFakeFontSet(new Promise(() => {}));
    setDocumentFonts(fonts);
    const firstProbe = document.createElement("div");
    const secondProbe = document.createElement("div");
    const measureMetrics = vi.fn(deterministicMetrics);
    const viewportRef = { current: document.createElement("div") };
    const { rerender } = renderHook(
      ({ probeRef }) => useCanvasCamera({ viewportRef, probeRef, measureMetrics }),
      { initialProps: { probeRef: { current: firstProbe } } },
    );
    rerender({ probeRef: { current: secondProbe } });
    measureMetrics.mockClear();

    act(() => {
      fonts.emitLoadingDone();
    });

    expect(measureMetrics).toHaveBeenCalledWith(secondProbe, 1);
  });
});
