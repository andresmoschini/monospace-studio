export function copyText(text: string, onDone: () => void): void {
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    void navigator.clipboard.writeText(text).then(onDone, onDone);
    return;
  }
  onDone();
}
