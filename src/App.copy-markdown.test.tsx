import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { openWasmSession } from "./session/wasm-session.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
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

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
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

    render(<App openSession={openSampleSession} />);
    expect(screen.queryByRole("button", { name: /Copy diagram as text/i })).toBeNull();
    expect(copyButton().disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(copyButton().disabled).toBe(true);
  });

  it("0022-A2 0049-A2: copies the complete diagram wrapped in a text fence and shows a toast", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openSampleSession} />);
    const labelBefore = copyButton().textContent;

    const session = openWasmSession(drawing);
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
      expect(screen.getByRole("status").textContent).toBe("Copied as Markdown");
    });
    expect(copyButton().textContent).toBe(labelBefore);
    expect(copyButton().textContent).toContain("Copy as Markdown");
    expect(screen.queryByRole("button", { name: /Copied as Markdown/i })).toBeNull();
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
    render(<App openSession={openSampleSession} />);

    const session = openWasmSession(drawing);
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

  it("0022-A4 0049-A2: a clipboard failure shows an error toast and no copied confirmation", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("clipboard denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openSampleSession} />);

    fireEvent.click(copyButton());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("clipboard denied");
    expect(alert.className).toContain("toast-error");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copied as Markdown/i })).toBeNull();
    expect(screen.getByTestId("diagram-output").textContent).toContain("Hello");
  });

  it("0022-A4 0049-A2: missing Clipboard API shows an error toast and no copied confirmation", () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    render(<App openSession={openSampleSession} />);

    fireEvent.click(copyButton());

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Clipboard API is not available");
    expect(alert.className).toContain("toast-error");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copied as Markdown/i })).toBeNull();
  });

  it("0022-A4 0049-A2: a later clipboard failure replaces the copied toast and a retry replaces it back", async () => {
    const retry = deferred<void>();
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("second failed"))
      .mockReturnValueOnce(retry.promise);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openSampleSession} />);

    fireEvent.click(copyButton());
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Copied as Markdown");
    });

    fireEvent.click(copyButton());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("second failed");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copied as Markdown/i })).toBeNull();
    expect(copyButton().textContent).toContain("Copy as Markdown");

    fireEvent.click(copyButton());
    expect(screen.getByRole("alert").textContent).toContain("second failed");

    retry.resolve();
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("status").textContent).toBe("Copied as Markdown");
    });
  });

  it("0022-A4: late clipboard resolution or rejection after unmount is ignored", async () => {
    const pendingResolve = deferred<void>();
    const writeTextResolve = vi.fn().mockReturnValue(pendingResolve.promise);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextResolve },
      configurable: true,
    });
    const first = render(<App openSession={openSampleSession} />);

    fireEvent.click(copyButton());
    first.unmount();

    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    pendingResolve.resolve();
    await flushMicrotasks();
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    const pendingReject = deferred<void>();
    const writeTextReject = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(pendingReject.promise);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextReject },
      configurable: true,
    });
    const second = render(<App openSession={openSampleSession} />);

    fireEvent.click(copyButton());
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Copied as Markdown");
    });

    fireEvent.click(copyButton());
    second.unmount();

    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
    pendingReject.reject(new Error("late failure"));
    await flushMicrotasks();
    expect(clearTimeoutSpy).not.toHaveBeenCalled();
  });

  it("0049-A1: replaces toolbar emojis and duplicate glyphs with distinct inline SVG icons", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });

    const copyIcon = copyButton().querySelector('svg[data-icon="copy"]');
    const duplicateIcon = screen
      .getByRole("button", { name: "Duplicate" })
      .querySelector('svg[data-icon="duplicate"]');
    const saveJsonIcon = screen
      .getByRole("button", { name: "Save diagram as JSON" })
      .querySelector('svg[data-icon="save-json"]');
    const saveTextIcon = screen
      .getByRole("button", { name: "Save diagram as text" })
      .querySelector('svg[data-icon="save-text"]');
    const openIcon = screen
      .getByLabelText("Open JSON file")
      .closest("label")
      ?.querySelector('svg[data-icon="open"]');

    expect(copyIcon).not.toBeNull();
    expect(duplicateIcon).not.toBeNull();
    expect(copyIcon?.getAttribute("data-icon")).not.toBe(duplicateIcon?.getAttribute("data-icon"));
    expect(saveJsonIcon).not.toBeNull();
    expect(saveTextIcon).not.toBeNull();
    expect(saveJsonIcon?.getAttribute("data-icon")).not.toBe(
      saveTextIcon?.getAttribute("data-icon"),
    );
    expect(openIcon).not.toBeNull();
    expect(screen.getByRole("button", { name: "Zoom out" }).querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Zoom in" }).querySelector("svg")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /Center view/i }).querySelector('svg[data-icon="center"]'),
    ).not.toBeNull();

    expect(toolbar.textContent).not.toContain("📂");
    expect(toolbar.textContent).not.toContain("⧉");
    expect(toolbar.textContent).not.toContain("⬇");
    expect(toolbar.textContent).not.toContain("⊞");
    expect(toolbar.textContent).not.toContain("⌖");
  });
});
