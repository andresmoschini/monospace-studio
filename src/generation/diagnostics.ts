import { isFiniteNumber, isRecord } from "./candidate.ts";

// Only the five single-stroke tables draw a standalone figure; the four mixing tables only resolve
// intersections between distinct strokes and render blank on a single shape.
const STANDALONE_STROKES = new Set(["ascii", "light", "double", "heavy", "light-round"]);
const SYMBOL_STYLES = new Set([
  "solid",
  "outline",
  "solid-pointer",
  "small-solid",
  "small-outline",
  "arrow",
  "ascii",
]);
const GRAPHEME_SEGMENTER =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function graphemeCount(text: string): number {
  return GRAPHEME_SEGMENTER === null
    ? Array.from(text).length
    : [...GRAPHEME_SEGMENTER.segment(text)].length;
}

function negativeAt(shape: Record<string, unknown>): boolean {
  const at = shape.at;
  return isRecord(at) && isFiniteNumber(at.x) && isFiniteNumber(at.y) && (at.x < 0 || at.y < 0);
}

function endpointDiagnostics(
  connectorId: unknown,
  endpoint: unknown,
  kindsById: ReadonlyMap<number, unknown>,
): string[] {
  if (!isRecord(endpoint)) {
    return [];
  }
  const problems: string[] = [];

  if (
    isRecord(endpoint.terminal) &&
    endpoint.terminal.kind === "symbol" &&
    typeof endpoint.terminal.style === "string" &&
    !SYMBOL_STYLES.has(endpoint.terminal.style)
  ) {
    problems.push(
      `Connector ${String(connectorId)} uses unknown symbol style "${endpoint.terminal.style}"`,
    );
  }

  if (!isRecord(endpoint.at)) {
    return problems;
  }
  const at = endpoint.at;

  if (
    at.kind === "point" &&
    isFiniteNumber(at.x) &&
    isFiniteNumber(at.y) &&
    (at.x < 0 || at.y < 0)
  ) {
    problems.push(`Connector ${String(connectorId)} has a point endpoint at negative coordinates`);
  }

  if (at.kind === "reference" && isFiniteNumber(at.shape)) {
    const referencedKind = kindsById.get(at.shape);
    if (referencedKind === undefined) {
      problems.push(
        `Connector ${String(connectorId)} references missing shape ${String(at.shape)}`,
      );
    } else if (referencedKind === "connector") {
      problems.push(
        `Connector ${String(connectorId)} references connector shape ${String(at.shape)}`,
      );
    }
  }

  return problems;
}

// A10: deterministic checks the renderer cannot make, run on the parsed (normalized) candidate.
export function collectDiagnostics(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.shapes)) {
    return [];
  }

  const kindsById = new Map<number, unknown>();
  for (const shape of value.shapes) {
    if (isRecord(shape) && isFiniteNumber(shape.id) && !kindsById.has(shape.id)) {
      kindsById.set(shape.id, shape.kind);
    }
  }

  const problems: string[] = [];
  const seenIds = new Set<number>();

  for (const shape of value.shapes) {
    if (!isRecord(shape)) {
      continue;
    }
    const id = shape.id;

    if (isFiniteNumber(id)) {
      if (seenIds.has(id)) {
        problems.push(`Duplicate shape id ${String(id)}`);
      }
      seenIds.add(id);
    }

    if (shape.kind === "box" || shape.kind === "line" || shape.kind === "connector") {
      if (typeof shape.stroke === "string" && !STANDALONE_STROKES.has(shape.stroke)) {
        const label = shape.kind === "box" ? "Box" : shape.kind === "line" ? "Line" : "Connector";
        problems.push(
          `${label} ${String(id)} uses unsupported or non-standalone stroke "${shape.stroke}"`,
        );
      }
    }

    if (shape.kind === "box") {
      if (negativeAt(shape)) {
        problems.push(`Box ${String(id)} is at negative coordinates`);
      }
      const size = isRecord(shape.size) ? shape.size : null;
      const width = size !== null && isFiniteNumber(size.width) ? size.width : null;
      const height = size !== null && isFiniteNumber(size.height) ? size.height : null;
      if (width !== null && height !== null && (width < 2 || height < 2)) {
        problems.push(`Box ${String(id)} is smaller than 2 by 2`);
      }
      if (typeof shape.text === "string") {
        const lines = shape.text.split("\n");
        if (width !== null) {
          const interiorWidth = width - 2;
          const hasOverlongLine = lines.some((line) => graphemeCount(line) > interiorWidth);
          if (hasOverlongLine) {
            problems.push(`Box ${String(id)} has a label line longer than the box interior`);
          }
        }
        if (height !== null && shape.text.length > 0 && lines.length > height - 2) {
          problems.push(`Box ${String(id)} has more label lines than fit inside the box`);
        }
      }
      if (typeof shape.fill === "string" && /[\p{L}\p{N}]/u.test(shape.fill)) {
        problems.push(`Box ${String(id)} has an alphanumeric fill glyph`);
      }
    } else if (shape.kind === "line") {
      if (negativeAt(shape)) {
        problems.push(`Line ${String(id)} is at negative coordinates`);
      }
    } else if (shape.kind === "connector") {
      problems.push(...endpointDiagnostics(id, shape.from, kindsById));
      problems.push(...endpointDiagnostics(id, shape.to, kindsById));
    }
  }

  return problems;
}
