import { describe, expect, it, vi } from "vitest";
import type { DescriptionConnectorShape, DescriptionShape } from "../session/diagram-session.ts";
import {
  canStartEndpointPick,
  reconcileAddConnectorMode,
  reconcileEndpointPick,
} from "./pick-mode.ts";

const BOX_ONE = {
  kind: "box",
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 4, height: 3 },
  stroke: "light",
} as const;

const BOX_TWO = {
  kind: "box",
  id: 2,
  at: { x: 10, y: 0 },
  size: { width: 4, height: 3 },
  stroke: "light",
} as const;

const LINE_TWO = {
  kind: "line",
  id: 2,
  at: { x: 10, y: 0 },
  len: 4,
  orientation: "vertical",
  stroke: "light",
} as const;

function connectorWith(kind: "attach" | "retarget" | "point"): DescriptionConnectorShape {
  return {
    kind: "connector",
    id: 3,
    from:
      kind === "attach"
        ? {
            at: { kind: "point", x: 2, y: 2 },
            leaving: "right",
            terminal: { kind: "arm" },
          }
        : {
            at: { kind: "reference", shape: 1, anchor: "right" },
            terminal: { kind: "arm" },
          },
    to:
      kind === "retarget"
        ? {
            at: { kind: "point", x: 5, y: 2 },
            leaving: "left",
            terminal: { kind: "symbol", style: "solid" },
          }
        : {
            at: { kind: "reference", shape: 2, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
    stroke: "light",
  };
}

describe("reconcileAddConnectorMode", () => {
  it("cancels when the description is unreadable", () => {
    expect(reconcileAddConnectorMode(null, 1)).toBe("cancel");
  });

  it("cancels when fewer than two boxes remain", () => {
    expect(reconcileAddConnectorMode([], 1)).toBe("cancel");
    expect(reconcileAddConnectorMode([BOX_ONE], 1)).toBe("cancel");
    expect(reconcileAddConnectorMode([BOX_ONE, LINE_TWO], null)).toBe("cancel");
  });

  it("clears the source when it is gone but at least two boxes remain", () => {
    expect(reconcileAddConnectorMode([BOX_ONE, BOX_TWO], 9)).toBe("clearSource");
  });

  it("keeps the mode when the source is present or not yet chosen", () => {
    expect(reconcileAddConnectorMode([BOX_ONE, BOX_TWO], 1)).toBe("keep");
    expect(reconcileAddConnectorMode([BOX_ONE, BOX_TWO], null)).toBe("keep");
  });
});

describe("reconcileEndpointPick", () => {
  const attachPick = { connectorId: 3, end: "from" as const, mode: "attach" as const };
  const retargetPick = { connectorId: 3, end: "from" as const, mode: "retarget" as const };

  it("does nothing without a pick", () => {
    expect(reconcileEndpointPick(null, 1, "keep", () => [])).toBe(false);
  });

  it("cancels a whole step or a follow to another shape without describing", () => {
    const describeShapes = vi.fn(() => [BOX_ONE, BOX_TWO]);
    expect(reconcileEndpointPick(attachPick, "whole", "follow", describeShapes)).toBe(true);
    expect(reconcileEndpointPick(attachPick, 1, "follow", describeShapes)).toBe(true);
    expect(describeShapes).not.toHaveBeenCalled();
  });

  it("cancels when the picked connector is unreadable or gone", () => {
    expect(reconcileEndpointPick(attachPick, 3, "follow", () => null)).toBe(true);
    expect(
      reconcileEndpointPick(
        attachPick,
        3,
        "follow",
        () => [BOX_ONE, BOX_TWO] as readonly DescriptionShape[],
      ),
    ).toBe(true);
    expect(
      reconcileEndpointPick(
        attachPick,
        1,
        "keep",
        () => [BOX_ONE, BOX_TWO] as readonly DescriptionShape[],
      ),
    ).toBe(true);
  });

  it("keeps an attach pick only while the endpoint is a point and a target exists", () => {
    const free = connectorWith("attach");
    expect(
      reconcileEndpointPick(attachPick, 3, "follow", () => [BOX_ONE, free] as DescriptionShape[]),
    ).toBe(false);
    expect(
      reconcileEndpointPick(attachPick, 3, "follow", () => [free] as readonly DescriptionShape[]),
    ).toBe(true);
    expect(
      reconcileEndpointPick(
        attachPick,
        3,
        "follow",
        () => [BOX_ONE, connectorWith("point")] as readonly DescriptionShape[],
      ),
    ).toBe(true);
  });

  it("keeps a retarget pick only while the endpoint is a reference and another target exists", () => {
    expect(
      reconcileEndpointPick(
        retargetPick,
        3,
        "follow",
        () => [BOX_ONE, connectorWith("retarget")] as readonly DescriptionShape[],
      ),
    ).toBe(true);
    expect(
      reconcileEndpointPick(
        retargetPick,
        3,
        "follow",
        () => [BOX_ONE, connectorWith("attach")] as readonly DescriptionShape[],
      ),
    ).toBe(true);
    expect(
      reconcileEndpointPick(
        retargetPick,
        3,
        "follow",
        () => [BOX_ONE, BOX_TWO, connectorWith("point")] as readonly DescriptionShape[],
      ),
    ).toBe(false);
  });
});

describe("canStartEndpointPick", () => {
  it("rejects a missing or non-connector selection", () => {
    expect(canStartEndpointPick(null, "from", "attach", [BOX_ONE])).toBe(false);
    expect(canStartEndpointPick(BOX_ONE, "from", "attach", [BOX_ONE])).toBe(false);
  });

  it("requires a point endpoint and a target for attach", () => {
    const free = connectorWith("attach");
    expect(canStartEndpointPick(free, "from", "attach", [])).toBe(false);
    expect(canStartEndpointPick(free, "from", "attach", [BOX_ONE])).toBe(true);
    expect(canStartEndpointPick(free, "from", "retarget", [BOX_ONE])).toBe(false);
  });

  it("requires a reference endpoint and another target for retarget", () => {
    const attached = connectorWith("point");
    expect(canStartEndpointPick(attached, "from", "retarget", [BOX_ONE])).toBe(false);
    expect(canStartEndpointPick(attached, "from", "retarget", [BOX_ONE, BOX_TWO])).toBe(true);
    expect(canStartEndpointPick(attached, "from", "retarget", [BOX_ONE, LINE_TWO])).toBe(true);
    expect(canStartEndpointPick(attached, "from", "attach", [BOX_ONE, BOX_TWO])).toBe(false);
  });
});
