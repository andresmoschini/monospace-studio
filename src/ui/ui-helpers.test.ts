import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./clipboard.ts";
import { downloadTextFile } from "./download.ts";
import { useTimedFeedback } from "./use-timed-feedback.ts";

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

describe("useTimedFeedback", () => {
  it("stays active one millisecond before expiry and returns to idle at the duration", () => {
    const { result } = renderHook(() => useTimedFeedback<boolean>(false, false, 2000));

    act(() => {
      result.current.activate(true);
    });
    expect(result.current.value).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(result.current.value).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.value).toBe(false);
  });

  it("restarts with changing values through the next/later highlight timing", () => {
    const { result } = renderHook(() =>
      useTimedFeedback<"next" | "later" | null>(null, null, 1800),
    );

    act(() => {
      result.current.activate("next");
    });
    expect(result.current.value).toBe("next");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      result.current.activate("later");
    });
    expect(result.current.value).toBe("later");

    act(() => {
      vi.advanceTimersByTime(1799);
    });
    expect(result.current.value).toBe("later");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.value).toBeNull();
  });

  it("reset cancels the pending timer by the id returned by activate's setTimeout", () => {
    const setSpy = vi.spyOn(window, "setTimeout");
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const { result } = renderHook(() => useTimedFeedback<boolean>(false, false, 2000));

    act(() => {
      result.current.activate(true);
    });
    const timerId: unknown = setSpy.mock.results[0]?.value;
    expect(timerId).toBeDefined();
    expect(result.current.value).toBe(true);

    act(() => {
      result.current.reset();
    });
    expect(clearSpy).toHaveBeenCalledWith(timerId);
    expect(result.current.value).toBe(false);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.value).toBe(false);
  });

  it("cancels the concrete pending timer on unmount", () => {
    const setSpy = vi.spyOn(window, "setTimeout");
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const { result, unmount } = renderHook(() => useTimedFeedback<boolean>(false, false, 2000));

    act(() => {
      result.current.activate(true);
    });
    const timerId: unknown = setSpy.mock.results[0]?.value;
    expect(timerId).toBeDefined();

    unmount();
    expect(clearSpy).toHaveBeenCalledWith(timerId);
  });
});

describe("copyText", () => {
  it("calls onDone after the clipboard write resolves, not synchronously", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onDone = vi.fn();

    copyText("hello", onDone);
    expect(onDone).not.toHaveBeenCalled();

    await flushMicrotasks();
    expect(writeText).toHaveBeenCalledWith("hello");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("calls onDone when the clipboard write rejects (current completion semantics)", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onDone = vi.fn();

    copyText("hello", onDone);
    await flushMicrotasks();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("calls onDone when the Clipboard API is unavailable (current completion semantics)", () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const onDone = vi.fn();

    copyText("hello", onDone);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("calls onError instead of onDone when the clipboard write rejects", async () => {
    const failure = new Error("denied");
    const writeText = vi.fn().mockRejectedValue(failure);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onDone = vi.fn();
    const onError = vi.fn();

    copyText("hello", onDone, onError);
    await flushMicrotasks();

    expect(onDone).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it("calls onError instead of onDone when writeText throws synchronously", () => {
    const failure = new Error("sync throw");
    const writeText = vi.fn(() => {
      throw failure;
    });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onDone = vi.fn();
    const onError = vi.fn();

    copyText("hello", onDone, onError);

    expect(onDone).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it("falls back to onDone when writeText throws synchronously and onError is omitted", () => {
    const writeText = vi.fn(() => {
      throw new Error("sync throw");
    });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onDone = vi.fn();

    copyText("hello", onDone);

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith();
  });

  it("calls onError instead of onDone when the Clipboard API or writeText is unavailable", () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const onDone = vi.fn();
    const onError = vi.fn();

    copyText("hello", onDone, onError);

    expect(onDone).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect((onError.mock.calls[0]?.[0] as Error).message).toBe("Clipboard API is not available");

    onError.mockClear();
    Object.defineProperty(navigator, "clipboard", { value: {}, configurable: true });

    copyText("hello", onDone, onError);

    expect(onDone).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0]?.[0] as Error).message).toBe("Clipboard API is not available");
  });
});

describe("downloadTextFile", () => {
  it("0007-A5 0007-A6: downloads the contents through a blob URL, carries the filename, and revokes it afterwards", async () => {
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob): string => {
      blobs.push(blob);
      return "blob:diagram";
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    let clickedDownload = "";
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownload = this.download;
    });

    downloadTextFile("diagram.txt", "hello text", "text/plain");

    expect(click).toHaveBeenCalledTimes(1);
    expect(clickedDownload).toBe("diagram.txt");
    expect(blobs).toHaveLength(1);
    expect(await blobs[0]?.text()).toBe("hello text");
    expect(blobs[0]?.type).toBe("text/plain");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:diagram");
  });

  it("0007-A5 0007-A6: revokes the blob URL even when the anchor click throws", () => {
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn((): string => "blob:diagram"),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("click refused");
    });

    expect(() => downloadTextFile("diagram.json", "{}", "application/json")).toThrow(
      "click refused",
    );
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:diagram");
  });
});
