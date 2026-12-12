import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The renderer module is replaced for this file only: the happy path needs the real WebAssembly
// renderer, and a refusal needs a throwing one. Vitest isolates the mock to this test file.
vi.mock("monospace-wasm", () => ({
  renderDescription: () => {
    throw new Error("invalid drawing for test");
  },
}));

import App from "./App.tsx";

// Cleanup is manual because Vitest globals are off, as in App.test.tsx.
afterEach(() => {
  cleanup();
});

describe("App when the renderer throws", () => {
  it("0002-A4: shows the error as a visible notice instead of a blank page", () => {
    const { container } = render(<App />);

    expect(screen.getByRole("alert").textContent).toContain("invalid drawing for test");
    expect(container.querySelector("pre")).toBeNull();
  });
});
