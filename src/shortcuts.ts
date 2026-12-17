// cspell:ignore contenteditable textareas
function toElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  return target instanceof Node ? target.parentElement : null;
}

export function isTargetInside(target: EventTarget | null, selector: string): boolean {
  const element = toElement(target);
  return element !== null && element.closest(selector) !== null;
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
  return (
    element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.tagName === "SELECT"
  );
}
