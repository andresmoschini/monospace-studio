import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  fireEvent.click(pre, { clientX: 100 + column * 10 + 4, clientY: 100 + row * 20 + 9 });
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
    window.history.replaceState(null, "", "/");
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
    window.history.replaceState(null, "", "/");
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
