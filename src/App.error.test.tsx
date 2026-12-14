import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The session module is replaced for this file only: the happy path needs the real WebAssembly
// session, and a refusal needs an opening one that throws. While `failOpen` stands, opening
// throws; clearing it lets the next session open, so a later success can prove the alert
// clears. Vitest isolates the mock to this test file.
const mockState = vi.hoisted(() => ({ failOpen: true }));

vi.mock("monospace-wasm", () => {
  class FakeSession {
    render(): { text: string; owners: (number | null)[][] } {
      return { text: "logged in\n", owners: [[1]] };
    }

    free(): void {
      // Nothing to release in the fake.
    }
  }

  return {
    MonospaceSession: class {
      static open(): FakeSession {
        if (mockState.failOpen) {
          throw new Error("invalid drawing for test");
        }
        return new FakeSession();
      }
    },
  };
});

import App from "./App.tsx";

// Cleanup is manual because Vitest globals are off, as in App.test.tsx.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mockState.failOpen = true;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App when opening the session throws", () => {
  it("0003-A7: shows the error as a visible notice instead of a blank page", () => {
    const { container } = render(<App />);

    expect(screen.getByRole("alert").textContent).toContain("invalid drawing for test");
    expect(container.querySelector("pre")).toBeNull();
  });

  it("0003-A7: the next successful generation replaces the picture and clears the alert", async () => {
    const { container } = render(<App />);
    expect(screen.getByRole("alert").textContent).toContain("invalid drawing for test");

    mockState.failOpen = false;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate: JSON.stringify({
            next_id: 2,
            shapes: [
              {
                kind: "box",
                id: 1,
                at: { x: 0, y: 0 },
                size: { width: 16, height: 3 },
                stroke: "light",
                text: "Login",
              },
            ],
          }),
          telemetry: { model: "test-model", latencyMs: 123, tokensPerSec: 45 },
        }),
      ),
    );

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    const form = container.querySelector("form.prompt-bar");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.getByTestId("diagram-output").textContent).toContain("logged in");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
