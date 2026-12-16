import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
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

describe("App open and save files (spec 0007)", () => {
  it("0007-A5: saving as JSON downloads exactly session.serialize() for the current session", async () => {
    const { blobs, downloads } = stubDownloads();
    render(<App />);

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
    render(<App />);

    const session = MonospaceSession.open(drawing);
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
});
