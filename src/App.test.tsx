import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App.tsx";

// Cleanup is manual because Vitest globals are off: without it the first render is still in
// the document when the second test asks its questions, and every query finds both.
afterEach(() => {
  cleanup();
});

describe("App", () => {
  it("0001-A1: renders the hello-world heading", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Hola mundo" })).toBeTruthy();
  });

  it("0001-A2: renders the introductory paragraph", () => {
    render(<App />);

    expect(screen.getByText("Monospace Studio, con React y Vite.")).toBeTruthy();
  });
});
