import type {
  DescriptionBoxShape,
  DescriptionConnectorShape,
  DescriptionShape,
  ShapeInput,
  WindowRect,
} from "../session/diagram-session.ts";

export const BOX_WIDTH = 11;
export const BOX_HEIGHT = 3;
export const LINE_LEN = 5;
export const MAX_COORDINATE = 32_767;
export const MIN_COORDINATE = -32_768;
export const DUPLICATE_DX = 2;
export const DUPLICATE_DY = 1;

type BoxAnchor = "top" | "right" | "bottom" | "left";

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function shiftCoordinate(value: number, delta: number): number {
  return clamp(value + delta, MIN_COORDINATE, MAX_COORDINATE);
}

function shiftPoint(at: { x: number; y: number }): { x: number; y: number } {
  return {
    x: shiftCoordinate(at.x, DUPLICATE_DX),
    y: shiftCoordinate(at.y, DUPLICATE_DY),
  };
}

/**
 * Builds an 11x3 light-stroke box labeled "Box" centered inside `window`,
 * clamped to non-negative coordinates within signed 16-bit diagram bounds.
 */
export function buildCenteredBox(window: WindowRect): ShapeInput {
  const x = clamp(
    window.x + Math.floor((window.width - BOX_WIDTH) / 2),
    0,
    MAX_COORDINATE - BOX_WIDTH,
  );
  const y = clamp(
    window.y + Math.floor((window.height - BOX_HEIGHT) / 2),
    0,
    MAX_COORDINATE - BOX_HEIGHT,
  );
  return {
    kind: "box",
    at: { x, y },
    size: { width: BOX_WIDTH, height: BOX_HEIGHT },
    stroke: "light",
    text: "Box",
  };
}

/**
 * Builds a vertical light-stroke line of length 5 centered inside `window`,
 * clamped to signed 16-bit diagram coordinates (including negative origins).
 */
export function buildCenteredLine(window: WindowRect): ShapeInput {
  const x = clamp(window.x + Math.floor((window.width - 1) / 2), MIN_COORDINATE, MAX_COORDINATE);
  const y = clamp(
    window.y + Math.floor((window.height - LINE_LEN) / 2),
    MIN_COORDINATE,
    MAX_COORDINATE - LINE_LEN,
  );
  return {
    kind: "line",
    at: { x, y },
    len: LINE_LEN,
    orientation: "vertical",
    stroke: "light",
  };
}

/**
 * Builds the same 11x3 light-stroke "Box" one empty row below `box`, aligned to
 * its left edge. Clamps to signed 16-bit bounds and flips above `box` when the
 * lower bound is reached.
 */
export function buildAnchoredBox(box: DescriptionBoxShape): ShapeInput {
  const x = clamp(box.at.x, MIN_COORDINATE, MAX_COORDINATE - BOX_WIDTH);
  const belowY = box.at.y + box.size.height + 1;
  const aboveY = box.at.y - BOX_HEIGHT - 1;
  const y =
    belowY <= MAX_COORDINATE - BOX_HEIGHT
      ? belowY
      : aboveY >= MIN_COORDINATE
        ? aboveY
        : clamp(belowY, MIN_COORDINATE, MAX_COORDINATE - BOX_HEIGHT);
  return {
    kind: "box",
    at: { x, y },
    size: { width: BOX_WIDTH, height: BOX_HEIGHT },
    stroke: "light",
    text: "Box",
  };
}

function boxCenter(shape: DescriptionBoxShape): { x: number; y: number } {
  return {
    x: shape.at.x + (shape.size.width - 1) / 2,
    y: shape.at.y + (shape.size.height - 1) / 2,
  };
}

function pickConnectorAnchors(
  source: DescriptionBoxShape,
  target: DescriptionBoxShape,
): { from: BoxAnchor; to: BoxAnchor } {
  const sourceCenter = boxCenter(source);
  const targetCenter = boxCenter(target);
  const dx = targetCenter.x - sourceCenter.x;
  const dy = targetCenter.y - sourceCenter.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { from: "right", to: "left" } : { from: "left", to: "right" };
  }
  return dy >= 0 ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" };
}

/**
 * Builds an attached light connector from `source` to `target`, picking opposite
 * side anchors from their center delta and adding a solid arrow terminal on `to`.
 */
export function buildAttachedConnector(
  source: DescriptionBoxShape,
  target: DescriptionBoxShape,
): ShapeInput {
  const anchors = pickConnectorAnchors(source, target);
  return {
    kind: "connector",
    from: {
      at: { kind: "reference", shape: source.id, anchor: anchors.from },
      terminal: { kind: "arm" },
    },
    to: {
      at: { kind: "reference", shape: target.id, anchor: anchors.to },
      terminal: { kind: "symbol", style: "solid" },
    },
    stroke: "light",
  };
}

type PointEndpoint = Extract<DescriptionConnectorShape["from"], { at: { kind: "point" } }>;

function isPointEndpoint(endpoint: DescriptionConnectorShape["from"]): endpoint is PointEndpoint {
  return endpoint.at.kind === "point";
}

/**
 * Returns whether `shape` can be duplicated without rewriting reference attachments
 * (`box`, `line`, or a connector whose endpoints are both `point`).
 */
export function canDuplicateShape(shape: DescriptionShape): boolean {
  if (shape.kind === "box" || shape.kind === "line") {
    return true;
  }
  return isPointEndpoint(shape.from) && isPointEndpoint(shape.to);
}

function withoutId<T extends { id: number }>(shape: T): Omit<T, "id"> {
  const copy: Record<string, unknown> = { ...shape };
  delete copy.id;
  return copy as unknown as Omit<T, "id">;
}

function duplicateEndpoint(
  endpoint: DescriptionConnectorShape["from"],
): DescriptionConnectorShape["from"] {
  if (!isPointEndpoint(endpoint)) {
    throw new Error("Attached connectors cannot be duplicated");
  }
  return {
    ...endpoint,
    at: {
      kind: "point",
      ...shiftPoint(endpoint.at),
    },
    terminal: { ...endpoint.terminal },
  };
}

/**
 * Clones an eligible shape without its `id`, shifted by `(+2, +1)` and clamped
 * to signed 16-bit diagram coordinates.
 */
export function buildDuplicateShape(shape: DescriptionShape): ShapeInput {
  if (shape.kind === "box") {
    return {
      ...withoutId(shape),
      at: shiftPoint(shape.at),
      size: { ...shape.size },
    };
  }
  if (shape.kind === "line") {
    return { ...withoutId(shape), at: shiftPoint(shape.at) };
  }
  if (!canDuplicateShape(shape)) {
    throw new Error("Attached connectors cannot be duplicated");
  }
  return {
    ...withoutId(shape),
    from: duplicateEndpoint(shape.from),
    to: duplicateEndpoint(shape.to),
  };
}
