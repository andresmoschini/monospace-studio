export function copyText(
  text: string,
  onDone: () => void,
  onError?: (error: unknown) => void,
): void {
  if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
    try {
      void Promise.resolve(navigator.clipboard.writeText(text)).then(onDone, onError ?? onDone);
    } catch (error) {
      if (onError !== undefined) {
        onError(error);
      } else {
        onDone();
      }
    }
    return;
  }
  if (onError !== undefined) {
    onError(new Error("Clipboard API is not available"));
    return;
  }
  onDone();
}
