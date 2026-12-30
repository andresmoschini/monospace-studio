import type { DescriptionShape } from "../session/diagram-session.ts";
import type { ConnectorEnd, EndpointPickMode } from "./connector-endpoint.ts";
import { isAttachableTargetShape } from "./connector-endpoint.ts";

// Pure pick-mode decisions: whether a recorded step keeps or cancels an endpoint pick mode, and
// whether an endpoint toggle may start a pick at all.

export interface EndpointPickTarget {
  connectorId: number;
  end: ConnectorEnd;
  mode: EndpointPickMode;
}

export function hasAttachableTarget(shapes: readonly DescriptionShape[]): boolean {
  return shapes.some((shape) => isAttachableTargetShape(shape));
}

export function hasOtherAttachableTarget(
  shapes: readonly DescriptionShape[],
  currentTarget: number,
): boolean {
  return shapes.some((shape) => isAttachableTargetShape(shape) && shape.id !== currentTarget);
}

function endpointPickStillValid(
  pick: EndpointPickTarget,
  shapes: readonly DescriptionShape[] | null,
): boolean {
  if (shapes === null) {
    return false;
  }
  const connector = shapes.find((shape) => shape.id === pick.connectorId);
  if (connector === undefined || connector.kind !== "connector") {
    return false;
  }
  const endpoint = connector[pick.end];
  if (pick.mode === "attach") {
    return endpoint.at.kind === "point" && hasAttachableTarget(shapes);
  }
  if (endpoint.at.kind !== "reference") {
    return false;
  }
  return hasOtherAttachableTarget(shapes, endpoint.at.shape);
}

export function reconcileEndpointPick(
  pick: EndpointPickTarget | null,
  touched: number | "whole",
  selection: "keep" | "follow",
  describeShapes: () => readonly DescriptionShape[] | null,
): boolean {
  if (pick === null) {
    return false;
  }
  if (touched === "whole") {
    return true;
  }
  if (selection === "follow" && touched !== pick.connectorId) {
    return true;
  }
  return !endpointPickStillValid(pick, describeShapes());
}

export function canStartEndpointPick(
  selected: DescriptionShape | null,
  end: ConnectorEnd,
  mode: EndpointPickMode,
  shapes: readonly DescriptionShape[],
): boolean {
  if (selected === null || selected.kind !== "connector") {
    return false;
  }
  const endpoint = selected[end];
  if (mode === "attach") {
    return endpoint.at.kind === "point" && hasAttachableTarget(shapes);
  }
  if (endpoint.at.kind !== "reference") {
    return false;
  }
  return hasOtherAttachableTarget(shapes, endpoint.at.shape);
}
