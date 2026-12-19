import { readFileSync } from "node:fs";
import { join } from "node:path";
import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import type { Description } from "monospace-wasm";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import type { OpenSession } from "./session/diagram-session.ts";
import { drawing } from "./drawing.ts";
import { windowSizeFor } from "./canvas/geometry.ts";
import { rulerYWidthFor } from "./canvas/rulers.ts";

const VIEWPORT_WIDTH = 1000;
const VIEWPORT_HEIGHT = 600;
// jsdom has no layout or project CSS loaded: the probe falls back to the computed 16px font-size
// and 1.15 line-height, padding and ruler height measure zero, and the row ruler is derived from
// the 29-row drawing footprint's 2-digit extent at the 16px root font size.
const CHAR_WIDTH = 16 * 0.6;
const LINE_HEIGHT = 16 * 1.15;
const PROVISIONAL_WINDOW = windowSizeFor({
  viewportWidth: VIEWPORT_WIDTH,
  viewportHeight: VIEWPORT_HEIGHT,
  charWidth: CHAR_WIDTH,
  lineHeight: LINE_HEIGHT,
  paddingX: 0,
  paddingY: 0,
  rulerWidth: 0,
  rulerHeight: 0,
});
const EXPECTED_WINDOW = windowSizeFor({
  viewportWidth: VIEWPORT_WIDTH,
  viewportHeight: VIEWPORT_HEIGHT,
  charWidth: CHAR_WIDTH,
  lineHeight: LINE_HEIGHT,
  paddingX: 0,
  paddingY: 0,
  rulerWidth: rulerYWidthFor(Math.max(PROVISIONAL_WINDOW.height, 29), CHAR_WIDTH, 16),
  rulerHeight: 0,
});

function stubViewport(): void {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VIEWPORT_WIDTH);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEWPORT_HEIGHT);
}

// Cleanup is manual because Vitest globals are off: without it the first render is still in
// the document when the second test asks its questions, and every query finds both.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function validCandidate(): string {
  return JSON.stringify({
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
  });
}

function submitPrompt(container: HTMLElement, prompt: string): void {
  fireEvent.change(
    screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
    { target: { value: prompt } },
  );
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
}

describe("App", () => {
  it("0003-A2: renders the complete initial drawing without trimming", () => {
    stubViewport();
    const { container } = render(<App openSession={openSampleSession} />);

    expect(screen.getByRole("heading", { name: "Monospace Studio" })).toBeTruthy();

    const output = screen.getByTestId("diagram-output");
    const text = output.textContent ?? "";
    const rows = text.split("\n");

    // The visible window's rows plus the empty part after the final newline the renderer emits.
    expect(rows).toHaveLength(EXPECTED_WINDOW.height + 1);
    expect(rows[0]).toHaveLength(EXPECTED_WINDOW.width);
    expect(text).toContain("Hello");
    expect(text).toContain("World!");
    expect(container.querySelector("pre")).toBe(output);
  });

  it("0026-A5: a fresh render opens an empty diagram without importing drawing.ts", () => {
    stubViewport();
    const root = process.cwd();
    const appSource = readFileSync(join(root, "src", "App.tsx"), "utf8");
    expect(appSource).not.toContain("drawing.ts");

    const openSpy = vi.fn<OpenSession>((desc) => openWasmSession(desc));
    render(<App openSession={openSpy} />);

    expect(openSpy.mock.calls[0]?.[0]).toEqual({ next_id: 1, shapes: [] });
    const text = screen.getByTestId("diagram-output").textContent ?? "";
    expect(text).not.toContain("Hello");
    expect(text).not.toContain("World!");
    expect(text.trim()).toBe("");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0003-A2: keeps the drawing as a typed literal, never as JSON text", () => {
    const root = process.cwd();
    const drawingSource = readFileSync(join(root, "src", "drawing.ts"), "utf8");
    const appSource = readFileSync(join(root, "src", "App.tsx"), "utf8");

    expect(drawingSource).toContain("export const drawing: Description");
    expect(drawingSource).not.toContain("JSON.");
    expect(appSource).not.toContain("JSON.");
    expect(drawing.next_id).toBe(28);
    expect(drawing.shapes).toHaveLength(27);
  });

  it("0003-A3: stores owners in state sized to the visible window", () => {
    stubViewport();
    render(<App openSession={openSampleSession} />);

    expect(screen.getByTestId("owners-summary").textContent).toContain(
      `${EXPECTED_WINDOW.height} rows x ${EXPECTED_WINDOW.width} columns`,
    );
  });

  it("0003-A4: the session snapshot structurally equals the initial drawing", () => {
    const session = MonospaceSession.open(drawing);
    try {
      expect(session.describe()).toEqual(drawing);
    } finally {
      session.free();
    }
  });

  it("0003-A2: renders a small drawing through a session to its exact expected text", () => {
    const small: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    };

    const session = MonospaceSession.open(small);
    try {
      const picture = session.render({ x: 0, y: 0, width: 4, height: 3 });

      expect(picture.text).toBe("┌──┐\n│  │\n└──┘\n");
      expect(picture.owners).toEqual([
        [1, 1, 1, 1],
        [1, null, null, 1],
        [1, 1, 1, 1],
      ]);
    } finally {
      session.free();
    }
  });

  it("0003-A8: marks the front shape in an overlapped cell through a session", () => {
    const overlapping: Description = {
      next_id: 3,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
        {
          kind: "box",
          id: 2,
          at: { x: 2, y: 1 },
          size: { width: 4, height: 3 },
          stroke: "light",
        },
      ],
    };

    const session = MonospaceSession.open(overlapping);
    try {
      const picture = session.render({ x: 0, y: 0, width: 6, height: 4 });

      // Row 2 crosses both boxes: the later shape (2) decides the shared cells, the rest stay
      // with 1.
      expect(picture.owners[2]).toEqual([1, 1, 2, 1, null, 2]);
      expect(picture.text).toBe("┌──┐  \n│ ┌┼─┐\n└─┼┘ │\n  └──┘\n");
    } finally {
      session.free();
    }
  });

  it("0003-A1: installs monospace-wasm 0.1.11 from the release tarball and exports MonospaceSession", () => {
    const root = process.cwd();
    const tarball =
      "https://github.com/andresmoschini/monospace/releases/download/v0.1.11/monospace-wasm-v0.1.11-bundler.tar.gz";
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    const lock = readFileSync(join(root, "package-lock.json"), "utf8");

    expect(pkg.dependencies["monospace-wasm"]).toBe(tarball);
    expect(lock).toContain(tarball);
    expect(typeof MonospaceSession).toBe("function");
    expect(typeof MonospaceSession.open).toBe("function");
  });

  it("0003-A5, 0003-A6 and 0003-A7: a StrictMode session stays live, replacement frees the previous one, and alerts clear on the next success", async () => {
    const freeSpy = vi.spyOn(MonospaceSession.prototype, "free");
    const openSpy = vi.spyOn(MonospaceSession, "open");
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      );
    vi.stubGlobal("fetch", fetchFn);
    stubViewport();

    const { container, unmount } = render(
      <StrictMode>
        <App openSession={openSampleSession} />
      </StrictMode>,
    );

    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");

    // A failed generation keeps the initial picture and shows its alert.
    submitPrompt(container, "draw a login box");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not reach the generation service",
    );
    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");

    // The next successful generation replaces the session: the previous one is freed, the
    // alert clears, and the new picture and telemetry badge come from the accepted response.
    const freesBeforeReplace = freeSpy.mock.calls.length;
    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.getByTestId("diagram-output").textContent).toContain("Login");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(freeSpy.mock.calls.length).toBeGreaterThan(freesBeforeReplace);

    // Unmounting frees the active session.
    const freesBeforeUnmount = freeSpy.mock.calls.length;
    unmount();
    expect(freeSpy.mock.calls.length).toBeGreaterThan(freesBeforeUnmount);

    // Exact parity: every session opened under StrictMode, replacement and unmount
    // was freed exactly once — no discarded initializer leak survives.
    expect(freeSpy.mock.calls.length).toBe(openSpy.mock.calls.length);
  });

  it("0003-A5: frees the generated session when unmounted while a generation is in flight", async () => {
    const freeSpy = vi.spyOn(MonospaceSession.prototype, "free");
    const openSpy = vi.spyOn(MonospaceSession, "open");
    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    const fetchFn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchFn);
    stubViewport();

    const { container, unmount } = render(<App openSession={openSampleSession} />);
    submitPrompt(container, "draw a login box");
    expect(await screen.findByText("Generating your diagram…")).toBeTruthy();

    unmount();
    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(
      jsonResponse({
        candidate: validCandidate(),
        telemetry: {
          model: "test-model",
          latencyMs: 123,
          tokensPerSec: 45,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );

    // The accepted session is freed on arrival instead of being stored on the dead
    // component, so both the initial and accepted sessions open and free (2 each) and
    // no badge is rendered.
    await waitFor(() => {
      expect(openSpy.mock.calls.length).toBe(2);
      expect(freeSpy.mock.calls.length).toBe(2);
    });
    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
  });
});
