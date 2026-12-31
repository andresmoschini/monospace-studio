// cspell:ignore contenteditable textareas
function toElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  return target instanceof Node ? target.parentElement : null;
}

const INTERACTIVE_CONTROL_SELECTOR = 'button, a[href], summary, [role="button"], [role="link"]';

export function consumeShortcut(event: KeyboardEvent, action?: () => void): void {
  event.preventDefault();
  action?.();
}

export function isTargetInside(target: EventTarget | null, selector: string): boolean {
  const element = toElement(target);
  return element !== null && element.closest(selector) !== null;
}

export function focusedCanvasElement(): HTMLElement | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && isTargetInside(focused, ".canvas-viewport")
    ? focused
    : null;
}

// True when the target (or an ancestor) is an interactive control whose
// native activation uses Enter, so global Enter shortcuts must not hijack it.
export function isInteractiveControlTarget(target: EventTarget | null): boolean {
  return isTargetInside(target, INTERACTIVE_CONTROL_SELECTOR);
}

export interface ToolbarShortcutLabels {
  moveUp: string;
  moveDown: string;
  moveLeft: string;
  moveRight: string;
  bringForward: string;
  sendBackward: string;
  bringToFront: string;
  sendToBack: string;
  delete: string;
  editText: string;
  rotateLine: string;
  undo: string;
  redo: string;
}

export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const platform = navigator.platform || navigator.userAgent;
  return /\b(Mac|iPhone|iPad|iPod)/i.test(platform);
}

export function getToolbarShortcutLabels(isApple: boolean): ToolbarShortcutLabels {
  return {
    moveUp: "↑",
    moveDown: "↓",
    moveLeft: "←",
    moveRight: "→",
    bringForward: "PgUp",
    sendBackward: "PgDn",
    bringToFront: "Home",
    sendToBack: "End",
    delete: isApple ? "⌫" : "Del",
    editText: "Enter",
    rotateLine: "R",
    undo: isApple ? "⌘Z" : "Ctrl+Z",
    redo: isApple ? "⌘⇧Z" : "Ctrl+Y",
  };
}

// True for targets where plain key presses belong to text editing, not to
// canvas or history shortcuts: inputs, textareas, selects and contenteditable
// elements (including descendants and Text nodes inside them).
export function isEditableTarget(target: EventTarget | null): boolean {
  const element = toElement(target);
  if (element === null) {
    return false;
  }
  if (element instanceof HTMLElement && element.isContentEditable) {
    return true;
  }
  const editableHost = element.closest("[contenteditable]");
  if (editableHost !== null) {
    const editable = editableHost.getAttribute("contenteditable");
    if (editable !== null && editable.toLowerCase() !== "false") {
      return true;
    }
  }
  return element.closest("input, textarea, select") !== null;
}
