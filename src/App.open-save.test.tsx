import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { openWasmSession } from "./session/wasm-session.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { drawing } from "./drawing.ts";
import { renderCompleteDiagramText } from "./canvas/complete-text.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubDownloads(): { blobs: Blob[]; downloads: string[] } {
  const blobs: Blob[] = [];
  const downloads: string[] = [];
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob): string => {
      blobs.push(blob);
      return "blob:diagram";
    }),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });
  return { blobs, downloads };
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name });
}

// Same jsdom geometry stub as the selection tests: the <pre> rect sits at
// (100, 100) with zero padding under fallback 16px-font metrics.
function clickFirstCell(): void {
  const pre = screen.getByTestId("diagram-output");
  const rect = {
    x: 100,
    y: 100,
    left: 100,
    top: 100,
    width: 1000,
    height: 600,
    right: 1100,
    bottom: 700,
    toJSON: () => ({}),
  } as unknown as DOMRect;
  Object.defineProperty(pre, "getBoundingClientRect", { configurable: true, value: () => rect });
  fireEvent.click(pre, { clientX: 104, clientY: 109 });
}

function chooseJsonFile(contents: string): HTMLInputElement {
  const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  const file = new File([contents], "diagram.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
  return input;
}

const LOGIN_FILE = JSON.stringify({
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

describe("App open and save files (spec 0007)", () => {
  it("0007-A5: saving as JSON downloads exactly session.serialize() for the current session", async () => {
    const { blobs, downloads } = stubDownloads();
    render(<App openSession={openSampleSession} />);

    const session = MonospaceSession.open(drawing);
    let expected: string;
    try {
      expected = session.serialize();
    } finally {
      session.free();
    }

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as JSON" }));

    expect(blobs).toHaveLength(1);
    expect(downloads).toEqual(["diagram.json"]);
    expect(blobs[0]?.type).toBe("application/json");
    expect(await blobs[0]?.text()).toBe(expected);
  });

  it("0007-A6: saving as text downloads the complete diagram rendered over its footprint", async () => {
    const { blobs, downloads } = stubDownloads();
    render(<App openSession={openSampleSession} />);

    const session = openWasmSession(drawing);
    let expected: string;
    try {
      expected = renderCompleteDiagramText(session);
    } finally {
      session.free();
    }

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as text" }));

    expect(blobs).toHaveLength(1);
    expect(downloads).toEqual(["diagram.txt"]);
    expect(blobs[0]?.type).toBe("text/plain");
    expect(await blobs[0]?.text()).toBe(expected);
    expect(expected).toContain("Hello");
  });

  it("0007-A1 0007-A2: choosing a valid .json file opens it through the session factory, replaces the picture and selection, and starts with empty history", async () => {
    const openSpy = vi.spyOn(MonospaceSession, "open");
    render(<App openSession={openSampleSession} />);

    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    expect(input.getAttribute("accept")).toBe(".json");
    expect(pictureText()).toContain("Hello");

    clickFirstCell();
    expect(screen.getByTestId("selected-shape").textContent).toBe("Selected shape: 1");

    chooseJsonFile(LOGIN_FILE);
    // The input resets so choosing the same file again still fires a change.
    expect(input.value).toBe("");
    await waitFor(() => {
      expect(pictureText()).toContain("Login");
    });

    expect(openSpy).toHaveBeenCalledWith(LOGIN_FILE);
    expect(pictureText()).not.toContain("Hello");
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
    expect(namedButton("Undo").disabled).toBe(true);
    expect(namedButton("Redo").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("0007-A4 0007-A6: opening an empty-diagram file succeeds and renders an empty canvas; saving it as text downloads an empty file", async () => {
    const { blobs } = stubDownloads();
    render(<App openSession={openSampleSession} />);

    chooseJsonFile(JSON.stringify({ next_id: 1, shapes: [] }));
    await waitFor(() => {
      expect(pictureText().trim()).toBe("");
    });

    expect(screen.getByTestId("diagram-output")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as text" }));
    expect(blobs).toHaveLength(1);
    expect(await blobs[0]?.text()).toBe("");
  });

  it("0007-A1: opening a file clears an active generation telemetry badge", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidate: LOGIN_FILE,
            telemetry: {
              model: "test-model",
              latencyMs: 123,
              tokensPerSec: 45,
              profile: "luna-medium",
              effort: "medium",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const { container } = render(<App openSession={openSampleSession} />);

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

    chooseJsonFile(LOGIN_FILE);
    await waitFor(() => {
      expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    });
    expect(pictureText()).toContain("Login");
  });

  it("0007-A3: an invalid file shows the refusal as a visible alert and leaves the previous session and picture unchanged", async () => {
    const { blobs } = stubDownloads();
    render(<App openSession={openSampleSession} />);
    expect(pictureText()).toContain("Hello");

    const session = MonospaceSession.open(drawing);
    let expectedSerialize: string;
    try {
      expectedSerialize = session.serialize();
    } finally {
      session.free();
    }

    chooseJsonFile("this is not json");
    expect((await screen.findByRole("alert")).textContent).toContain("expected ident");
    expect(pictureText()).toContain("Hello");

    chooseJsonFile(JSON.stringify({ next_id: 1, shapes: [{ kind: "nope" }] }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("unknown variant");
    });
    expect(pictureText()).toContain("Hello");

    // The previous session is not just pictured: it is still the live one.
    fireEvent.click(screen.getByRole("button", { name: "Save diagram as JSON" }));
    expect(blobs).toHaveLength(1);
    expect(await blobs[0]?.text()).toBe(expectedSerialize);
  });

  it("0007-A3: a file whose text cannot be read shows the error as an alert and keeps the picture", async () => {
    render(<App openSession={openSampleSession} />);
    expect(pictureText()).toContain("Hello");

    const file = new File(["unused"], "diagram.json", { type: "application/json" });
    Object.defineProperty(file, "text", {
      value: (): Promise<string> => Promise.reject(new Error("read refused for test")),
    });
    const input = screen.getByLabelText("Open JSON file");
    fireEvent.change(input, { target: { files: [file] } });

    expect((await screen.findByRole("alert")).textContent).toContain("read refused for test");
    expect(pictureText()).toContain("Hello");
  });
});
