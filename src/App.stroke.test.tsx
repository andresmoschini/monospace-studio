import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { COMING_NEXT_TOOLS } from "./workspace/tools.ts";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function clickCell(row: number, column: number): void {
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
  fireEvent.click(pre, { clientX: 100 + column * 10 + 4, clientY: 100 + row * 20 + 9 });
}

function strokeSelect(): HTMLSelectElement {
  return screen.getByLabelText("Stroke") as unknown as HTMLSelectElement;
}

function optionSummary(
  select: HTMLSelectElement,
): { value: string; label: string; disabled: boolean }[] {
  return Array.from(select.options).map((option) => ({
    value: option.value,
    label: option.textContent ?? "",
    disabled: option.disabled,
  }));
}

function ownersAtOrigin(): (window: WindowRect) => (number | null)[][] {
  return (window) =>
    Array.from({ length: window.height }, (_, row) =>
      Array.from({ length: window.width }, (_, column) => (row === 0 && column === 0 ? 1 : null)),
    );
}

describe("App stroke select (spec 0028)", () => {
  it("0028-A1: shows a labelled Stroke select with exactly the five standalone options", () => {
    render(<App openSession={openSampleSession} />);
    const select = strokeSelect();
    expect(select.disabled).toBe(true);

    clickCell(0, 0);
    expect(select.disabled).toBe(false);
    expect(select.value).toBe("light");
    expect(optionSummary(select)).toEqual([
      { value: "light", label: "Light", disabled: false },
      { value: "light-round", label: "Light round", disabled: false },
      { value: "heavy", label: "Heavy", disabled: false },
      { value: "double", label: "Double", disabled: false },
      { value: "ascii", label: "ASCII", disabled: false },
    ]);
  });

  it("0028-A1: is disabled with no session and shows an unknown current stroke as a selected disabled fallback", () => {
    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    const first = render(<App openSession={failingOpen} />);
    expect(strokeSelect().disabled).toBe(true);
    first.unmount();

    const description: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "thick" },
      ],
    };
    const fake = new FakeSession({ description, owners: ownersAtOrigin() });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);

    const select = strokeSelect();
    expect(select.disabled).toBe(false);
    expect(select.value).toBe("thick");
    expect(select.options[0]?.value).toBe("thick");
    expect(select.options[0]?.disabled).toBe(true);
    expect(select.options[0]?.selected).toBe(true);
    expect(select.options[1]?.value).toBe("light");
    expect(select.options[1]?.disabled).toBe(false);
  });

  it("0028-A5: the change-stroke ghost tool and the Coming Next section are gone", () => {
    expect(COMING_NEXT_TOOLS.some((tool) => tool.id === "change-stroke")).toBe(false);
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByText("Coming Next")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change stroke/i })).toBeNull();
  });
});
