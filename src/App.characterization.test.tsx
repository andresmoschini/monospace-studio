import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { EMPTY_DESCRIPTION } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import App from "./App.tsx";
import { DIAGRAM_STORAGE_KEY, isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();

// Characterization tests for `findShape`, which every selected-shape action reads through. It had
// two untested paths: a session whose `describe()` throws, and a selected id that the description
// no longer holds. Both must end in no command and no state change.

const BOX = {
  kind: "box" as const,
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 4, height: 3 },
  stroke: "light" as const,
};

/** A fake session whose next `describe()` call throws once, on demand. */
class FlakyDescribeSession extends FakeSession {
  failNextDescribe = false;

  override describe(): Description {
    if (this.failNextDescribe) {
      this.failNextDescribe = false;
      throw new Error("describe failed for test");
    }
    return super.describe();
  }
}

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
  fireEvent.click(pre, {
    clientX: 100 + (column + 0.5) * (16 * 0.6),
    clientY: 100 + (row + 0.5) * (16 * 1.15),
  });
}

function ownersWithBox(): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    const cells = owners[0];
    if (cells !== undefined) {
      cells[0] = 1;
    }
    return owners;
  };
}

/** Renders the app over one fake session and selects the box at the canvas origin. */
function renderWithSelectedBox(): {
  session: FlakyDescribeSession;
  description: { current: Description };
} {
  const description = { current: { next_id: 2, shapes: [BOX] } as Description };
  const session = new FlakyDescribeSession({
    owners: ownersWithBox(),
    onDescribe: () => description.current,
  });
  const openSession: OpenSession = () => session;

  render(<App openSession={openSession} />);
  clickCell(0, 0);
  expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");

  return { session, description };
}

/** Every alert's text, so a test can assert on none or on one without depending on order. */
function alertText(): string {
  return screen
    .queryAllByRole("alert")
    .map((node) => node.textContent ?? "")
    .join(" ");
}

function duplicateButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Duplicate" }) as unknown as HTMLButtonElement;
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubDownloads(): { blobs: Blob[] } {
  const blobs: Blob[] = [];
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob): string => {
      blobs.push(blob);
      return "blob:diagram";
    }),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return { blobs };
}

const SAVE_BOX: Description = { next_id: 2, shapes: [BOX] };

describe("save error and draft fallback characterization", () => {
  it("shows the error and downloads nothing when save JSON serialize throws, then clears the alert on a later success", () => {
    const { blobs } = stubDownloads();
    const session = new FakeSession({ description: SAVE_BOX, owners: ownersWithBox() });
    vi.spyOn(session, "serialize").mockImplementationOnce(() => {
      throw new Error("serialize failed for test");
    });
    render(<App openSession={() => session} />);

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as JSON" }));
    expect(screen.getByRole("alert").textContent).toContain("serialize failed for test");
    expect(blobs).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as JSON" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(blobs).toHaveLength(1);
    expect(blobs[0]?.type).toBe("application/json");
  });

  it("shows the error and downloads nothing when complete text rendering fails, then clears the alert on a later success", () => {
    const { blobs } = stubDownloads();
    const session = new FakeSession({ description: SAVE_BOX, owners: ownersWithBox() });
    render(<App openSession={() => session} />);
    vi.spyOn(session, "footprint").mockImplementationOnce(() => {
      throw new Error("footprint failed for test");
    });

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as text" }));
    expect(screen.getByRole("alert").textContent).toContain("footprint failed for test");
    expect(blobs).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Save diagram as text" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(blobs).toHaveLength(1);
    expect(blobs[0]?.type).toBe("text/plain");
  });

  it("removes an unopenable draft during invalid-hash fallback and keeps the link error", async () => {
    window.history.replaceState(null, "", "#d=v1.not-base64!");
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, "not json");
    render(<App />);
    await waitFor(() => {
      expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBeNull();
    });
    expect(screen.getByRole("alert").textContent).toContain("Invalid shared diagram link");
  });

  it("removes a draft that opens but fails to render during invalid-hash fallback and keeps the link error", async () => {
    window.history.replaceState(null, "", "#d=v1.not-base64!");
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, JSON.stringify(SAVE_BOX));
    const openSession: OpenSession = (input) => {
      if (input === EMPTY_DESCRIPTION) {
        return new FakeSession({ description: SAVE_BOX, owners: ownersWithBox() });
      }
      return new FakeSession({
        description: SAVE_BOX,
        owners: ownersWithBox(),
        onRender: () => {
          throw new Error("render failed for test");
        },
      });
    };
    render(<App openSession={openSession} />);
    await waitFor(() => {
      expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBeNull();
    });
    expect(screen.getByRole("alert").textContent).toContain("Invalid shared diagram link");
  });
});

describe("findShape characterization", () => {
  it("shows the session error and performs no command when describe() throws", () => {
    const { session } = renderWithSelectedBox();

    session.failNextDescribe = true;
    fireEvent.click(duplicateButton());

    expect(alertText()).toContain("describe failed for test");
    expect(session.commands).toEqual([]);
  });

  it("treats a selected id that the description no longer holds as no shape", () => {
    const { session, description } = renderWithSelectedBox();

    description.current = { next_id: 2, shapes: [] };
    fireEvent.click(duplicateButton());

    expect(alertText()).toBe("");
    expect(session.commands).toEqual([]);
  });
});

function ownersByCell(cells: Record<string, number>): (window: WindowRect) => (number | null)[][] {
  return (window) =>
    Array.from({ length: window.height }, (_, row) =>
      Array.from({ length: window.width }, (_, column) => cells[`${row},${column}`] ?? null),
    );
}

const BOX_ONE = {
  kind: "box" as const,
  id: 1,
  at: { x: 0, y: 0 },
  size: { width: 4, height: 3 },
  stroke: "light" as const,
};
const BOX_TWO = {
  kind: "box" as const,
  id: 2,
  at: { x: 10, y: 0 },
  size: { width: 4, height: 3 },
  stroke: "light" as const,
};
const BOX_THREE = {
  kind: "box" as const,
  id: 3,
  at: { x: 20, y: 0 },
  size: { width: 4, height: 3 },
  stroke: "light" as const,
};
const THREE_BOXES: Description = { next_id: 4, shapes: [BOX_ONE, BOX_TWO, BOX_THREE] };
const LINE_TWO = {
  kind: "line" as const,
  id: 2,
  at: { x: 15, y: 0 },
  len: 5,
  orientation: "vertical" as const,
  stroke: "light" as const,
};
const BOX_LINE_CONNECTOR: Description = {
  next_id: 4,
  shapes: [
    BOX_ONE,
    LINE_TWO,
    {
      kind: "connector",
      id: 3,
      from: {
        at: { kind: "point", x: 2, y: 2 },
        leaving: "right",
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 10, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

describe("settleRecordedStep pick-mode reconciliation characterization", () => {
  it("cancels add connector mode when the recorded step leaves fewer than two boxes", () => {
    let current: Description = { next_id: 3, shapes: [BOX_ONE, BOX_TWO] };
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1, "0,10": 2 }),
      onDescribe: () => current,
      onPerform: (command) => {
        if (command.kind === "remove" && command.id === 1) {
          current = { next_id: 3, shapes: [BOX_TWO] };
          return { kind: "applied", affected: 1 };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => session} />);

    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(session.commands).toEqual([{ kind: "remove", id: 1 }]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("clears the connector source without leaving add connector mode when the source box is removed", () => {
    let current: Description = THREE_BOXES;
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1, "0,10": 2, "0,20": 3 }),
      onDescribe: () => current,
      onPerform: (command) => {
        if (command.kind === "remove" && command.id === 1) {
          current = { next_id: 4, shapes: [BOX_TWO, BOX_THREE] };
          return { kind: "applied", affected: 1 };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => session} />);

    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));
    clickCell(0, 0);
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("status").textContent).toBe("Click source box (Esc to cancel)");
  });

  it("keeps the connector source when a recorded step removes a different box", () => {
    let current: Description = THREE_BOXES;
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1, "0,10": 2, "0,20": 3 }),
      onDescribe: () => current,
      onPerform: (command) => {
        if (command.kind === "remove" && command.id === 2) {
          current = { next_id: 4, shapes: [BOX_ONE, BOX_THREE] };
          return { kind: "applied", affected: 2 };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => session} />);

    clickCell(0, 10);
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));
    clickCell(0, 0);
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("status").textContent).toBe("Click target box (Esc to cancel)");
  });

  it("cancels an endpoint pick whose connector is no longer present after a recorded step", () => {
    let current: Description = BOX_LINE_CONNECTOR;
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1, "0,15": 2, "0,5": 3 }),
      onDescribe: () => current,
      onPerform: (command) => {
        if (command.kind === "remove" && command.id === 3) {
          current = {
            next_id: 4,
            shapes: BOX_LINE_CONNECTOR.shapes.filter((shape) => shape.id !== 3),
          };
          return { kind: "applied", affected: 3 };
        }
        return { kind: "noop" };
      },
    });
    render(<App openSession={() => session} />);

    clickCell(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Attach From endpoint" }));
    expect(screen.getByRole("status")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(session.commands).toEqual([{ kind: "remove", id: 3 }]);
  });

  it("cancels an endpoint pick after a recorded whole-diagram step", () => {
    const session = new FakeSession({
      description: BOX_LINE_CONNECTOR,
      owners: ownersByCell({ "0,0": 1, "0,15": 2, "0,5": 3 }),
      onPerform: (command) =>
        command.kind === "remove" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    render(<App openSession={() => session} />);

    clickCell(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Attach From endpoint" }));
    expect(screen.getByRole("status")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
  });
});

describe("endpoint pick characterization", () => {
  it("shows the error and does not start a pick when describe() throws from the toggle", () => {
    const session = new FlakyDescribeSession({
      description: BOX_LINE_CONNECTOR,
      owners: ownersByCell({ "0,0": 1, "0,15": 2, "0,5": 3 }),
    });
    render(<App openSession={() => session} />);
    clickCell(0, 5);
    session.failNextDescribe = true;

    fireEvent.click(screen.getByRole("button", { name: "Attach From endpoint" }));
    expect(screen.getByRole("alert").textContent).toContain("describe failed for test");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("cancels pick mode without commands when the picked connector no longer exists", () => {
    let current: Description = BOX_LINE_CONNECTOR;
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1, "0,15": 2, "0,5": 3 }),
      onDescribe: () => current,
    });
    render(<App openSession={() => session} />);
    clickCell(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Attach From endpoint" }));
    expect(screen.getByRole("status")).toBeTruthy();

    current = { next_id: 4, shapes: [BOX_ONE, LINE_TWO] };
    clickCell(0, 0);
    expect(screen.queryByRole("status")).toBeNull();
    expect(session.commands).toEqual([]);
  });

  it("cancels pick mode without commands when the picked endpoint changed kind", () => {
    const current = structuredClone(BOX_LINE_CONNECTOR);
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1, "0,15": 2, "0,5": 3 }),
      onDescribe: () => current,
    });
    render(<App openSession={() => session} />);
    clickCell(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Attach From endpoint" }));
    expect(screen.getByRole("status")).toBeTruthy();

    const connector = current.shapes.find((shape) => shape.id === 3);
    if (connector === undefined || connector.kind !== "connector") {
      throw new Error("connector fixture missing");
    }
    connector.from = {
      at: { kind: "reference", shape: 1, anchor: "right" },
      terminal: { kind: "arm" },
    };
    clickCell(0, 15);
    expect(screen.queryByRole("status")).toBeNull();
    expect(session.commands).toEqual([]);
  });
});

/** Reads the click handler React attached to a button, bypassing a disabled DOM prop. */
function reactClickHandler(element: Element): () => void {
  const propsKey = Object.keys(element).find((key) => key.startsWith("__reactProps$"));
  if (propsKey === undefined) {
    throw new Error("React props missing for test element");
  }
  const props = (element as unknown as Record<string, { onClick?: () => void }>)[propsKey];
  const onClick = props?.onClick;
  if (onClick === undefined) {
    throw new Error("click handler missing for test element");
  }
  return onClick;
}

const ATTACHED_CONNECTOR: Description = {
  next_id: 2,
  shapes: [
    {
      kind: "connector",
      id: 1,
      from: {
        at: { kind: "reference", shape: 2, anchor: "right" },
        terminal: { kind: "arm" },
      },
      to: {
        at: { kind: "point", x: 10, y: 2 },
        leaving: "left",
        terminal: { kind: "symbol", style: "solid" },
      },
      stroke: "light",
    },
  ],
};

describe("handleDuplicate characterization", () => {
  it("performs no command when the cached selection is a box but describe now holds an attached connector", () => {
    let current: Description = { next_id: 2, shapes: [BOX_ONE] };
    const session = new FakeSession({
      description: current,
      owners: ownersByCell({ "0,0": 1 }),
      onDescribe: () => current,
    });
    render(<App openSession={() => session} />);
    clickCell(0, 0);
    const button = duplicateButton();
    expect(button.disabled).toBe(false);

    current = structuredClone(ATTACHED_CONNECTOR);
    session.describeCalls = 0;
    fireEvent.click(button);

    expect(session.describeCalls).toBeGreaterThan(0);
    expect(session.commands).toEqual([]);
  });

  it("performs no command when mutations lock in the same tick while the button is still enabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const session = new FakeSession({
      description: { next_id: 3, shapes: [BOX_ONE, BOX_TWO] },
      owners: ownersByCell({ "0,0": 1, "0,10": 2 }),
    });
    render(<App openSession={() => session} />);
    clickCell(0, 0);
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a box" } },
    );
    const button = duplicateButton();
    expect(button.disabled).toBe(false);

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Generate diagram" }));
      fireEvent.click(button);
    });

    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expect(button.disabled).toBe(true);
    expect(session.commands).toEqual([]);
  });

  it("performs no command and skips describe when the selection has been cleared", () => {
    const session = new FakeSession({
      description: { next_id: 2, shapes: [BOX_ONE] },
      owners: ownersByCell({ "0,0": 1 }),
    });
    render(<App openSession={() => session} />);
    clickCell(0, 0);
    clickCell(0, 30);
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
    const button = duplicateButton();
    expect(button.disabled).toBe(true);

    session.describeCalls = 0;
    act(() => {
      reactClickHandler(button)();
    });

    expect(session.describeCalls).toBe(0);
    expect(session.commands).toEqual([]);
  });

  it("performs no command when invoked after the session is gone", () => {
    const session = new FakeSession({
      description: { next_id: 2, shapes: [BOX_ONE] },
      owners: ownersByCell({ "0,0": 1 }),
    });
    const { unmount } = render(<App openSession={() => session} />);
    clickCell(0, 0);
    const handler = reactClickHandler(duplicateButton());
    unmount();

    expect(() => handler()).not.toThrow();
    expect(session.commands).toEqual([]);
  });
});
