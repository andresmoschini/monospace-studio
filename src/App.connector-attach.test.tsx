import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import type { Description, OpenSession } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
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

async function flushStartup(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function cellOwnedBy(description: Description, id: number): { row: number; column: number } {
  const session = openWasmSession(description);
  try {
    const picture = session.render({ x: 0, y: 0, width: 40, height: 20 });
    for (let row = 0; row < picture.owners.length; row += 1) {
      const cells = picture.owners[row] ?? [];
      for (let column = 0; column < cells.length; column += 1) {
        if (cells[column] === id) {
          return { row, column };
        }
      }
    }
  } finally {
    session.free();
  }
  throw new Error(`shape ${String(id)} owns no cell`);
}

function selectShape(id: number, description: Description): void {
  const cell = cellOwnedBy(description, id);
  clickCell(cell.row, cell.column);
}

function openDescription(description: Description): OpenSession {
  return () => openWasmSession(description);
}

function namedButton(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

const FREE_CONNECTOR_ONLY: Description = {
  next_id: 2,
  shapes: [
    {
      kind: "connector",
      id: 1,
      from: { at: { kind: "point", x: 2, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 10, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const FREE_CONNECTOR_WITH_LINE: Description = {
  next_id: 3,
  shapes: [
    {
      kind: "line",
      id: 1,
      at: { x: 12, y: 0 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    },
    {
      kind: "connector",
      id: 2,
      from: { at: { kind: "point", x: 2, y: 2 }, leaving: "right", terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 8, y: 2 },
        leaving: "right",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const SINGLE_BOX_ATTACHED: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "connector",
      id: 2,
      from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 10, y: 1 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const BOX_LINE_AND_CONNECTOR: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "line",
      id: 2,
      at: { x: 14, y: 0 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    },
    {
      kind: "connector",
      id: 3,
      from: { at: { kind: "reference", shape: 1, anchor: "right" }, terminal: { kind: "arm" } },
      to: {
        at: { kind: "point", x: 10, y: 1 },
        leaving: "right",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

const TWO_BOXES_AND_LINE: Description = {
  next_id: 4,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 12, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    {
      kind: "line",
      id: 3,
      at: { x: 24, y: 0 },
      len: 5,
      orientation: "vertical",
      stroke: "light",
    },
  ],
};

describe("App connector attach and retarget controls (spec 0038)", () => {
  it("0038-A1: disables Attach when no box or line exists and toggles pick mode when a line exists", async () => {
    const first = render(<App openSession={openDescription(FREE_CONNECTOR_ONLY)} />);
    await flushStartup();
    selectShape(1, FREE_CONNECTOR_ONLY);

    expect(namedButton("Attach From endpoint").disabled).toBe(true);
    expect(namedButton("Attach To endpoint").disabled).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    first.unmount();

    render(<App openSession={openDescription(FREE_CONNECTOR_WITH_LINE)} />);
    await flushStartup();
    selectShape(2, FREE_CONNECTOR_WITH_LINE);

    const attachFrom = namedButton("Attach From endpoint");
    const attachTo = namedButton("Attach To endpoint");
    expect(attachFrom.disabled).toBe(false);
    expect(attachTo.disabled).toBe(false);
    expect(attachFrom.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(attachFrom);
    expect(attachFrom.getAttribute("aria-pressed")).toBe("true");
    expect(attachTo.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("status").textContent).toMatch(/box or line.*Esc/i);

    fireEvent.click(attachTo);
    expect(attachFrom.getAttribute("aria-pressed")).toBe("false");
    expect(attachTo.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toMatch(/box or line.*To.*Esc/i);

    fireEvent.click(attachTo);
    expect(attachTo.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("0038-A1: disables Change target when no other box or line exists and toggles pick mode otherwise", async () => {
    const first = render(<App openSession={openDescription(SINGLE_BOX_ATTACHED)} />);
    await flushStartup();
    selectShape(2, SINGLE_BOX_ATTACHED);

    expect(namedButton("Change From target").disabled).toBe(true);
    expect(namedButton("Attach To endpoint").disabled).toBe(false);
    first.unmount();

    render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    selectShape(3, BOX_LINE_AND_CONNECTOR);

    const changeFrom = namedButton("Change From target");
    expect(changeFrom.disabled).toBe(false);
    expect(changeFrom.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(changeFrom);
    expect(changeFrom.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toMatch(/different box or line.*From.*Esc/i);

    fireEvent.click(changeFrom);
    expect(changeFrom.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("0038-A1: disables Attach and Change target while generation is in flight", async () => {
    let resolvePending: ((response: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolvePending = resolve;
          }),
      ),
    );
    render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    selectShape(3, BOX_LINE_AND_CONNECTOR);

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a box" } },
    );
    fireEvent.click(namedButton("Generate diagram"));
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    expect(namedButton("Change From target").disabled).toBe(true);
    expect(namedButton("Attach To endpoint").disabled).toBe(true);

    if (resolvePending !== null) {
      (resolvePending as (response: Response) => void)(
        new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Rate limit exceeded");
    });
    expect(namedButton("Change From target").disabled).toBe(false);
    expect(namedButton("Attach To endpoint").disabled).toBe(false);
  });

  it("0038-A6: Add connector stays box-only even when lines exist", async () => {
    const first = render(<App openSession={openDescription(BOX_LINE_AND_CONNECTOR)} />);
    await flushStartup();
    expect(namedButton("Add connector").disabled).toBe(true);
    first.unmount();

    render(<App openSession={openDescription(TWO_BOXES_AND_LINE)} />);
    await flushStartup();
    const addConnector = namedButton("Add connector");
    expect(addConnector.disabled).toBe(false);
    fireEvent.click(addConnector);
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    selectShape(3, TWO_BOXES_AND_LINE);
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");
    expect(namedButton("Undo").disabled).toBe(true);
  });
});
