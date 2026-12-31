// Spec 0049: the About & Roadmap open state persists across reloads under a versioned localStorage
// key. Storage is best effort: a denied or full storage must leave the editor usable with no alert.
export const ABOUT_ROADMAP_OPEN_STORAGE_KEY = "monospace-studio.about-roadmap-open.v1";

export function readAboutRoadmapOpen(): boolean | null {
  try {
    const stored = window.localStorage.getItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY);
    if (stored === "true") {
      return true;
    }
    if (stored === "false") {
      return false;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeAboutRoadmapOpen(open: boolean): void {
  try {
    window.localStorage.setItem(ABOUT_ROADMAP_OPEN_STORAGE_KEY, open ? "true" : "false");
  } catch {
    // Best effort: quota, private-mode denial or missing storage never breaks the panel.
  }
}
