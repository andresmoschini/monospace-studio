import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toast } from "./Toast.tsx";
import { TOAST_DURATION_MS, useToast } from "./use-toast.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Toast", () => {
  it("renders nothing when there is no toast message", () => {
    const { container } = render(<Toast toast={null} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders informational toasts with role=status and no action buttons", () => {
    render(<Toast toast={{ id: 1, message: "Copied as Markdown", variant: "info" }} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Copied as Markdown");
    expect(status.className).toContain("toast-info");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByTestId("toast-container").querySelectorAll("button")).toHaveLength(0);
  });

  it("renders error toasts with role=alert and no action buttons", () => {
    render(<Toast toast={{ id: 2, message: "Could not copy diagram", variant: "error" }} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Could not copy diagram");
    expect(alert.className).toContain("toast-error");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the toast container pointer-inert so it never blocks the canvas", () => {
    const css = readFileSync(join(process.cwd(), "src", "styles", "layout.css"), "utf8");
    const containerRule = /\.toast-container\s*\{[^}]*\}/u.exec(css)?.[0] ?? "";
    const toastRule = /\.toast\s*\{[^}]*\}/u.exec(css)?.[0] ?? "";
    expect(containerRule).toContain("pointer-events: none");
    expect(toastRule).toContain("pointer-events: none");
  });
});

describe("useToast", () => {
  it("shows an informational toast by default and auto-dismisses after about 3 seconds", () => {
    expect(TOAST_DURATION_MS).toBe(3000);
    const { result } = renderHook(() => useToast());

    act(() => {
      result.current.showToast("Share link copied");
    });
    expect(result.current.toast).toEqual({
      id: 1,
      message: "Share link copied",
      variant: "info",
    });

    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(result.current.toast?.message).toBe("Share link copied");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.toast).toBeNull();
  });

  it("supports the error variant and replaces an active toast while restarting the timer", () => {
    const { result } = renderHook(() => useToast(1000));

    act(() => {
      result.current.showToast("Copied as Markdown");
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    act(() => {
      result.current.showToast("Could not copy diagram", "error");
    });
    expect(result.current.toast).toEqual({
      id: 2,
      message: "Could not copy diagram",
      variant: "error",
    });

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(result.current.toast?.variant).toBe("error");

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(result.current.toast).toBeNull();
  });

  it("dismisses immediately and cancels the pending timer", () => {
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const { result } = renderHook(() => useToast());

    act(() => {
      result.current.showToast("Canvas cleared");
    });
    act(() => {
      result.current.dismissToast();
    });
    expect(result.current.toast).toBeNull();
    expect(clearSpy).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.dismissToast();
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.toast).toBeNull();
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it("cancels the concrete pending timer on unmount", () => {
    const setSpy = vi.spyOn(window, "setTimeout");
    const clearSpy = vi.spyOn(window, "clearTimeout");
    const { result, unmount } = renderHook(() => useToast());

    act(() => {
      result.current.showToast("Copied as Markdown");
    });
    const timerId: unknown = setSpy.mock.results[0]?.value;
    expect(timerId).toBeDefined();

    unmount();
    expect(clearSpy).toHaveBeenCalledWith(timerId);
  });
});
