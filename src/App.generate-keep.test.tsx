import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function keepDrawingCheckbox(): HTMLInputElement {
  return screen.getByLabelText("Keep current drawing") as unknown as HTMLInputElement;
}

describe("App keep current drawing (spec 0014)", () => {
  it("0014-A1: the Keep current drawing checkbox is unchecked by default and toggling starts no generation", () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error("fetch must not be called")));
    vi.stubGlobal("fetch", fetchFn);
    render(<App />);

    const checkbox = keepDrawingCheckbox();
    expect(checkbox.checked).toBe(false);

    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(screen.queryByText("Generating your diagram…")).toBeNull();

    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
