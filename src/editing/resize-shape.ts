import type { Command, DescriptionShape } from "../session/diagram-session.ts";

export interface ResizeDelta {
  dx: number;
  dy: number;
}

export type ResizeCommand = Extract<Command, { kind: "resize" }>;

/**
 * Returns whether `shape` can be resized through the `resize` command
 * (`box` and `line` are resizable; `connector` is not).
 */
export function canResizeShape(shape: DescriptionShape): boolean {
  return shape.kind === "box" || shape.kind === "line";
}

/**
 * Builds the unit resize delta along a line's active orientation.
 */
export function lineResizeDelta(orientation: "horizontal" | "vertical", step: -1 | 1): ResizeDelta {
  return orientation === "horizontal" ? { dx: step, dy: 0 } : { dx: 0, dy: step };
}

/**
 * Maps an arrow key (pressed with `Shift`) to a 1-cell resize delta for `shape`.
 * Returns `null` for non-arrow keys, connectors, and arrows orthogonal to a line.
 */
export function resizeDeltaForKey(shape: DescriptionShape, key: string): ResizeDelta | null {
  if (shape.kind === "box") {
    switch (key) {
      case "ArrowLeft":
        return { dx: -1, dy: 0 };
      case "ArrowRight":
        return { dx: 1, dy: 0 };
      case "ArrowUp":
        return { dx: 0, dy: -1 };
      case "ArrowDown":
        return { dx: 0, dy: 1 };
      default:
        return null;
    }
  }
  if (shape.kind === "line") {
    if (shape.orientation === "horizontal") {
      if (key === "ArrowLeft") return { dx: -1, dy: 0 };
      if (key === "ArrowRight") return { dx: 1, dy: 0 };
      return null;
    }
    if (key === "ArrowUp") return { dx: 0, dy: -1 };
    if (key === "ArrowDown") return { dx: 0, dy: 1 };
    return null;
  }
  return null;
}

/**
 * Builds a `{ kind: "resize", id, by }` command with a fresh delta object.
 */
export function buildResizeCommand(id: number, by: ResizeDelta): ResizeCommand {
  return { kind: "resize", id, by: { dx: by.dx, dy: by.dy } };
}
