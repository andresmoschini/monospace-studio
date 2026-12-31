import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createPictureGeometry } from "../session/picture-geometry.ts";
import { CanvasOverlay } from "./CanvasOverlay.tsx";
import { buildConnectorCreationPlan } from "./pointer-creation.ts";
import { connectorHoverForCell } from "./connector-snap.ts";
import type { ConnectorHoverPreview } from "./connector-snap.ts";
import type {
  DraggingCreateState,
  DraggingTerminalState,
  PointerState,
} from "./pointer-machine.ts";
import { IDLE_POINTER_STATE } from "./pointer-machine.ts";

const CAMERA = { panX: 0, panY: 0, zoomIndex: 2 };
const METRICS = { charWidth: 10, lineHeight: 20 };
const STAGE = { width: 1000, height: 600 };

function renderOverlay(
  geometry: Parameters<typeof createPictureGeometry>[0] | null,
  selectedShapeId: number | null,
  pointerState: PointerState = IDLE_POINTER_STATE,
  connectorHover: ConnectorHoverPreview | null = null,
  stageSize: { width: number; height: number } = STAGE,
) {
  return render(
    <CanvasOverlay
      camera={CAMERA}
      metrics={METRICS}
      stageSize={stageSize}
      geometry={geometry === null ? null : createPictureGeometry(geometry)}
      selectedShapeId={selectedShapeId}
      pointerState={pointerState}
      connectorHover={connectorHover}
    />,
  );
}

const RESOLVED_CONNECTOR = [
  {
    id: 4,
    kind: "connector" as const,
    from: { terminalCell: { x: 5, y: 1 }, anchorCell: { x: 4, y: 1 }, leaving: "right" as const },
    to: { terminalCell: { x: 12, y: 4 }, anchorCell: null, leaving: "left" as const },
  },
];

const CREATION_BOXES = [
  {
    id: 1,
    kind: "box" as const,
    bounds: { x: 0, y: 0, width: 5, height: 3 },
    anchors: [
      { anchor: "top" as const, cell: { x: 2, y: 0 }, leaving: "up" as const },
      { anchor: "right" as const, cell: { x: 4, y: 1 }, leaving: "right" as const },
      { anchor: "bottom" as const, cell: { x: 2, y: 2 }, leaving: "down" as const },
      { anchor: "left" as const, cell: { x: 0, y: 1 }, leaving: "left" as const },
    ] as never,
  },
  {
    id: 2,
    kind: "box" as const,
    bounds: { x: 12, y: 0, width: 5, height: 3 },
    anchors: [
      { anchor: "top" as const, cell: { x: 14, y: 0 }, leaving: "up" as const },
      { anchor: "right" as const, cell: { x: 16, y: 1 }, leaving: "right" as const },
      { anchor: "bottom" as const, cell: { x: 14, y: 2 }, leaving: "down" as const },
      { anchor: "left" as const, cell: { x: 12, y: 1 }, leaving: "left" as const },
    ] as never,
  },
];

function creationState(connectorPlan: DraggingCreateState["connectorPlan"]): DraggingCreateState {
  return {
    kind: "draggingCreate",
    pointerId: 1,
    tool: "connector",
    startClient: { x: 0, y: 0 },
    startCell: { x: 4, y: 1 },
    currentCell: { x: 12, y: 1 },
    pointerPoint: { x: 25, y: 30 },
    status: "applied",
    command: null,
    preview: null,
    connectorPlan,
  };
}

function terminalState(overrides: Partial<DraggingTerminalState> = {}): DraggingTerminalState {
  return {
    kind: "draggingTerminal",
    pointerId: 1,
    shapeId: 4,
    end: "from",
    original: null,
    startCell: { x: 12, y: 4 },
    currentCell: { x: 2, y: 1 },
    pointerPoint: { x: 25, y: 30 },
    status: "applied",
    command: null,
    preview: null,
    snap: null,
    noop: false,
    nearby: [],
    ...overrides,
  };
}

describe("CanvasOverlay — connector terminals (spec 0044)", () => {
  it("0050-A5: labels each resolved terminal and joins the shifted terminal to its anchor", () => {
    const { container } = renderOverlay(RESOLVED_CONNECTOR, 4);
    const labels = [...container.querySelectorAll("[data-terminal-label]")];
    expect(
      labels.map((label) => [label.getAttribute("data-terminal-label"), label.textContent]),
    ).toEqual([
      ["from", "From"],
      ["to", "To"],
    ]);
    expect(labels[0]?.getAttribute("x")).toBe("63");
    const guides = container.querySelectorAll("[data-anchor-guide]");
    expect(guides).toHaveLength(1);
    const guide = guides[0];
    expect(guide?.getAttribute("data-anchor-guide")).toBe("from");
    expect(guide?.getAttribute("stroke-dasharray")).toBe("2 2");
    expect(["x1", "y1", "x2", "y2"].map((attribute) => guide?.getAttribute(attribute))).toEqual([
      "45",
      "30",
      "55",
      "30",
    ]);
  });

  it("0044-A1: draws filled/hollow terminal handles and an anchor ring without a box frame", () => {
    const { container } = renderOverlay(RESOLVED_CONNECTOR, 4);
    expect(container.querySelector("[data-overlay-frame]")).toBeNull();
    expect(container.querySelector("[data-handle]")).toBeNull();

    const from = container.querySelector('[data-terminal="from"]');
    const to = container.querySelector('[data-terminal="to"]');
    expect(from?.getAttribute("data-filled")).toBe("true");
    expect(from?.getAttribute("cx")).toBe("55");
    expect(from?.getAttribute("cy")).toBe("30");
    expect(to?.getAttribute("data-filled")).toBe("false");
    expect(to?.getAttribute("cx")).toBe("125");
    expect(to?.getAttribute("cy")).toBe("90");

    const rings = container.querySelectorAll("[data-anchor-ring]");
    expect(rings).toHaveLength(1);
    expect(rings[0]?.getAttribute("data-anchor-ring")).toBe("from");
    expect(rings[0]?.getAttribute("cx")).toBe("45");
    expect(rings[0]?.getAttribute("cy")).toBe("30");
  });

  it("0044-A1: tolerates missing endpoints and skips the ring when anchor equals terminal", () => {
    const { container } = renderOverlay(
      [
        {
          id: 4,
          kind: "connector",
          from: null,
          to: { terminalCell: { x: 3, y: 2 }, anchorCell: { x: 3, y: 2 }, leaving: "left" },
        },
      ],
      4,
    );
    expect(container.querySelector('[data-terminal="from"]')).toBeNull();
    expect(container.querySelector('[data-terminal="to"]')?.getAttribute("data-filled")).toBe(
      "true",
    );
    expect(container.querySelector("[data-anchor-ring]")).toBeNull();
    expect(container.querySelectorAll("[data-near-anchor]")).toHaveLength(0);
    expect(container.querySelector("[data-anchor-guide]")).toBeNull();
    expect(container.querySelectorAll("[data-terminal-label]")).toHaveLength(1);
    expect(container.querySelector('[data-terminal-label="to"]')?.textContent).toBe("To");
  });

  it("0044-A5: highlights nearby anchors and marks the snapped anchor only for valid targets", () => {
    const geometry = [
      ...RESOLVED_CONNECTOR,
      {
        id: 1,
        kind: "box" as const,
        bounds: { x: 1, y: 0, width: 4, height: 3 },
        anchors: [
          { anchor: "top" as const, cell: { x: 2, y: 1 }, leaving: "up" as const },
          { anchor: "right" as const, cell: { x: 5, y: 2 }, leaving: "right" as const },
        ] as never,
      },
    ];
    const nearby = [
      { targetId: 1, anchor: "top" as const, cell: { x: 2, y: 1 }, leaving: "up" as const },
      { targetId: 1, anchor: "right" as const, cell: { x: 5, y: 2 }, leaving: "right" as const },
      { targetId: 2, anchor: "top" as const, cell: { x: 8, y: 1 }, leaving: "up" as const },
    ];
    const snap = { targetId: 1, anchor: "top" as const, cell: { x: 2, y: 1 }, exact: true };

    const { container, rerender } = renderOverlay(geometry, 4, terminalState({ nearby, snap }));
    expect(container.querySelector("[data-testid='canvas-overlay']")).toBeTruthy();
    const near = container.querySelectorAll("[data-near-anchor]");
    expect(near).toHaveLength(3);
    expect(container.querySelector('[data-snap-anchor="1-top"]')).toBeTruthy();
    expect(container.querySelector('[data-snap-anchor="1-right"]')).toBeNull();
    expect(container.querySelector('[data-snap-anchor="2-top"]')).toBeNull();
    expect(container.querySelector('[data-snap-anchor="1-top"]')?.getAttribute("r")).toBe("5");
    expect(container.querySelector('[data-near-anchor="1-right"]')?.getAttribute("r")).toBe("3");
    const outline = container.querySelector('[data-snap-target-outline="1"]');
    expect(
      ["x", "y", "width", "height"].map((attribute) => outline?.getAttribute(attribute)),
    ).toEqual(["10", "0", "40", "60"]);

    rerender(
      <CanvasOverlay
        camera={CAMERA}
        metrics={METRICS}
        stageSize={STAGE}
        geometry={createPictureGeometry(geometry)}
        selectedShapeId={4}
        pointerState={terminalState({ nearby, snap, status: "invalid" })}
      />,
    );
    expect(container.querySelector("[data-snap-anchor]")).toBeNull();
    expect(container.querySelector("[data-snap-target-outline]")).toBeNull();
    expect(container.querySelectorAll("[data-near-anchor]")).toHaveLength(3);
  });

  it("0045-A5: illuminates nearby and snapped anchors during a connector creation drag", () => {
    const plan = buildConnectorCreationPlan(
      createPictureGeometry(CREATION_BOXES),
      { x: 4, y: 1 },
      { x: 12, y: 1 },
    );
    expect(plan.invalid).toBe(false);
    const { container } = renderOverlay(CREATION_BOXES, null, creationState(plan));
    expect(container.querySelector('[data-snap-anchor="1-right"]')).toBeTruthy();
    expect(container.querySelector('[data-snap-anchor="2-left"]')).toBeTruthy();
    expect(container.querySelectorAll("[data-near-anchor]").length).toBeGreaterThan(0);
    expect(container.querySelector('[data-snap-target-outline="2"]')).not.toBeNull();
    expect(container.querySelectorAll("[data-snap-target-outline]")).toHaveLength(1);
  });

  it("0047-A2: renders idle hover rings and the snap highlight without a drag badge", () => {
    const geometry = createPictureGeometry(CREATION_BOXES);
    const hover = connectorHoverForCell(geometry, { x: 4, y: 1 });
    expect(hover?.snap).toMatchObject({ targetId: 1, anchor: "right", exact: true });
    const { container } = renderOverlay(CREATION_BOXES, null, IDLE_POINTER_STATE, hover);
    expect(container.querySelectorAll("[data-near-anchor]")).toHaveLength(4);
    const snap = container.querySelector('[data-snap-anchor="1-right"]');
    expect(snap?.getAttribute("r")).toBe("5");
    expect(container.querySelector('[data-near-anchor="1-top"]')?.getAttribute("r")).toBe("3");
    expect(container.querySelector('[data-testid="drag-badge"]')).toBeNull();
    expect(container.querySelector("[data-snap-target-outline]")).toBeNull();
  });

  it("0047-A2: renders no hover rings on idle when connectorHover is null", () => {
    const { container } = renderOverlay(CREATION_BOXES, null, IDLE_POINTER_STATE, null);
    expect(container.querySelectorAll("[data-near-anchor]")).toHaveLength(0);
    expect(container.querySelector("[data-snap-anchor]")).toBeNull();
    expect(container.querySelectorAll("circle")).toHaveLength(0);
  });

  it("0047-A2: hides snap highlights for an invalid connector creation preview", () => {
    const plan = buildConnectorCreationPlan(
      createPictureGeometry(CREATION_BOXES),
      { x: 4, y: 1 },
      { x: 4, y: 1 },
    );
    expect(plan.invalid).toBe(true);
    const state = { ...creationState(plan), status: "invalid" as const };
    const { container } = renderOverlay(CREATION_BOXES, null, state);
    expect(container.querySelectorAll("[data-near-anchor]").length).toBeGreaterThan(0);
    expect(container.querySelector("[data-snap-anchor]")).toBeNull();
  });

  it("0050-A7: constrains descriptive invalid badges to the stage width and places them near the pointer", () => {
    const geometry = createPictureGeometry(CREATION_BOXES);
    const plan = buildConnectorCreationPlan(geometry, { x: 4, y: 1 }, { x: 4, y: 1 });
    expect(plan.invalid).toBe(true);
    const invalidCreate = { ...creationState(plan), status: "invalid" as const };

    const wide = renderOverlay(CREATION_BOXES, null, invalidCreate, null, {
      width: 400,
      height: 600,
    });
    const wideBadge = wide.container.querySelector('[data-testid="drag-badge"]');
    expect(wideBadge?.textContent).toBe("Same anchor — pick another target");
    expect((wideBadge as HTMLElement).style.maxWidth).toBe("288px");
    expect((wideBadge as HTMLElement).style.left).toBe("37px");
    expect((wideBadge as HTMLElement).style.top).toBe("44px");
    expect(wideBadge?.getAttribute("data-flip-x")).toBeNull();

    const medium = renderOverlay(CREATION_BOXES, null, invalidCreate, null, {
      width: 200,
      height: 600,
    });
    const mediumBadge = medium.container.querySelector('[data-testid="drag-badge"]');
    expect((mediumBadge as HTMLElement).style.maxWidth).toBe("176px");
    expect((mediumBadge as HTMLElement).style.left).toBe("0px");
    expect((mediumBadge as HTMLElement).style.top).toBe("44px");
    expect(mediumBadge?.getAttribute("data-flip-x")).toBe("true");

    const narrow = renderOverlay(CREATION_BOXES, null, invalidCreate, null, {
      width: 20,
      height: 600,
    });
    const narrowBadge = narrow.container.querySelector('[data-testid="drag-badge"]');
    expect((narrowBadge as HTMLElement).style.maxWidth).toBe("1px");
    expect((narrowBadge as HTMLElement).style.left).toBe("12px");
    expect((narrowBadge as HTMLElement).style.top).toBe("44px");

    const terminal = renderOverlay(
      CREATION_BOXES,
      null,
      terminalState({ status: "invalid", invalidReason: "same" }),
      null,
      { width: 400, height: 600 },
    );
    const terminalBadge = terminal.container.querySelector('[data-testid="drag-badge"]');
    expect(terminalBadge?.className).toContain("is-invalid");
    expect((terminalBadge as HTMLElement).style.maxWidth).toBe("288px");
  });

  it("0050-A7: leaves maxWidth unset for non-descriptive badges", () => {
    const invalidBox = { ...creationState(null), status: "invalid" as const };
    const invalid = renderOverlay(CREATION_BOXES, null, invalidBox, null, {
      width: 400,
      height: 600,
    });
    const invalidBadge = invalid.container.querySelector('[data-testid="drag-badge"]');
    expect(invalidBadge?.textContent).toBe("invalid");
    expect((invalidBadge as HTMLElement).style.maxWidth).toBe("");
    expect((invalidBadge as HTMLElement).style.left).toBe("37px");
    expect((invalidBadge as HTMLElement).style.top).toBe("44px");

    const appliedTerminal = renderOverlay(
      CREATION_BOXES,
      null,
      terminalState({ status: "applied" }),
      null,
      { width: 400, height: 600 },
    );
    const appliedTerminalBadge = appliedTerminal.container.querySelector(
      '[data-testid="drag-badge"]',
    );
    expect((appliedTerminalBadge as HTMLElement).style.maxWidth).toBe("");

    const plan = buildConnectorCreationPlan(
      createPictureGeometry(CREATION_BOXES),
      { x: 4, y: 1 },
      { x: 12, y: 1 },
    );
    expect(plan.invalid).toBe(false);
    const appliedCreate = renderOverlay(CREATION_BOXES, null, creationState(plan), null, {
      width: 400,
      height: 600,
    });
    const appliedCreateBadge = appliedCreate.container.querySelector('[data-testid="drag-badge"]');
    expect((appliedCreateBadge as HTMLElement).style.maxWidth).toBe("");

    const invalidResize: PointerState = {
      kind: "draggingResize",
      pointerId: 1,
      shapeId: 1,
      handle: "se",
      selection: {
        kind: "box",
        bounds: { x: 0, y: 0, width: 5, height: 3 },
        orientation: null,
      },
      startCell: { x: 4, y: 2 },
      currentCell: { x: 5, y: 3 },
      pointerPoint: { x: 25, y: 30 },
      status: "invalid",
      command: { kind: "resize", id: 1, by: { dx: 1, dy: 1 } },
      preview: null,
    };
    const resize = renderOverlay(CREATION_BOXES, 1, invalidResize, null, {
      width: 400,
      height: 600,
    });
    const resizeBadge = resize.container.querySelector('[data-testid="drag-badge"]');
    expect(resizeBadge?.className).toContain("is-invalid");
    expect((resizeBadge as HTMLElement).style.maxWidth).toBe("");

    const pendingCreate = { ...creationState(null), status: "pending" as const };
    const pending = renderOverlay(CREATION_BOXES, null, pendingCreate);
    expect(pending.container.querySelector('[data-testid="drag-badge"]')).toBeNull();
  });

  it("0047-A2: renders idle hover nearby anchors without a snap highlight", () => {
    const geometry = createPictureGeometry(CREATION_BOXES);
    const hover = connectorHoverForCell(geometry, { x: 2, y: 1 });
    expect(hover).not.toBeNull();
    expect(hover?.snap).toBeNull();
    expect(hover?.nearby.length ?? 0).toBeGreaterThan(0);
    const { container } = renderOverlay(CREATION_BOXES, null, IDLE_POINTER_STATE, hover);
    expect(container.querySelectorAll("[data-near-anchor]").length).toBeGreaterThan(0);
    expect(container.querySelector("[data-snap-anchor]")).toBeNull();
  });
});
