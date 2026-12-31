import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";
import { clickDiagramCell } from "./test/support/stage-hit-test.ts";
import { drawing } from "./drawing.ts";
import { MAX_SHARE_URL_LENGTH, decodeDiagramHash, encodeDiagramHash } from "./share/url-codec.ts";
import type { OpenSession } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  window.history.replaceState(null, "", window.location.pathname);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", window.location.pathname);
});

function shareButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Share" }) as unknown as HTMLButtonElement;
}

function typeText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
}

const SHARED_DIAGRAM = JSON.stringify({
  next_id: 2,
  shapes: [
    {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 20, height: 3 },
      stroke: "light",
      text: "Shared text",
    },
  ],
});

function randomText(length: number): string {
  let state = 0x12345678;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let index = 0; index < length; index += 1) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    result += alphabet[state % alphabet.length];
  }
  return result;
}

async function flushAsync(): Promise<void> {
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function createDeferred<T = void>(): {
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

function stubDeferredStream(globalName: "CompressionStream" | "DecompressionStream"): {
  started: Promise<void>;
  finished: Promise<void>;
  release: () => void;
} {
  const NativeStream =
    globalName === "CompressionStream"
      ? globalThis.CompressionStream
      : globalThis.DecompressionStream;
  const gate = createDeferred();
  const started = createDeferred();
  const finished = createDeferred();

  class DeferredStream {
    readonly writable: WritableStream<BufferSource>;
    readonly readable: ReadableStream<Uint8Array<ArrayBuffer>>;

    constructor(format: CompressionFormat) {
      const inner = new NativeStream(format);
      this.writable = inner.writable;
      const innerReader = inner.readable.getReader();
      this.readable = new ReadableStream<Uint8Array<ArrayBuffer>>({
        async pull(controller) {
          started.resolve();
          await gate.promise;
          const { done, value } = await innerReader.read();
          if (done) {
            controller.close();
            finished.resolve();
          } else {
            controller.enqueue(value);
          }
        },
        cancel(reason) {
          finished.resolve();
          return innerReader.cancel(reason);
        },
      });
    }
  }

  vi.stubGlobal(globalName, DeferredStream);
  return {
    started: started.promise,
    finished: finished.promise,
    release: () => gate.resolve(),
  };
}

describe("App share diagram URL (spec 0024)", () => {
  it("0049-A5: places Share inside Toolbar File", () => {
    render(<App openSession={openSampleSession} />);
    const toolbar = screen.getByRole("navigation", { name: "Editor tools" });
    const share = within(toolbar).getByRole("button", { name: "Share" });
    const fileSection = share.closest(".toolbar-section");
    expect(fileSection).not.toBeNull();
    expect(within(fileSection as HTMLElement).getByText("File")).toBeTruthy();
  });

  it("0024-A2 0049-A2: Share copies a #d=v1 payload URL encoding the current diagram and shows a toast", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openSampleSession} />);
    const labelBefore = shareButton().textContent;

    expect(shareButton().disabled).toBe(false);
    fireEvent.click(shareButton());

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const url = String(writeText.mock.calls[0]?.[0]);
    expect(url.startsWith(`${window.location.origin}${window.location.pathname}#d=v1.`)).toBe(true);
    const session = MonospaceSession.open(drawing);
    let serialized: string;
    try {
      serialized = session.serialize();
    } finally {
      session.free();
    }
    expect(await decodeDiagramHash(new URL(url).hash)).toBe(serialized);
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Share link copied");
    });
    expect(shareButton().textContent).toBe(labelBefore);
    expect(shareButton().textContent).toBe("Share");
    expect(screen.queryByRole("button", { name: "Copied link" })).toBeNull();
  });

  it("0024-A2 0049-A2 0051-A9: Share refuses URLs over the length cap with an error toast and no clipboard write", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const huge = new FakeSession({
      description: {
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 20, height: 3 },
            stroke: "light",
            text: randomText(25_000),
          },
        ],
      },
      renderText: (window) => `${"huge".padEnd(window.width, " ")}\n`,
    });
    render(<App openSession={() => huge} />);

    fireEvent.click(shareButton());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("too large for a shareable link");
    expect(alert.textContent).toContain("Use Save instead.");
    expect(alert.textContent).not.toContain("Save diagram as JSON");
    expect(alert.className).toContain("toast-error");
    expect(screen.queryByRole("status")).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
    expect(MAX_SHARE_URL_LENGTH).toBe(16_384);
  });

  it("0024-A2 0049-A2: Share is disabled without an active session and shows an error toast on clipboard failure", async () => {
    const failing = render(
      <App
        openSession={() => {
          throw new Error("open refused for test");
        }}
      />,
    );
    expect(shareButton().disabled).toBe(true);
    failing.unmount();

    const writeText = vi.fn().mockRejectedValue(new Error("clipboard denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<App openSession={openSampleSession} />);
    fireEvent.click(shareButton());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("clipboard denied");
    expect(alert.className).toContain("toast-error");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copied link" })).toBeNull();
    expect(shareButton().textContent).toBe("Share");
  });

  it("0024-A3: opening with a valid #d hash adopts the diagram with empty undo/redo history", async () => {
    const hash = await encodeDiagramHash(SHARED_DIAGRAM);
    window.history.replaceState(null, "", hash);
    render(
      <StrictMode>
        <App openSession={openSampleSession} />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(typeText()).toContain("Shared text");
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0024-A4: corrupted, unknown-version, and invalid-diagram hashes alert and keep the initial sample", async () => {
    for (const hash of [
      "#d=v1.",
      "#d=v1.bad*chars",
      "#d=v1.AAAA",
      "#d=v2.abc",
      await encodeDiagramHash(JSON.stringify({ next_id: 1, shapes: "bad" })),
      await encodeDiagramHash("not json"),
    ]) {
      window.history.replaceState(null, "", hash);
      const view = render(<App openSession={openSampleSession} />);
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Invalid shared diagram link");
      expect(typeText()).toContain("Hello");
      expect(typeText()).toContain("World!");
      view.unmount();
    }
  });

  it("0024-A5: recorded mutations and file replacement remove any #d hash from the address bar", async () => {
    const hash = await encodeDiagramHash(SHARED_DIAGRAM);
    const urlWithHash = `${window.location.pathname}?ref=test${hash}`;
    window.history.replaceState(null, "", urlWithHash);
    render(<App openSession={openSampleSession} />);
    await waitFor(() => {
      expect(typeText()).toContain("Shared text");
    });
    expect(window.location.search).toBe("?ref=test");
    expect(window.location.hash).toBe(hash);

    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(window.location.search).toBe("?ref=test");
    expect(window.location.hash).toBe("");

    window.history.replaceState(null, "", urlWithHash);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(window.location.search).toBe("?ref=test");
    expect(window.location.hash).toBe("");

    window.history.replaceState(null, "", urlWithHash);
    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File([SHARED_DIAGRAM], "diagram.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(typeText()).toContain("Shared text");
    });
    expect(window.location.search).toBe("?ref=test");
    expect(window.location.hash).toBe("");

    window.history.replaceState(null, "", urlWithHash);
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(window.location.search).toBe("?ref=test");
    expect(window.location.hash).toBe("");
  });

  it("0024-A3 0024-A5: ignores stale startup hash decode after Clear or Open JSON and frees aborted sessions", async () => {
    const hash = await encodeDiagramHash(SHARED_DIAGRAM);

    // 1. Clear during pending decode prevents stale hash adoption and skips openSession.
    window.history.replaceState(null, "", hash);
    const clearDefer = stubDeferredStream("DecompressionStream");
    const clearOpenSpy = vi.fn<OpenSession>((desc) => openSampleSession(desc));
    const clearView = render(<App openSession={clearOpenSpy} />);
    await clearDefer.started;
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(window.location.hash).toBe("");
    clearDefer.release();
    await clearDefer.finished;
    await flushAsync();
    expect(clearOpenSpy).toHaveBeenCalledTimes(1);
    expect(typeText()).not.toContain("Shared text");
    expect(screen.queryByRole("alert")).toBeNull();
    clearView.unmount();
    vi.unstubAllGlobals();

    // 2. Open JSON during pending decode keeps the opened diagram.
    window.history.replaceState(null, "", hash);
    const openDefer = stubDeferredStream("DecompressionStream");
    const openJsonSpy = vi.fn<OpenSession>((desc) => openWasmSession(desc));
    const openedDiagram = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 16, height: 3 },
          stroke: "light",
          text: "Opened file",
        },
      ],
    });
    const openView = render(<App openSession={openJsonSpy} />);
    await openDefer.started;
    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File([openedDiagram], "opened.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(typeText()).toContain("Opened file");
    });
    expect(window.location.hash).toBe("");
    openDefer.release();
    await openDefer.finished;
    await flushAsync();
    expect(openJsonSpy).toHaveBeenCalledTimes(2);
    expect(typeText()).toContain("Opened file");
    expect(typeText()).not.toContain("Shared text");
    openView.unmount();
    vi.unstubAllGlobals();

    // 3. Hash change before post-open adoption frees the newly opened session instead of leaking it.
    window.history.replaceState(null, "", hash);
    const abortedSessions: FakeSession[] = [];
    const postOpenSpy = vi.fn<OpenSession>((desc) => {
      if (typeof desc === "string") {
        window.history.replaceState(null, "", window.location.pathname);
        const session = new FakeSession({
          description: desc,
          renderText: (win) => `${"Shared text".padEnd(win.width, " ")}\n`,
        });
        abortedSessions.push(session);
        return session;
      }
      return openSampleSession(desc);
    });
    render(<App openSession={postOpenSpy} />);
    await waitFor(() => {
      expect(postOpenSpy).toHaveBeenCalledTimes(2);
      expect(abortedSessions[0]?.freed).toBe(true);
    });
    expect(abortedSessions[0]?.freeCount).toBe(1);
    expect(typeText()).toContain("Hello");
    expect(typeText()).not.toContain("Shared text");
  });

  it("0024-A2 0049-A2: replaces share toast feedback on subsequent errors/size-cap and skips post-unmount share callbacks", async () => {
    // 1. Subsequent clipboard error replaces active "Share link copied" toast feedback.
    const writeText = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("clipboard denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const clipboardView = render(<App openSession={openSampleSession} />);
    fireEvent.click(shareButton());
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Share link copied");
    });
    fireEvent.click(shareButton());
    const clipboardAlert = await screen.findByRole("alert");
    expect(clipboardAlert.textContent).toContain("clipboard denied");
    expect(screen.queryByRole("status")).toBeNull();
    expect(shareButton()).toBeTruthy();
    clipboardView.unmount();

    // 2. Subsequent size-cap or serialize error resets active "Copied link" feedback.
    const secondWriteText = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: secondWriteText },
      configurable: true,
    });
    let serializeCount = 0;
    const hugeOnSecond = new FakeSession({
      description: SHARED_DIAGRAM,
      renderText: (win) => `${"Shared text".padEnd(win.width, " ")}\n`,
    });
    vi.spyOn(hugeOnSecond, "serialize").mockImplementation(() => {
      serializeCount += 1;
      if (serializeCount === 1 || serializeCount === 3) {
        return SHARED_DIAGRAM;
      }
      if (serializeCount === 2) {
        return JSON.stringify({
          next_id: 2,
          shapes: [
            {
              kind: "box",
              id: 1,
              at: { x: 0, y: 0 },
              size: { width: 20, height: 3 },
              stroke: "light",
              text: randomText(25_000),
            },
          ],
        });
      }
      throw new Error("serialize failed");
    });
    const capView = render(<App openSession={() => hugeOnSecond} />);
    fireEvent.click(shareButton());
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Share link copied");
    });
    fireEvent.click(shareButton());
    const capAlert = await screen.findByRole("alert");
    expect(capAlert.textContent).toContain("too large for a shareable link");
    expect(screen.queryByRole("status")).toBeNull();
    expect(secondWriteText).toHaveBeenCalledTimes(1);

    fireEvent.click(shareButton());
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Share link copied");
    });
    fireEvent.click(shareButton());
    const serializeAlert = await screen.findByRole("alert");
    expect(serializeAlert.textContent).toContain("serialize failed");
    expect(screen.queryByRole("status")).toBeNull();
    capView.unmount();

    const encodeWriteText = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: encodeWriteText },
      configurable: true,
    });
    const NativeCompressionStream = globalThis.CompressionStream;
    let compressCalls = 0;
    vi.stubGlobal(
      "CompressionStream",
      class FailingSecondCompressionStream {
        readonly writable: WritableStream<BufferSource>;
        readonly readable: ReadableStream<Uint8Array<ArrayBuffer>>;

        constructor(format: CompressionFormat) {
          compressCalls += 1;
          if (compressCalls === 2) {
            throw new Error("compression failed");
          }
          const inner = new NativeCompressionStream(format);
          this.writable = inner.writable;
          this.readable = inner.readable;
        }
      },
    );
    const encodeView = render(<App openSession={openSampleSession} />);
    fireEvent.click(shareButton());
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Share link copied");
    });
    fireEvent.click(shareButton());
    const encodeAlert = await screen.findByRole("alert");
    expect(encodeAlert.textContent).toContain("compression failed");
    expect(screen.queryByRole("status")).toBeNull();
    expect(encodeWriteText).toHaveBeenCalledTimes(1);
    encodeView.unmount();
    vi.unstubAllGlobals();

    // 3. Unmounting while encodeDiagramHash or clipboard writeText is pending skips post-unmount work.
    const unmountWriteText = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: unmountWriteText },
      configurable: true,
    });
    const compressDefer = stubDeferredStream("CompressionStream");
    const unmountCompressView = render(<App openSession={openSampleSession} />);
    fireEvent.click(shareButton());
    await compressDefer.started;
    unmountCompressView.unmount();
    compressDefer.release();
    await compressDefer.finished;
    await flushAsync();
    expect(unmountWriteText).not.toHaveBeenCalled();
    vi.unstubAllGlobals();

    const resolveDefer = createDeferred();
    const resolveClipboardWrite = vi.fn(() => resolveDefer.promise);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: resolveClipboardWrite },
      configurable: true,
    });
    const resolveClipboardView = render(<App openSession={openSampleSession} />);
    fireEvent.click(shareButton());
    await waitFor(() => {
      expect(resolveClipboardWrite).toHaveBeenCalledTimes(1);
    });
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    resolveClipboardView.unmount();
    resolveDefer.resolve();
    await flushAsync();
    expect(setTimeoutSpy.mock.calls.some(([, ms]) => ms === 3000)).toBe(false);
    setTimeoutSpy.mockRestore();

    const clipboardDefer = createDeferred();
    const pendingClipboardWrite = vi.fn(() => clipboardDefer.promise);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: pendingClipboardWrite },
      configurable: true,
    });
    const unmountClipboardView = render(<App openSession={openSampleSession} />);
    fireEvent.click(shareButton());
    await waitFor(() => {
      expect(pendingClipboardWrite).toHaveBeenCalledTimes(1);
    });
    unmountClipboardView.unmount();
    clipboardDefer.reject(new Error("late clipboard error"));
    await flushAsync();
  });
});
