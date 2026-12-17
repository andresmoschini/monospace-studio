import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { drawing } from "./drawing.ts";
import { formatDiagramAsMarkdown, renderCompleteDiagramText } from "./canvas/complete-text.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function copyButton(): HTMLButtonElement {
  return screen.getByRole("button", {
    name: /Copy as Markdown/i,
  }) as unknown as HTMLButtonElement;
}

describe("App copy as Markdown (spec 0022)", () => {
  it("0022-A1: renders Copy as Markdown and disables it without a session or shapes", () => {
    render(
      <App
        openSession={() => {
          throw new Error("open refused for test");
        }}
      />,
    );
    expect(copyButton().disabled).toBe(true);
    cleanup();

    render(<App />);
    expect(screen.queryByRole("button", { name: /Copy diagram as text/i })).toBeNull();
    expect(copyButton().disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(copyButton().disabled).toBe(true);
  });

  it("0022-A2: copies the complete diagram wrapped in a text fence and shows confirmation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App />);

    const session = MonospaceSession.open(drawing);
    let completeText: string;
    try {
      completeText = renderCompleteDiagramText(session);
    } finally {
      session.free();
    }
    const expected = formatDiagramAsMarkdown(completeText);
    expect(completeText.endsWith("\n")).toBe(true);
    expect(expected).toBe(`\`\`\`text\n${completeText.slice(0, -1)}\n\`\`\``);
    expect(expected.endsWith("\n\n```")).toBe(false);

    fireEvent.click(copyButton());

    expect(writeText).toHaveBeenCalledWith(expected);
    expect(writeText.mock.calls[0]?.[0]).not.toBe(
      screen.getByTestId("diagram-output").textContent ?? "",
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Copied as Markdown/i })).toBeTruthy();
    });
  });

  it("0022-A3: Save diagram as text keeps exporting raw plain text without fences", async () => {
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
    render(<App />);

    const session = MonospaceSession.open(drawing);
    let completeText: string;
    try {
      completeText = renderCompleteDiagramText(session);
    } finally {
      session.free();
    }

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as text" }));

    expect(downloads).toEqual(["diagram.txt"]);
    expect(blobs).toHaveLength(1);
    const saved = await blobs[0]?.text();
    expect(saved).toBe(completeText);
    expect(saved).not.toContain("```");
  });

  it("0022-A4: a clipboard failure shows an alert and no copied confirmation", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("clipboard denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App />);

    fireEvent.click(copyButton());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("clipboard denied");
    expect(screen.queryByRole("button", { name: /Copied as Markdown/i })).toBeNull();
    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");
  });
});
