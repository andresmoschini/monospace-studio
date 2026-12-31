import { afterEach, beforeEach, vi } from "vitest";
import { DIAGRAM_STORAGE_KEY } from "../../session/diagram-storage.ts";
import { ABOUT_ROADMAP_OPEN_STORAGE_KEY } from "../../workspace/about-roadmap-storage.ts";

export { DIAGRAM_STORAGE_KEY };

const ISOLATED_STORAGE_KEYS = [DIAGRAM_STORAGE_KEY, ABOUT_ROADMAP_OPEN_STORAGE_KEY] as const;

function clearIsolatedStorage(): void {
  for (const key of ISOLATED_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // A test may have replaced localStorage with a throwing spy before this hook ran.
    }
  }
}

// Clears the persisted diagram and chrome keys around every test and restores storage spies, so
// suites that mount App never share a saved draft or a throwing-storage stub.
export function isolateDiagramStorage(): void {
  beforeEach(clearIsolatedStorage);
  afterEach(() => {
    vi.restoreAllMocks();
    clearIsolatedStorage();
  });
}
