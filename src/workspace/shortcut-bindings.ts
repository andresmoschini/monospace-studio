import type { CreationTool } from "../canvas/pointer-creation.ts";
import { Z_ORDER_KEYS } from "../editing/z-order.ts";
import type { ZOrderAction } from "../editing/z-order.ts";

export interface ShortcutStroke {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
}

export type WorkspaceShortcut =
  "zoomIn" | "zoomOut" | "resetZoom" | "centerView" | "toggleGrid" | "openAi" | "copyMarkdown";

export type ShortcutAction =
  | { kind: "escape" | "arrow" | "delete" | "enter" | "rotate" | "tab" | "duplicate" | "swapEnds" }
  | { kind: "tool"; tool: CreationTool }
  | { kind: "history"; step: "undo" | "redo" }
  | { kind: "zOrder"; order: ZOrderAction }
  | { kind: "workspace"; action: WorkspaceShortcut };

type Modifiers = "plain" | "command" | "ctrl" | "any";

type ShortcutBinding = ({ keys: readonly string[] } | { codes: readonly string[] }) & {
  action: ShortcutAction;
  modifiers?: Modifiers;
  shift?: "either" | "required";
  noRepeat?: boolean;
};

const BINDINGS: readonly ShortcutBinding[] = [
  { keys: ["Escape"], action: { kind: "escape" }, modifiers: "any", noRepeat: true },
  { codes: ["BracketRight"], action: { kind: "zOrder", order: "forward" } },
  { codes: ["BracketLeft"], action: { kind: "zOrder", order: "backward" } },
  { codes: ["BracketRight"], action: { kind: "zOrder", order: "toFront" }, shift: "required" },
  { codes: ["BracketLeft"], action: { kind: "zOrder", order: "toBack" }, shift: "required" },
  {
    codes: ["Equal", "NumpadAdd"],
    action: { kind: "workspace", action: "zoomIn" },
    shift: "either",
  },
  { codes: ["Minus", "NumpadSubtract"], action: { kind: "workspace", action: "zoomOut" } },
  { codes: ["Digit0", "Numpad0"], action: { kind: "workspace", action: "resetZoom" } },
  {
    keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    action: { kind: "arrow" },
    shift: "either",
  },
  { keys: ["Delete", "Backspace"], action: { kind: "delete" }, shift: "either" },
  { keys: ["Enter"], action: { kind: "enter" } },
  { keys: ["r"], action: { kind: "rotate" }, noRepeat: true },
  { keys: ["v"], action: { kind: "tool", tool: "select" }, noRepeat: true },
  { keys: ["b"], action: { kind: "tool", tool: "box" }, noRepeat: true },
  { keys: ["l"], action: { kind: "tool", tool: "line" }, noRepeat: true },
  { keys: ["c"], action: { kind: "tool", tool: "connector" }, noRepeat: true },
  ...Z_ORDER_KEYS.map(([key, order]): ShortcutBinding => ({
    keys: [key],
    action: { kind: "zOrder", order },
  })),
  { keys: ["z"], action: { kind: "history", step: "undo" }, modifiers: "command" },
  {
    keys: ["z"],
    action: { kind: "history", step: "redo" },
    modifiers: "command",
    shift: "required",
  },
  { keys: ["y"], action: { kind: "history", step: "redo" }, modifiers: "ctrl" },
  { keys: ["Tab"], action: { kind: "tab" }, shift: "either" },
  { keys: ["d"], action: { kind: "duplicate" }, modifiers: "command" },
  { keys: ["x"], action: { kind: "swapEnds" }, noRepeat: true },
  { keys: ["f"], action: { kind: "workspace", action: "centerView" } },
  { keys: ["g"], action: { kind: "workspace", action: "toggleGrid" }, noRepeat: true },
  { keys: ["j"], action: { kind: "workspace", action: "openAi" }, modifiers: "command" },
  {
    keys: ["m"],
    action: { kind: "workspace", action: "copyMarkdown" },
    modifiers: "command",
    shift: "required",
  },
];

function matchesModifiers(binding: ShortcutBinding, stroke: ShortcutStroke): boolean {
  if (binding.modifiers === "any") {
    return true;
  }
  if (stroke.altKey) {
    return false;
  }
  switch (binding.modifiers) {
    case "command":
      return stroke.ctrlKey || stroke.metaKey;
    case "ctrl":
      return stroke.ctrlKey && !stroke.metaKey;
    default:
      return !stroke.ctrlKey && !stroke.metaKey;
  }
}

export function findShortcutBinding(stroke: ShortcutStroke): ShortcutAction | undefined {
  const key = stroke.key.length === 1 ? stroke.key.toLowerCase() : stroke.key;
  return BINDINGS.find((binding) => {
    const matchesKey =
      "codes" in binding ? binding.codes.includes(stroke.code) : binding.keys.includes(key);
    const matchesShift =
      binding.modifiers === "any" ||
      binding.shift === "either" ||
      stroke.shiftKey === (binding.shift === "required");
    return (
      matchesKey &&
      matchesShift &&
      (!binding.noRepeat || !stroke.repeat) &&
      matchesModifiers(binding, stroke)
    );
  })?.action;
}

export function cycleShapeSelection(
  shapeIds: readonly number[],
  currentId: number | null,
  direction: 1 | -1,
): number | null {
  const currentIndex = currentId === null ? -1 : shapeIds.indexOf(currentId);
  if (currentIndex === -1) {
    return (direction === 1 ? shapeIds[0] : shapeIds.at(-1)) ?? null;
  }
  const nextIndex = (currentIndex + direction + shapeIds.length) % shapeIds.length;
  return shapeIds[nextIndex] ?? null;
}
