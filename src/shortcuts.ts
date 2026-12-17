// cspell:ignore contenteditable textareas
// True for targets where plain key presses belong to text editing, not to
// canvas or history shortcuts: inputs, textareas, selects and contenteditable
// elements.
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const editable = target.getAttribute("contenteditable");
  if (editable !== null && editable.toLowerCase() !== "false") {
    return true;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}
