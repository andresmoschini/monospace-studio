import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenSession } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";

// The fake session is injected through the App openSession seam: while
// `failOpen` stands, opening throws; clearing it lets the next session
// open, so a later success can prove the alert clears. While
// `failSecondRender` stands, a session renders once and throws on the next
// render (the validation proof is the first render, the replacement render
// the second); `freeCount` aggregates every successful free.
const mockState = vi.hoisted(() => ({ failOpen: true, failSecondRender: false, freeCount: 0 }));

const openFakeSession: OpenSession = () => {
  if (mockState.failOpen) {
    throw new Error("invalid drawing for test");
  }
  return new FakeSession({
    renderText: (rect) => {
      const rows: string[] = [];
      for (let row = 0; row < rect.height; row += 1) {
        const line = row === 0 ? "logged in" : "";
        rows.push(line.slice(0, rect.width).padEnd(rect.width, " "));
      }
      return `${rows.join("\n")}\n`;
    },
    onRender: (_rect, callIndex) => {
      if (mockState.failSecondRender && callIndex > 1) {
        throw new Error("render failed for test");
      }
    },
    onFree: () => {
      mockState.freeCount += 1;
    },
  });
};

import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

// Cleanup is manual because Vitest globals are off, as in App.test.tsx.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mockState.failOpen = true;
  mockState.failSecondRender = false;
  mockState.freeCount = 0;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App when opening the session throws", () => {
  it("0003-A7: shows the error as a visible notice instead of a blank page", () => {
    const { container } = render(<App openSession={openFakeSession} />);

    expect(screen.getByRole("alert").textContent).toContain("invalid drawing for test");
    expect(container.querySelector("pre")).toBeNull();
  });

  it("0003-A7: the next successful generation replaces the picture and clears the alert", async () => {
    const { container } = render(<App openSession={openFakeSession} />);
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
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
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

  it("0003-A5 0003-A7: a render failure while replacing keeps the previous session and picture and frees the failed one", async () => {
    mockState.failOpen = false;
    const { container, unmount } = render(<App openSession={openFakeSession} />);
    expect(screen.getByTestId("diagram-output").textContent).toContain("logged in");

    // The validated session renders once for validation, then throws on the render the
    // replacement makes — exactly the atomicity case replaceSession must survive.
    mockState.failSecondRender = true;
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
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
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

    expect((await screen.findByRole("alert")).textContent).toContain("render failed for test");
    expect(screen.getByTestId("diagram-output").textContent).toContain("logged in");
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    // Only the failed session was freed; the previous session stays active until unmount.
    expect(mockState.freeCount).toBe(1);
    unmount();
    expect(mockState.freeCount).toBe(2);
  });
});
