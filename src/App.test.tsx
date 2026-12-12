import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App.tsx";

describe("App", () => {
  it("renders the hello-world heading", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Hola mundo" })).toBeTruthy();
  });
});
