import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import { CanvasOverlay } from "./CanvasOverlay.tsx";
import type { PointerState } from "./pointer-machine.ts";
import { IDLE_POINTER_STATE } from "./pointer-machine.ts";

const CAMERA = { panX: 0, panY: 0, zoomIndex: 2 };
const METRICS = { charWidth: 10, lineHeight: 20 };
const STAGE = { width: 1000, height: 600 };

const BOX_GEOMETRY = createPictureGeometry([
  {
    id: 1,
    kind: "box",
    bounds: { x: 2, y: 1, width: 4, height: 3 },
    anchors: [] as never,
  },
]);

const HORIZONTAL_LINE_GEOMETRY = createPictureGeometry([
  {
    id: 2,
    kind: "line",
    bounds: { x: 3, y: 2, width: 5, height: 1 },
    orientation: "horizontal",
    anchors: [] as never,
  },
]);

const VERTICAL_LINE_GEOMETRY = createPictureGeometry([
  {
    id: 3,
    kind: "line",
    bounds: { x: 1, y: 4, width: 1, height: 4 },
    orientation: "vertical",
    anchors: [] as never,
  },
]);

const CONNECTOR_GEOMETRY = createPictureGeometry([
  { id: 4, kind: "connector", from: null, to: null },
]);

function renderOverlay(
  geometry: Parameters<typeof createPictureGeometry>[0] | null,
  selectedShapeId: number | null,
  pointerState: PointerState = IDLE_POINTER_STATE,
) {
  return render(
    <CanvasOverlay
      camera={CAMERA}
      metrics={METRICS}
      stageSize={STAGE}
      geometry={geometry === null ? null : createPictureGeometry(geometry)}
      selectedShapeId={selectedShapeId}
      pointerState={pointerState}
    />,
  );
}

describe("CanvasOverlay (spec 0043)", () => {
  it("0043-A1: renders nothing without geometry and no frame without a selected shape", () => {
    const { container } = renderOverlay(null, null);
    expect(container.innerHTML).toBe("");

    const { container: unselected } = renderOverlay(BOX_GEOMETRY.all(), null);
    expect(screen.getByTestId("canvas-overlay")).toBeTruthy();
    expect(unselected.querySelector("svg")?.style.pointerEvents ?? "").toBe("");
    expect(unselected.querySelector("[data-overlay-frame]")).toBeNull();
    expect(unselected.querySelector("[data-handle]")).toBeNull();
  });

  it("0043-A1: projects a box frame and four corner handles with screen-space 8x8 rects", () => {
    const { container } = renderOverlay(BOX_GEOMETRY.all(), 1);
    const frame = container.querySelector("[data-overlay-frame]");
    expect(frame?.getAttribute("data-overlay-frame")).toBe("box");
    expect(frame?.getAttribute("x")).toBe("20");
    expect(frame?.getAttribute("y")).toBe("20");
    expect(frame?.getAttribute("width")).toBe("40");
    expect(frame?.getAttribute("height")).toBe("60");

    const handles = Array.from(container.querySelectorAll("[data-handle]"));
    expect(handles.map((handle) => handle.getAttribute("data-handle"))).toEqual([
      "nw",
      "ne",
      "sw",
      "se",
    ]);
    const nw = handles[0];
    expect(nw?.getAttribute("width")).toBe("8");
    expect(nw?.getAttribute("height")).toBe("8");
    expect(nw?.getAttribute("x")).toBe("21");
    expect(nw?.getAttribute("y")).toBe("26");

    const edges = Array.from(container.querySelectorAll("[data-edge]"));
    expect(edges.map((edge) => edge.getAttribute("data-edge"))).toEqual(["n", "e", "s", "w"]);
    expect(container.querySelectorAll("[data-anchor], [data-terminal]")).toHaveLength(0);
    expect(container.querySelector("[data-testid='drag-badge']")).toBeNull();
  });

  it("0043-A1: projects a horizontal line frame with w/e endpoints and no edge zones", () => {
    const { container } = renderOverlay(HORIZONTAL_LINE_GEOMETRY.all(), 2);
    const frame = container.querySelector("[data-overlay-frame]");
    expect(frame?.getAttribute("data-overlay-frame")).toBe("line");
    expect(frame?.getAttribute("x")).toBe("30");
    expect(frame?.getAttribute("y")).toBe("40");
    expect(frame?.getAttribute("width")).toBe("50");
    expect(frame?.getAttribute("height")).toBe("20");
    expect(
      Array.from(container.querySelectorAll("[data-handle]")).map((h) =>
        h.getAttribute("data-handle"),
      ),
    ).toEqual(["w", "e"]);
    expect(container.querySelectorAll("[data-edge]")).toHaveLength(0);
  });

  it("0043-A1: projects a vertical line frame with n/s endpoints", () => {
    const { container } = renderOverlay(VERTICAL_LINE_GEOMETRY.all(), 3);
    expect(
      Array.from(container.querySelectorAll("[data-handle]")).map((h) =>
        h.getAttribute("data-handle"),
      ),
    ).toEqual(["n", "s"]);
  });

  it("0043-A1: draws no frame or handles for a selected connector or a missing shape", () => {
    const { container: connector } = renderOverlay(CONNECTOR_GEOMETRY.all(), 4);
    expect(connector.querySelector("[data-overlay-frame]")).toBeNull();
    expect(connector.querySelector("[data-handle]")).toBeNull();

    const { container: missing } = renderOverlay(BOX_GEOMETRY.all(), 99);
    expect(missing.querySelector("[data-overlay-frame]")).toBeNull();
  });

  it("0043-A2 0043-A4: shows the drag badge only during an active drag, flipped near edges", () => {
    const draggingMove: PointerState = {
      kind: "draggingMove",
      pointerId: 1,
      shapeId: 1,
      moveKind: "shape",
      startBounds: { x: 2, y: 1, width: 4, height: 3 },
      startCell: { x: 2, y: 1 },
      currentCell: { x: 12, y: 4 },
      pointerPoint: { x: 990, y: 590 },
      status: "applied",
      command: { kind: "move", id: 1, by: { dx: 10, dy: 3 } },
      preview: null,
    };
    const { container } = renderOverlay(BOX_GEOMETRY.all(), 1, draggingMove);
    const badge = screen.getByTestId("drag-badge");
    expect(badge.textContent).toBe("(12, 4)");
    expect(badge.getAttribute("data-flip-x")).toBe("true");
    expect(badge.getAttribute("data-flip-y")).toBe("true");

    const draggingResize: PointerState = {
      kind: "draggingResize",
      pointerId: 1,
      shapeId: 1,
      handle: "se",
      selection: { kind: "box", bounds: { x: 2, y: 1, width: 4, height: 3 }, orientation: null },
      startCell: { x: 5, y: 3 },
      currentCell: { x: 7, y: 4 },
      pointerPoint: { x: 100, y: 100 },
      status: "invalid",
      command: {
        kind: "resize",
        id: 1,
        by: { dx: 2, dy: 1 },
      },
      preview: null,
    };
    renderOverlay(BOX_GEOMETRY.all(), 1, draggingResize);
    const resizeBadges = screen.getAllByTestId("drag-badge");
    const resizeBadge = resizeBadges[resizeBadges.length - 1];
    expect(resizeBadge?.textContent).toBe("6 × 4");
    expect(resizeBadge?.className).toContain("is-invalid");
    expect(container).toBeTruthy();
  });
});
