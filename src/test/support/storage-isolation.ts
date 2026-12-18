import { afterEach, beforeEach, vi } from "vitest";

export const DIAGRAM_STORAGE_KEY = "monospace-studio.diagram.v1";

// Clears the persisted diagram key around every test and restores storage spies, so suites that
// mount App never share a saved draft or a throwing-storage stub.
export function isolateDiagramStorage(): void {
  beforeEach(() => {
    try {
      window.localStorage.removeItem(DIAGRAM_STORAGE_KEY);
    } catch {
      // A test may have replaced localStorage with a throwing spy before this hook ran.
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    try {
      window.localStorage.removeItem(DIAGRAM_STORAGE_KEY);
    } catch {
      // Same as above: never let cleanup hide the test's own result.
    }
  });
}
