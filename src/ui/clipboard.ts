export function copyText(
  text: string,
  onDone: () => void,
  onError?: (error: unknown) => void,
): void {
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    void navigator.clipboard.writeText(text).then(onDone, onError ?? onDone);
    return;
  }
  onDone();
}
