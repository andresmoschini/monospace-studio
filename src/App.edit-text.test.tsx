import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { COMING_NEXT_TOOLS } from "./workspace/tools.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";

isolateDiagramStorage();
import { openSampleSession } from "./test/support/sample-session.ts";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubRect(): void {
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
}

function pointer(row: number, column: number): { clientX: number; clientY: number } {
  return { clientX: 100 + column * 10 + 4, clientY: 100 + row * 20 + 9 };
}

function clickCell(row: number, column: number): void {
  stubRect();
  fireEvent.click(screen.getByTestId("diagram-output"), pointer(row, column));
}

function doubleClickCell(row: number, column: number): void {
  stubRect();
  fireEvent.doubleClick(screen.getByTestId("diagram-output"), pointer(row, column));
}

function selectedText(): string {
  return screen.getByTestId("selected-shape").textContent ?? "";
}

function pictureText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

function editButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Edit text" }) as unknown as HTMLButtonElement;
}

function dialogTextarea(): HTMLTextAreaElement {
  return screen.getByLabelText("Box text") as unknown as HTMLTextAreaElement;
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    for (const [row, column, id] of assignments) {
      const cells = owners[row];
      if (cells !== undefined) {
        cells[column] = id;
      }
    }
    return owners;
  };
}

const BOX_AND_LINE: Description = {
  next_id: 3,
  shapes: [
    {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 10, height: 3 },
      stroke: "light",
      text: "Old\nText",
    },
    {
      kind: "line",
      id: 2,
      at: { x: 0, y: 5 },
      len: 6,
      orientation: "horizontal",
      stroke: "light",
    },
  ],
};

const UNDEFINED_TEXT_BOX_AND_CONNECTOR: Description = {
  next_id: 3,
  shapes: [
    {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 10, height: 3 },
      stroke: "light",
    },
    {
      kind: "connector",
      id: 2,
      from: { at: { kind: "point", x: 10, y: 1 }, leaving: "right", terminal: { kind: "arm" } },
      to: { at: { kind: "point", x: 15, y: 1 }, leaving: "left", terminal: { kind: "arm" } },
      stroke: "light",
    },
  ],
};

function editFake(
  overrides: Partial<ConstructorParameters<typeof FakeSession>[0]> = {},
): FakeSession {
  return new FakeSession({
    description: BOX_AND_LINE,
    owners: ownersWith([
      [0, 0, 1],
      [1, 0, 2],
    ]),
    renderText: (window) => `${"box line".padEnd(window.width, " ")}\n`,
    canUndo: true,
    canRedo: false,
    onPerform: (command) =>
      command.kind === "setText" ? { kind: "applied", affected: command.id } : { kind: "noop" },
    ...overrides,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App edit selected shape text (spec 0020)", () => {
  it("0020-A1: Edit text is enabled only for a selected box and opens a prefilled dialog with focus", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);

    expect(editButton().disabled).toBe(true);
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(editButton().disabled).toBe(false);

    fireEvent.click(editButton());

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialogTextarea().value).toBe("Old\nText");
    expect(document.activeElement).toBe(dialogTextarea());

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    clickCell(1, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(editButton().disabled).toBe(true);
    doubleClickCell(1, 0);
    expect(screen.queryByRole("dialog")).toBeNull();
    doubleClickCell(4, 5);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("0020-A1: double-clicking a box selects it and opens the text editor", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);

    doubleClickCell(0, 0);

    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(dialogTextarea().value).toBe("Old\nText");
  });

  it("0020-A2: Save dispatches setText verbatim, maps an empty string to null, and closes the dialog", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    fireEvent.click(editButton());

    fireEvent.change(dialogTextarea(), { target: { value: "  New\ntext  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(fake.commands).toEqual([{ kind: "setText", id: 1, text: "  New\ntext  " }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(fake.commands[1]).toEqual({ kind: "setText", id: 1, text: null });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("0020-A2: Enter inserts a newline and Ctrl/Cmd+Enter saves", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    fireEvent.click(editButton());

    fireEvent.change(dialogTextarea(), { target: { value: "Line 1" } });
    fireEvent.keyDown(dialogTextarea(), { key: "Enter" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fake.commands).toEqual([]);

    fireEvent.keyDown(dialogTextarea(), { key: "Enter", ctrlKey: true });
    expect(fake.commands).toEqual([{ kind: "setText", id: 1, text: "Line 1" }]);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "Line 2" } });
    fireEvent.keyDown(dialogTextarea(), { key: "Enter", metaKey: true });
    expect(fake.commands[1]).toEqual({ kind: "setText", id: 1, text: "Line 2" });
  });

  it("0020-A2: a saved edit updates the picture, preserves selection and non-zero window origin, and clears the telemetry badge", async () => {
    let label = "before";
    const fake = new FakeSession({
      description: BOX_AND_LINE,
      footprint: () => ({ min: { x: 0, y: 0 }, max: { x: 199, y: 99 } }),
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind === "setText") {
          label = command.text ?? "";
          return { kind: "applied", affected: command.id };
        }
        return { kind: "noop" };
      },
    });
    const { container } = render(<App openSession={() => fake} />);

    clickCell(0, 0);
    const viewport = container.querySelector("main.canvas-viewport");
    if (viewport === null) {
      throw new Error("canvas viewport not found");
    }
    viewport.scrollLeft = 40;
    viewport.scrollTop = 30;
    fireEvent.scroll(viewport);
    await waitFor(() => {
      const latest = fake.renderCalls[fake.renderCalls.length - 1];
      expect(latest?.x ?? 0).toBeGreaterThan(0);
      expect(latest?.y ?? 0).toBeGreaterThan(0);
    });

    const beforeWindow = fake.renderCalls[fake.renderCalls.length - 1];
    expect(beforeWindow?.x).toBeGreaterThan(0);
    expect(beforeWindow?.y).toBeGreaterThan(0);

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "after" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(pictureText()).toContain("after");
    expect(selectedText()).toBe("Selected shape: 1");
    const afterWindow = fake.renderCalls[fake.renderCalls.length - 1];
    expect(afterWindow?.x).toBe(beforeWindow?.x);
    expect(afterWindow?.y).toBe(beforeWindow?.y);
    expect(viewport.scrollLeft).toBe(40);
    expect(viewport.scrollTop).toBe(30);

    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        candidate: JSON.stringify({
          next_id: 2,
          shapes: [
            {
              kind: "box",
              id: 1,
              at: { x: 0, y: 0 },
              size: { width: 16, height: 3 },
              stroke: "light",
              text: "Login",
            },
          ],
        }),
        telemetry: {
          model: "test-model",
          latencyMs: 123,
          tokensPerSec: 45,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchFn);
    cleanup();
    render(<App openSession={openSampleSession} />);
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();

    doubleClickCell(0, 0);
    fireEvent.change(dialogTextarea(), { target: { value: "Edited" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.queryByTestId("generation-telemetry")).toBeNull();
    expect(pictureText()).toContain("Edited");
  });

  it("0020-A3: Cancel and Escape close the dialog without calling perform", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const before = pictureText();

    fireEvent.click(editButton());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fake.commands).toEqual([]);
    expect(pictureText()).toBe(before);

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "Discarded" } });
    fireEvent.keyDown(dialogTextarea(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fake.commands).toEqual([]);
    expect(pictureText()).toBe(before);
  });

  it("0020-A4: Undo restores the previous text and Redo reapplies it", async () => {
    render(<App openSession={openSampleSession} />);
    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File(
      [
        JSON.stringify({
          next_id: 2,
          shapes: [
            {
              kind: "box",
              id: 1,
              at: { x: 0, y: 0 },
              size: { width: 12, height: 3 },
              stroke: "light",
              text: "Old",
            },
          ],
        }),
      ],
      "diagram.json",
      { type: "application/json" },
    );
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(pictureText()).toContain("Old");
    });
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    doubleClickCell(0, 0);
    fireEvent.change(dialogTextarea(), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(pictureText()).toContain("New");
    expect(pictureText()).not.toContain("Old");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(pictureText()).toContain("Old");
    expect(pictureText()).not.toContain("New");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(pictureText()).toContain("New");
    expect(pictureText()).not.toContain("Old");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0020-A5: a null setText is a silent no-op that still closes the dialog", () => {
    const fake = editFake({ onPerform: () => ({ kind: "noop" }) });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const before = pictureText();

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "Ignored" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("0020-A5: a throwing setText surfaces a scoped alert inside the dialog, keeps draft text, and clears on reopen/cancel/save", () => {
    let shouldThrow = true;
    let label = "before";
    const fake = editFake({
      renderText: (window) => `${label.padEnd(window.width, " ")}\n`,
      onPerform: (command) => {
        if (command.kind !== "setText") {
          return { kind: "noop" };
        }
        if (shouldThrow) {
          throw new Error("setText refused for test");
        }
        label = command.text ?? "";
        return { kind: "applied", affected: command.id };
      },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const before = pictureText();

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "Broken" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const dialog = screen.getByRole("dialog");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(within(dialog).getByRole("alert").textContent).toContain("setText refused for test");
    expect(dialogTextarea().value).toBe("Broken");
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);

    // Canceling dismisses both the modal and its scoped alert without changing the picture.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toBe(before);

    // Reopening starts clean, and a subsequent error clears when a retry Save succeeds.
    fireEvent.click(editButton());
    expect(within(screen.getByRole("dialog")).queryByRole("alert")).toBeNull();
    fireEvent.change(dialogTextarea(), { target: { value: "Retry broken" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toContain(
      "setText refused for test",
    );

    shouldThrow = false;
    fireEvent.change(dialogTextarea(), { target: { value: "Recovered" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pictureText()).toContain("Recovered");
  });

  it("0020-A1: selecting a shape and typing in the text editor does not call describe during render", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);

    const callsAfterMount = fake.describeCalls;
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(editButton().disabled).toBe(false);
    expect(fake.describeCalls).toBe(callsAfterMount);

    fireEvent.click(editButton());
    const callsWhenOpened = fake.describeCalls;
    fireEvent.change(dialogTextarea(), { target: { value: "H" } });
    fireEvent.change(dialogTextarea(), { target: { value: "He" } });
    fireEvent.change(dialogTextarea(), { target: { value: "Hello" } });
    expect(fake.describeCalls).toBe(callsWhenOpened);
  });

  it("0020-A2: closes the text editor and clears draft/error when async generation completes", async () => {
    const pending: { resolve: ((response: Response) => void) | null } = { resolve: null };
    const fetchFn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchFn);

    render(<App openSession={openSampleSession} />);

    // Open the editor on the existing drawing before generation starts; spec 0029 locks new
    // edits while a request is in flight, so the open editor can still be read but not saved.
    doubleClickCell(0, 0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.change(dialogTextarea(), { target: { value: "Stale draft" } });

    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "a login box" } },
    );
    const form = screen.getByRole("button", { name: /Generate diagram/i }).closest("form");
    if (form === null) {
      throw new Error("prompt form not found");
    }
    fireEvent.submit(form);

    if (pending.resolve === null) {
      throw new Error("fetch was not called");
    }
    pending.resolve(
      jsonResponse({
        candidate: JSON.stringify({
          next_id: 2,
          shapes: [
            {
              kind: "box",
              id: 1,
              at: { x: 0, y: 0 },
              size: { width: 16, height: 3 },
              stroke: "light",
              text: "Fresh",
            },
          ],
        }),
        telemetry: {
          model: "test-model",
          latencyMs: 50,
          tokensPerSec: 40,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );

    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(selectedText()).toBe("No shape selected");
    expect(pictureText()).toContain("Fresh");

    // Reopening on the new box starts from the new box's text rather than the stale draft.
    doubleClickCell(0, 0);
    expect(dialogTextarea().value).toBe("Fresh");
  });

  it("0020-A2: closes the text editor on session replacement, Delete, Clear, and Undo", async () => {
    render(<App openSession={openSampleSession} />);

    // Delete while modal is open
    doubleClickCell(0, 0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Undo while modal is open on another box
    doubleClickCell(1, 2);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Clear while modal is open
    doubleClickCell(0, 0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Session replacement (Open JSON file) while modal is open
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    doubleClickCell(0, 0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File(
      [
        JSON.stringify({
          next_id: 2,
          shapes: [
            {
              kind: "box",
              id: 1,
              at: { x: 0, y: 0 },
              size: { width: 12, height: 3 },
              stroke: "light",
              text: "Opened",
            },
          ],
        }),
      ],
      "opened.json",
      { type: "application/json" },
    );
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => {
      expect(pictureText()).toContain("Opened");
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("0020-A2 0020-A3: restores focus to the opener on Save and Cancel and ignores Alt/IME Ctrl+Enter", () => {
    const fake = editFake();
    render(<App openSession={() => fake} />);
    clickCell(0, 0);

    const trigger = editButton();
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(document.activeElement).toBe(dialogTextarea());

    // Alt+Ctrl+Enter and IME composition must not save or close.
    fireEvent.keyDown(dialogTextarea(), { key: "Enter", ctrlKey: true, altKey: true });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fake.commands).toEqual([]);

    const imeComposing = new KeyboardEvent("keydown", {
      key: "Enter",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(imeComposing, "isComposing", { value: true });
    dialogTextarea().dispatchEvent(imeComposing);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fake.commands).toEqual([]);

    fireEvent.keyDown(dialogTextarea(), { key: "Enter", ctrlKey: true, keyCode: 229 });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fake.commands).toEqual([]);

    // Cancel restores focus to the trigger.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Save restores focus to the trigger too.
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(dialogTextarea());
    fireEvent.keyDown(dialogTextarea(), { key: "Enter", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(fake.commands).toEqual([{ kind: "setText", id: 1, text: "Old\nText" }]);
  });

  it("0020-A1: retires the edit-text ghost tool, disables without a session or for connectors, and pre-fills empty for undefined box text", () => {
    expect(COMING_NEXT_TOOLS.some((tool) => tool.id === "edit-text")).toBe(false);

    const failingOpen: OpenSession = () => {
      throw new Error("open refused for test");
    };
    const first = render(<App openSession={failingOpen} />);
    expect(editButton().disabled).toBe(true);
    const editButtons = screen.getAllByRole("button", { name: /^Edit text$/i });
    expect(editButtons).toHaveLength(1);
    expect(editButtons[0]?.classList.contains("tool-btn-ghost")).toBe(false);
    first.unmount();

    const fake = editFake({
      description: UNDEFINED_TEXT_BOX_AND_CONNECTOR,
      owners: ownersWith([
        [0, 0, 1],
        [1, 0, 2],
      ]),
    });
    render(<App openSession={() => fake} />);

    clickCell(1, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(editButton().disabled).toBe(true);
    doubleClickCell(1, 0);
    expect(screen.queryByRole("dialog")).toBeNull();

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(editButton().disabled).toBe(false);
    fireEvent.click(editButton());
    expect(dialogTextarea().value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    doubleClickCell(0, 0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(dialogTextarea().value).toBe("");
  });

  it("0041-A5: an invalid setText keeps the dialog open with result.reason without mutating", () => {
    const fake = editFake({
      onPerform: () => ({ kind: "invalid", reason: "shape 1 cannot hold text" }),
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    const before = pictureText();

    fireEvent.click(editButton());
    fireEvent.change(dialogTextarea(), { target: { value: "Updated" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert").textContent).toContain("shape 1 cannot hold text");
    expect(dialogTextarea().value).toBe("Updated");
    expect(pictureText()).toBe(before);
    expect(selectedText()).toBe("Selected shape: 1");
  });
});
