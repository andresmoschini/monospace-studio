import { afterEach, describe, expect, it } from "vitest";
import { clearDiagramHash } from "./diagram-hash.ts";

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("clearDiagramHash", () => {
  it("removes a shared diagram hash while keeping pathname and search", () => {
    window.history.replaceState(null, "", "/editor?zoom=1#d=payload");
    clearDiagramHash();
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/editor");
    expect(window.location.search).toBe("?zoom=1");
  });

  it("leaves any hash that does not start with #d= untouched", () => {
    window.history.replaceState(null, "", "/editor#section-2");
    clearDiagramHash();
    expect(window.location.hash).toBe("#section-2");
    expect(window.location.pathname).toBe("/editor");
  });
});
