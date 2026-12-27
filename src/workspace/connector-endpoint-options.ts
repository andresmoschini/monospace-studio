import {
  SYMBOL_STYLES,
  type ConnectorEndpoint,
  type ConnectorTerminal,
} from "../editing/connector-endpoint.ts";

// The editor's `<select>` presentation of an endpoint: labels, option lists and the summary line.
// The domain itself — endpoint kinds, attach eligibility, offsets and command builders — lives in
// `editing/connector-endpoint.ts`, so this module depends on `editing/` and never the reverse.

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

export function endpointSummary(endpoint: ConnectorEndpoint): string {
  if (endpoint.at.kind === "reference") {
    return `Attached · shape ${String(endpoint.at.shape)}`;
  }
  return `Free point (${String(endpoint.at.x)}, ${String(endpoint.at.y)})`;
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

// Re-exported so a workspace reader that already imports this module for the labels can also name
// the endpoint types without a second import; the source of truth stays in `editing/`.
export type {
  ConnectorAnchor,
  ConnectorDelta,
  ConnectorDirection,
  ConnectorEnd,
  ConnectorEndpoint,
  ConnectorTerminal,
  KnownSymbolStyle,
} from "../editing/connector-endpoint.ts";
