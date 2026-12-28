// Clears a shared-diagram hash from the address bar after the in-app diagram diverges from it.
// Hashes that do not start with the shared-diagram prefix are left untouched.
export function clearDiagramHash(): void {
  if (typeof window === "undefined" || !window.location.hash.startsWith("#d=")) {
    return;
  }
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
}
