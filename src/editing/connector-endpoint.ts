import type {
  Anchor,
  Command,
  Delta,
  DescriptionConnectorShape,
  DescriptionShape,
  Direction,
  End,
  Terminal,
} from "../session/diagram-session.ts";

// Pure connector-endpoint domain: what an endpoint is, which shapes it may attach to, and the
// command builders that change it. The `<select>` labels and option lists that the editor draws
// live in `workspace/connector-endpoint-options.ts`, which imports down from here; nothing in
// `editing/` imports `workspace/`.

export type EndpointPickMode = "attach" | "retarget";

export interface ActiveEndpointPick {
  end: ConnectorEnd;
  mode: EndpointPickMode;
}

export type ConnectorEndpoint = DescriptionConnectorShape["from"];
export type ConnectorAnchor = Anchor;
export type ConnectorDelta = Delta;
export type ConnectorDirection = Direction;
export type ConnectorEnd = End;
export type ConnectorTerminal = Terminal;

export const SYMBOL_STYLES = [
  "solid",
  "outline",
  "arrow",
  "ascii",
  "solid-pointer",
  "small-solid",
  "small-outline",
] as const;

export type KnownSymbolStyle = (typeof SYMBOL_STYLES)[number];

export function endpointKind(endpoint: ConnectorEndpoint): "reference" | "point" {
  return endpoint.at.kind;
}

export function isAttachableTargetShape(shape: DescriptionShape): boolean {
  return shape.kind === "box" || shape.kind === "line";
}

const OPPOSITE_ANCHOR: Record<ConnectorDirection, ConnectorAnchor> = {
  right: "left",
  left: "right",
  down: "top",
  up: "bottom",
};

export function defaultAttachAnchor(endpoint: ConnectorEndpoint): ConnectorAnchor {
  if (endpoint.at.kind === "reference") {
    return endpoint.at.anchor;
  }
  return endpoint.leaving === undefined ? "left" : OPPOSITE_ANCHOR[endpoint.leaving];
}

export function endpointOffset(endpoint: ConnectorEndpoint): ConnectorDelta {
  if (endpoint.at.kind !== "reference" || endpoint.at.offset === undefined) {
    return { dx: 0, dy: 0 };
  }
  return { dx: endpoint.at.offset.dx, dy: endpoint.at.offset.dy };
}

export function endpointOut(endpoint: ConnectorEndpoint): number {
  if (endpoint.at.kind !== "reference" || endpoint.at.out === undefined) {
    return 0;
  }
  return Math.max(0, endpoint.at.out);
}

export function canResetEndpoint(endpoint: ConnectorEndpoint): boolean {
  if (endpoint.at.kind !== "reference") {
    return false;
  }
  const offset = endpointOffset(endpoint);
  return (
    offset.dx !== 0 || offset.dy !== 0 || (endpoint.at.out !== undefined && endpoint.at.out !== 0)
  );
}

export function isSingleGrapheme(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(value)).length === 1;
  }
  return Array.from(value).length === 1;
}

export function buildDetachEndpointCommand(id: number, end: ConnectorEnd): Command {
  return { kind: "detachEndpoint", id, end };
}

export function buildHangCommand(
  id: number,
  end: ConnectorEnd,
  target: number,
  anchor: ConnectorAnchor,
): Command {
  return { kind: "hang", id, end, target, anchor };
}

export function buildDetachAndHangCommands(
  id: number,
  end: ConnectorEnd,
  target: number,
  anchor: ConnectorAnchor,
): [Command, Command] {
  return [buildDetachEndpointCommand(id, end), buildHangCommand(id, end, target, anchor)];
}

export function buildSetEndpointLeavingCommand(
  id: number,
  end: ConnectorEnd,
  leaving: ConnectorDirection,
): Command {
  return { kind: "setEndpointLeaving", id, end, leaving };
}

export function buildSetEndpointTerminalCommand(
  id: number,
  end: ConnectorEnd,
  terminal: ConnectorTerminal,
): Command {
  return { kind: "setEndpointTerminal", id, end, terminal };
}

export function buildInvertTerminalsCommand(id: number): Command {
  return { kind: "invertTerminals", id };
}

export function buildMoveEndpointCommand(
  id: number,
  end: ConnectorEnd,
  by: ConnectorDelta,
  out: number,
): Command {
  return { kind: "moveEndpoint", id, end, by, out };
}

export function buildResetEndpointCommand(id: number, end: ConnectorEnd): Command {
  return { kind: "resetEndpoint", id, end };
}
