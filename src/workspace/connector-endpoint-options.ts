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

export type ConnectorEndpoint = DescriptionConnectorShape["from"];
export type ConnectorAnchor = Anchor;
export type ConnectorDelta = Delta;
export type ConnectorDirection = Direction;
export type ConnectorEnd = End;
export type ConnectorTerminal = Terminal;

export interface ConnectorSelectOption {
  value: string;
  label: string;
}

export interface TipOption extends ConnectorSelectOption {
  /** Metadata for a known option; `"custom"` opens the glyph input and `null` is the unknown fallback. */
  terminal: ConnectorTerminal | "custom" | null;
  disabled: boolean;
}

export const ANCHOR_OPTIONS: readonly ConnectorSelectOption[] = [
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
];

export const EXIT_OPTIONS: readonly ConnectorSelectOption[] = [
  { value: "up", label: "Up" },
  { value: "right", label: "Right" },
  { value: "down", label: "Down" },
  { value: "left", label: "Left" },
];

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

const TIP_OPTIONS: readonly TipOption[] = [
  { value: "arm", label: "None / Arm", terminal: { kind: "arm" }, disabled: false },
  {
    value: "symbol:solid",
    label: "Solid",
    terminal: { kind: "symbol", style: "solid" },
    disabled: false,
  },
  {
    value: "symbol:outline",
    label: "Outline",
    terminal: { kind: "symbol", style: "outline" },
    disabled: false,
  },
  {
    value: "symbol:arrow",
    label: "Arrow",
    terminal: { kind: "symbol", style: "arrow" },
    disabled: false,
  },
  {
    value: "symbol:ascii",
    label: "ASCII",
    terminal: { kind: "symbol", style: "ascii" },
    disabled: false,
  },
  {
    value: "symbol:solid-pointer",
    label: "Solid pointer",
    terminal: { kind: "symbol", style: "solid-pointer" },
    disabled: false,
  },
  {
    value: "symbol:small-solid",
    label: "Small solid",
    terminal: { kind: "symbol", style: "small-solid" },
    disabled: false,
  },
  {
    value: "symbol:small-outline",
    label: "Small outline",
    terminal: { kind: "symbol", style: "small-outline" },
    disabled: false,
  },
  { value: "glyph", label: "Custom glyph", terminal: "custom", disabled: false },
];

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

export function endpointSummary(endpoint: ConnectorEndpoint): string {
  if (endpoint.at.kind === "reference") {
    return `Attached · shape ${String(endpoint.at.shape)}`;
  }
  return `Free point (${String(endpoint.at.x)}, ${String(endpoint.at.y)})`;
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

export function tipValueForTerminal(terminal: ConnectorTerminal): string {
  if (terminal.kind === "arm") {
    return "arm";
  }
  if (terminal.kind === "glyph") {
    return "glyph";
  }
  return `symbol:${terminal.style}`;
}

// Known tip options, plus a selected disabled fallback carrying the exact unknown style when an
// opened description holds a symbol style outside the seven known options.
export function tipSelectOptions(current: ConnectorTerminal): TipOption[] {
  const known = TIP_OPTIONS.map((option) => ({ ...option }));
  if (current.kind === "symbol" && !(SYMBOL_STYLES as readonly string[]).includes(current.style)) {
    return [
      {
        value: `symbol:${current.style}`,
        label: `Unknown: ${current.style}`,
        terminal: null,
        disabled: true,
      },
      ...known,
    ];
  }
  return known;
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
