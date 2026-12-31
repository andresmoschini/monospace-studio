import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagramSession, PictureGeometry } from "../session/diagram-session.ts";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import type { CanvasCamera } from "./use-canvas-camera.ts";
import { useCanvasPointer } from "./use-canvas-pointer.ts";
import type { CanvasPointer, CanvasPointerOptions } from "./use-canvas-pointer.ts";
import { createPointerEvent, setupPointerEventsSupport } from "../test/support/pointer-events.ts";
import { connectorHoverForCell } from "./connector-snap.ts";

vi.mock("./connector-snap.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./connector-snap.ts")>();
  return {
    ...actual,
    connectorHoverForCell: vi.fn(actual.connectorHoverForCell),
  };
});

const RECT = {
  left: 100,
  top: 100,
  right: 1100,
  bottom: 700,
  width: 1000,
  height: 600,
  x: 100,
  y: 100,
  toJSON: () => ({}),
} as unknown as DOMRect;

function fakeCamera(overrides: Partial<CanvasCamera> = {}): CanvasCamera {
  const camera = { panX: 0, panY: 0, zoomIndex: 0 };
  const metrics = { charWidth: 10, lineHeight: 20 };
  const stageSize = { width: 1000, height: 600 };
  return {
    camera,
    zoomIndex: 0,
    zoomPercent: 100,
    zoomScale: 1,
    canZoomIn: true,
    canZoomOut: true,
    stageSize,
    metrics,
    window: { x: 0, y: 0, width: 100, height: 30 },
    offsetPx: { x: 0, y: 0 },
    isPanning: false,
    isSpacePressed: false,
    getCameraSnapshot: () => ({ camera, stageSize, metrics }),
    commitCamera: () => {},
    consumeSuppressedClick: () => false,
    zoomIn: () => {},
    zoomOut: () => {},
    resetZoom: () => {},
    centerOnFootprint: () => {},
    ensureBoundsVisible: () => {},
    applyAiCamera: () => {},
    projectClientPoint: () => null,
    handlePointerDown: () => {},
    handlePointerMove: () => {},
    handlePointerUp: () => {},
    handlePointerCancel: () => {},
    ...overrides,
  };
}

function boxGeometry(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): PictureGeometry {
  const { x, y, width, height } = bounds;
  const midX = x + Math.floor(width / 2);
  const midY = y + Math.floor(height / 2);
  return createPictureGeometry([
    {
      id: 1,
      kind: "box",
      bounds,
      anchors: [
        { anchor: "top", cell: { x: midX, y }, leaving: "up" },
        { anchor: "right", cell: { x: x + width - 1, y: midY }, leaving: "right" },
        { anchor: "bottom", cell: { x: midX, y: y + height - 1 }, leaving: "down" },
        { anchor: "left", cell: { x, y: midY }, leaving: "left" },
      ] as never,
    },
  ]);
}

function pointForCell(row: number, column: number): { clientX: number; clientY: number } {
  return { clientX: 100 + column * 10 + 5, clientY: 100 + row * 20 + 10 };
}

function baseOptions(geometry: PictureGeometry): Omit<CanvasPointerOptions, "stageRef"> {
  const session = {
    geometry: () => geometry,
    render: () => ({ text: "", owners: [] }),
  } as unknown as DiagramSession;
  return {
    camera: fakeCamera(),
    getSession: () => session,
    getOutcome: () => ({ error: null, picture: null, owners: [], window: null }) as never,
    selectedShapeId: null,
    shapesById: new Map(),
    setSelectedShapeId: () => {},
    runUserMutation: () => true,
    settleRecordedStep: () => true,
    showSessionActionError: () => {},
    mutationsLocked: false,
    activeTool: "connector",
  };
}

interface HarnessProps {
  options: Omit<CanvasPointerOptions, "stageRef">;
  onRender: (pointer: CanvasPointer) => void;
}

function PointerHarness({ options, onRender }: HarnessProps): ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointer = useCanvasPointer({ ...options, stageRef });
  onRender(pointer);
  return (
    <div
      data-testid="stage"
      ref={(node) => {
        stageRef.current = node;
        if (node !== null) {
          node.getBoundingClientRect = () => RECT;
        }
      }}
      onPointerDown={pointer.handlers.onPointerDown}
      onPointerMove={pointer.handlers.onPointerMove}
      onPointerUp={pointer.handlers.onPointerUp}
      onPointerCancel={pointer.handlers.onPointerCancel}
      onPointerLeave={pointer.handlers.onPointerLeave}
    />
  );
}

function NullStageHarness({ options, onRender }: HarnessProps): ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointer = useCanvasPointer({ ...options, stageRef });
  onRender(pointer);
  return (
    <div
      data-testid="null-stage"
      onPointerDown={pointer.handlers.onPointerDown}
      onPointerMove={pointer.handlers.onPointerMove}
      onPointerCancel={pointer.handlers.onPointerCancel}
    />
  );
}

function stageElement(testId = "stage"): HTMLElement {
  const stage = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (stage === null) {
    throw new Error("stage not found");
  }
  return stage;
}

describe("useCanvasPointer connector hover mutation coverage (spec 0047)", () => {
  setupPointerEventsSupport();

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.mocked(connectorHoverForCell).mockClear();
  });

  it("0047-A3: skips same-cell and same-geometry moves and recomputes on a changed cell or geometry", () => {
    let currentGeometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
    const session = {
      geometry: () => currentGeometry,
      render: () => ({ text: "", owners: [] }),
    } as unknown as DiagramSession;
    const options = { ...baseOptions(currentGeometry), getSession: () => session };
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement();
    const mockedHover = vi.mocked(connectorHoverForCell);
    mockedHover.mockClear();
    const moveTo = (row: number, column: number): void => {
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(row, column) }),
        );
      });
    };

    moveTo(1, 2);
    expect(latest!.connectorHover?.snap).toBeNull();
    expect(mockedHover).toHaveBeenCalledTimes(1);

    // Same cell with a slightly different pixel point: no recomputation.
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointermove", {
          pointerId: 1,
          clientX: pointForCell(1, 2).clientX + 2,
          clientY: pointForCell(1, 2).clientY + 2,
        }),
      );
    });
    expect(mockedHover).toHaveBeenCalledTimes(1);

    // x-only change: recomputes and would reveal a missed x equality check.
    moveTo(1, 5);
    expect(latest!.connectorHover?.snap).toMatchObject({
      targetId: 1,
      anchor: "right",
      exact: true,
    });
    expect(mockedHover).toHaveBeenCalledTimes(2);

    // Same cell again: no recomputation.
    moveTo(1, 5);
    expect(mockedHover).toHaveBeenCalledTimes(2);

    // y-only change: recomputes and would reveal a missed y equality check.
    moveTo(3, 5);
    expect(latest!.connectorHover?.snap).toBeNull();
    expect(mockedHover).toHaveBeenCalledTimes(3);

    // Same cell again: no recomputation.
    moveTo(3, 5);
    expect(mockedHover).toHaveBeenCalledTimes(3);

    // Geometry reference change at the same cell: recomputes even with the same cell.
    currentGeometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
    moveTo(3, 5);
    expect(mockedHover).toHaveBeenCalledTimes(4);
  });

  it("0047-A3: ignores pointermove when the stage ref is null", () => {
    const options = baseOptions(boxGeometry({ x: 0, y: 0, width: 6, height: 3 }));
    const mockedHover = vi.mocked(connectorHoverForCell);
    mockedHover.mockClear();
    let latest: CanvasPointer | null = null;
    render(
      <NullStageHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement("null-stage");
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(1, 5) }),
      );
    });
    expect(latest!.connectorHover).toBeNull();
    expect(mockedHover).not.toHaveBeenCalled();
  });

  it("0047-A4: disabling hover clears state so it does not revive when re-enabled", () => {
    const geometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
    const options = baseOptions(geometry);
    let latest: CanvasPointer | null = null;
    const onRender = (pointer: CanvasPointer): void => {
      latest = pointer;
    };
    const { rerender } = render(<PointerHarness options={options} onRender={onRender} />);
    const stage = stageElement();
    const hover = (): void => {
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(1, 5) }),
        );
      });
    };

    hover();
    expect(latest!.connectorHover).not.toBeNull();

    // Tool switch away and back without a new move must not revive the preview.
    rerender(<PointerHarness options={{ ...options, activeTool: "select" }} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
    rerender(<PointerHarness options={options} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
    hover();
    expect(latest!.connectorHover).not.toBeNull();

    // Locking the canvas and unlocking again without a new move must not revive the preview.
    rerender(
      <PointerHarness options={{ ...options, mutationsLocked: true }} onRender={onRender} />,
    );
    expect(latest!.connectorHover).toBeNull();
    rerender(<PointerHarness options={options} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
    hover();
    expect(latest!.connectorHover).not.toBeNull();

    // Panning and stopping again without a new move must not revive the preview.
    const panningCamera = fakeCamera({ isPanning: true });
    rerender(
      <PointerHarness options={{ ...options, camera: panningCamera }} onRender={onRender} />,
    );
    expect(latest!.connectorHover).toBeNull();
    rerender(<PointerHarness options={options} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
    hover();
    expect(latest!.connectorHover).not.toBeNull();

    // Space pressed and released again without a new move must not revive the preview.
    const spaceCamera = fakeCamera({ isSpacePressed: true });
    rerender(<PointerHarness options={{ ...options, camera: spaceCamera }} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
    rerender(<PointerHarness options={options} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
  });

  it("0047-A4: defaults activeTool to select when omitted", () => {
    const options = baseOptions(boxGeometry({ x: 0, y: 0, width: 6, height: 3 }));
    delete options.activeTool;
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement();
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(1, 5) }),
      );
    });
    expect(latest!.connectorHover).toBeNull();
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 1, button: 0, ...pointForCell(1, 2) }),
      );
    });
    expect(latest!.pointerState.kind).toBe("idle");
  });

  it("0047-A4: pointerdown with a context-menu button clears hover and stays cleared", () => {
    const options = baseOptions(boxGeometry({ x: 0, y: 0, width: 6, height: 3 }));
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement();
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(1, 5) }),
      );
    });
    expect(latest!.connectorHover).not.toBeNull();
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointerdown", { pointerId: 1, button: 2, ...pointForCell(1, 5) }),
      );
    });
    expect(latest!.connectorHover).toBeNull();
    expect(latest!.pointerState.kind).toBe("idle");
  });

  it("0047-A4: native pointermove and pointercancel reach the consolidated callbacks during a drag", () => {
    const onToolChange = vi.fn();
    const options = {
      ...baseOptions(boxGeometry({ x: 0, y: 0, width: 6, height: 3 })),
      onToolChange,
    };
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement();
    const point = pointForCell(1, 5);
    act(() => {
      stage.dispatchEvent(createPointerEvent("pointerdown", { pointerId: 1, button: 0, ...point }));
    });
    expect(latest!.pointerState.kind).toBe("pendingCreate");
    const farPoint = pointForCell(3, 5);
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { pointerId: 1, ...farPoint }));
    });
    expect(latest!.pointerState.kind).toBe("draggingCreate");
    act(() => {
      window.dispatchEvent(
        createPointerEvent("pointercancel", { pointerId: 1, button: 0, ...farPoint }),
      );
    });
    expect(latest!.pointerState.kind).toBe("idle");
    expect(onToolChange).toHaveBeenCalledWith("select");
  });

  it("0047-A4 0052-A4: native pointerup finishes an active drag through the consolidated callbacks and keeps the creation tool", () => {
    const onToolChange = vi.fn();
    const options = {
      ...baseOptions(boxGeometry({ x: 0, y: 0, width: 6, height: 3 })),
      onToolChange,
    };
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement();
    const point = pointForCell(1, 5);
    act(() => {
      stage.dispatchEvent(createPointerEvent("pointerdown", { pointerId: 1, button: 0, ...point }));
    });
    expect(latest!.pointerState.kind).toBe("pendingCreate");
    const farPoint = pointForCell(3, 5);
    act(() => {
      window.dispatchEvent(createPointerEvent("pointermove", { pointerId: 1, ...farPoint }));
    });
    expect(latest!.pointerState.kind).toBe("draggingCreate");
    act(() => {
      window.dispatchEvent(
        createPointerEvent("pointerup", { pointerId: 1, button: 0, ...farPoint }),
      );
    });
    expect(latest!.pointerState.kind).toBe("idle");
    expect(onToolChange).not.toHaveBeenCalledWith("select");
  });

  const guardCases: ReadonlyArray<
    [string, (geometry: PictureGeometry) => Omit<CanvasPointerOptions, "stageRef">]
  > = [
    [
      "active tool is not connector",
      (geometry) => ({ ...baseOptions(geometry), activeTool: "select" as const }),
    ],
    ["mutations are locked", (geometry) => ({ ...baseOptions(geometry), mutationsLocked: true })],
    [
      "camera is panning",
      (geometry) => ({ ...baseOptions(geometry), camera: fakeCamera({ isPanning: true }) }),
    ],
    [
      "Space is pressed",
      (geometry) => ({ ...baseOptions(geometry), camera: fakeCamera({ isSpacePressed: true }) }),
    ],
  ];

  it.each(guardCases)(
    "0047-A4: pointermove is ignored while %s and does not revive hover",
    (_name, guardedOptions) => {
      const geometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
      let latest: CanvasPointer | null = null;
      const onRender = (pointer: CanvasPointer): void => {
        latest = pointer;
      };
      const { rerender } = render(
        <PointerHarness options={guardedOptions(geometry)} onRender={onRender} />,
      );
      const stage = stageElement();
      const mockedHover = vi.mocked(connectorHoverForCell);
      mockedHover.mockClear();
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(1, 5) }),
        );
      });
      expect(mockedHover).not.toHaveBeenCalled();
      expect(latest!.connectorHover).toBeNull();

      rerender(<PointerHarness options={baseOptions(geometry)} onRender={onRender} />);
      expect(latest!.connectorHover).toBeNull();
      expect(mockedHover).not.toHaveBeenCalled();
    },
  );

  it("0047-A4: clearing a null hover forgets the cached cell so the next move recomputes", () => {
    const geometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
    const options = baseOptions(geometry);
    let latest: CanvasPointer | null = null;
    render(
      <PointerHarness
        options={options}
        onRender={(pointer) => {
          latest = pointer;
        }}
      />,
    );
    const stage = stageElement();
    const mockedHover = vi.mocked(connectorHoverForCell);
    mockedHover.mockClear();
    const moveTo = (row: number, column: number): void => {
      act(() => {
        stage.dispatchEvent(
          createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(row, column) }),
        );
      });
    };

    moveTo(10, 20);
    expect(latest!.connectorHover).toBeNull();
    expect(mockedHover).toHaveBeenCalledTimes(1);

    fireEvent.pointerOut(stage, { relatedTarget: document.body, pointerId: 1 });
    moveTo(10, 20);
    expect(latest!.connectorHover).toBeNull();
    expect(mockedHover).toHaveBeenCalledTimes(2);
  });

  it("0047-A2: reads geometry only for an unlocked connector idle pointer without selection", () => {
    const geometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
    const geometrySpy = vi.fn(() => geometry);
    const session = {
      geometry: geometrySpy,
      render: () => ({ text: "", owners: [] }),
    } as unknown as DiagramSession;
    const options = { ...baseOptions(geometry), getSession: () => session };
    const renderPointer = (
      overrides: Partial<Omit<CanvasPointerOptions, "stageRef">>,
    ): { latest: CanvasPointer | null; unmount: () => void } => {
      let latest: CanvasPointer | null = null;
      const { unmount } = render(
        <PointerHarness
          options={{ ...options, ...overrides }}
          onRender={(pointer) => {
            latest = pointer;
          }}
        />,
      );
      return { latest, unmount };
    };

    const select = renderPointer({ activeTool: "select" });
    expect(geometrySpy).not.toHaveBeenCalled();
    expect(select.latest!.effectiveGeometry).toBeNull();
    select.unmount();

    geometrySpy.mockClear();
    const locked = renderPointer({ activeTool: "connector", mutationsLocked: true });
    expect(geometrySpy).not.toHaveBeenCalled();
    expect(locked.latest!.effectiveGeometry).toBeNull();
    locked.unmount();

    geometrySpy.mockClear();
    const connector = renderPointer({ activeTool: "connector", mutationsLocked: false });
    expect(geometrySpy).toHaveBeenCalled();
    expect(connector.latest!.effectiveGeometry).not.toBeNull();
    connector.unmount();
  });

  it("0047-A4: a camera change clears hover without a pointer move", () => {
    const geometry = boxGeometry({ x: 0, y: 0, width: 6, height: 3 });
    const options = baseOptions(geometry);
    let latest: CanvasPointer | null = null;
    const onRender = (pointer: CanvasPointer): void => {
      latest = pointer;
    };
    const { rerender } = render(<PointerHarness options={options} onRender={onRender} />);
    const stage = stageElement();
    act(() => {
      stage.dispatchEvent(
        createPointerEvent("pointermove", { pointerId: 1, ...pointForCell(1, 5) }),
      );
    });
    expect(latest!.connectorHover).not.toBeNull();
    const nextCamera = fakeCamera();
    nextCamera.camera.panX = 10;
    rerender(<PointerHarness options={{ ...options, camera: nextCamera }} onRender={onRender} />);
    expect(latest!.connectorHover).toBeNull();
  });
});
