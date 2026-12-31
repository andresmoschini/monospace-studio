import type { Command } from "../session/diagram-session.ts";

export type ZOrderAction = "forward" | "backward" | "toFront" | "toBack";

export type ZOrderCommand = Extract<Command, { kind: ZOrderAction }>;

export const Z_ORDER_KEYS = [
  ["PageUp", "forward"],
  ["PageDown", "backward"],
  ["Home", "toFront"],
  ["End", "toBack"],
] as const satisfies readonly (readonly [string, ZOrderAction])[];

/**
 * Maps a keyboard `event.key` name to a Z-order action, or `null` when the
 * key is not one of the four layering shortcuts.
 */
export function zOrderActionForKey(key: string): ZOrderAction | null {
  return Z_ORDER_KEYS.find(([shortcut]) => shortcut === key)?.[1] ?? null;
}

/**
 * Builds the `monospace-wasm` Z-order command `{ kind: action, id }`.
 */
export function buildZOrderCommand(id: number, action: ZOrderAction): ZOrderCommand {
  return { kind: action, id };
}
