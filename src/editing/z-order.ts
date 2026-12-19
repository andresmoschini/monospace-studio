import type { Command } from "../session/diagram-session.ts";

export type ZOrderAction = "forward" | "backward" | "toFront" | "toBack";

export type ZOrderCommand = Extract<Command, { kind: ZOrderAction }>;

/**
 * Maps a keyboard `event.key` name to a Z-order action, or `null` when the
 * key is not one of the four layering shortcuts.
 */
export function zOrderActionForKey(key: string): ZOrderAction | null {
  switch (key) {
    case "PageUp":
      return "forward";
    case "PageDown":
      return "backward";
    case "Home":
      return "toFront";
    case "End":
      return "toBack";
    default:
      return null;
  }
}

/**
 * Builds the `monospace-wasm` Z-order command `{ kind: action, id }`.
 */
export function buildZOrderCommand(id: number, action: ZOrderAction): ZOrderCommand {
  return { kind: action, id };
}
