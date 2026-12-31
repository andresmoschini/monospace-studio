// cspell:ignore contenteditable textareas
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, WindowRect } from "./session/diagram-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { clickDiagramCell } from "./test/support/stage-hit-test.ts";
import { getToolbarShortcutLabels, isApplePlatform, isEditableTarget } from "./shortcuts.ts";
import App from "./App.tsx";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import { openAiModal } from "./test/support/ai-modal.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
}

function closeRoadmap(): void {
  const close = screen.queryByRole("button", { name: /Hide/ });
  if (close !== null) {
    fireEvent.click(close);
  }
}

function selectedText(): string {
  const text = screen.getByTestId("status-selection").textContent ?? "";
  if (text === "Empty canvas" || /^\d+ shapes?$/.test(text)) {
    return "No shape selected";
  }
  const match = /^#(\d+) ·/.exec(text);
  return match === null ? text : `Selected shape: ${match[1]}`;
}

function ownersWith(
  assignments: [row: number, column: number, id: number][],
): (window: WindowRect) => (number | null)[][] {
  return (window) => {
    const owners: (number | null)[][] = Array.from({ length: window.height }, () =>
      Array.from({ length: window.width }, () => null),
    );
    for (const [row, column, id] of assignments) {
      const localRow = row - window.y;
      const localColumn = column - window.x;
      const cells = owners[localRow];
      if (cells !== undefined && localColumn >= 0 && localColumn < window.width) {
        cells[localColumn] = id;
      }
    }
    return owners;
  };
}

const TWO_BOXES: Description = {
  next_id: 3,
  shapes: [
    { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    { kind: "box", id: 2, at: { x: 8, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
  ],
};

function sessionWith(
  overrides: Partial<ConstructorParameters<typeof FakeSession>[0]> = {},
): FakeSession {
  return new FakeSession({
    description: TWO_BOXES,
    owners: ownersWith([[0, 0, 1]]),
    renderText: (window) => `${"still here".padEnd(window.width, " ")}\n`,
    canUndo: true,
    canRedo: true,
    onPerform: (command) => {
      if (command.kind === "move" || command.kind === "remove") {
        return { kind: "applied", affected: command.id };
      }
      return { kind: "noop" };
    },
    ...overrides,
  });
}

describe("App global keyboard shortcuts (spec 0021)", () => {
  it("0021-A1: arrow keys move the selected shape and prevent default only when handled", () => {
    const fake = sessionWith();
    render(<App openSession={() => fake} />);
    closeRoadmap();

    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(true);
    expect(fake.commands).toEqual([]);

    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");
    expect(fireEvent.keyDown(window, { key: "ArrowUp" })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowDown" })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowLeft" })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "ArrowRight", altKey: true })).toBe(true);

    expect(fake.commands).toEqual([
      { kind: "move", id: 1, by: { dx: 0, dy: -1 } },
      { kind: "move", id: 1, by: { dx: 0, dy: 1 } },
      { kind: "move", id: 1, by: { dx: -1, dy: 0 } },
      { kind: "move", id: 1, by: { dx: 1, dy: 0 } },
    ]);
  });

  it("0021-A1 0021-A2: canvas shortcuts work while desktop Roadmap panel is open, unless target is inside #roadmap-drawer or on mobile overlay", () => {
    const fake = sessionWith();
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(screen.getByTestId("roadmap")).toBeTruthy();

    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "Delete" })).toBe(false);
    clickCell(0, 0);
    expect(fireEvent.keyDown(window, { key: "Backspace" })).toBe(false);
    expect(fake.commands).toEqual([
      { kind: "move", id: 1, by: { dx: 1, dy: 0 } },
      { kind: "remove", id: 1 },
      { kind: "remove", id: 1 },
    ]);

    fake.commands.length = 0;
    clickCell(0, 0);
    const insideRoadmap = screen.getByRole("button", { name: /Hide/ });
    expect(fireEvent.keyDown(insideRoadmap, { key: "ArrowRight" })).toBe(true);
    expect(fireEvent.keyDown(insideRoadmap, { key: "Delete" })).toBe(true);
    expect(fireEvent.keyDown(insideRoadmap, { key: "Backspace" })).toBe(true);
    expect(fake.commands).toEqual([]);

    cleanup();
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(max-width: 767px)",
        media: query,
      })),
    );
    const mobileFake = sessionWith();
    render(<App openSession={() => mobileFake} />);
    expect(screen.queryByTestId("roadmap")).toBeNull();
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: /About & Roadmap/ }));
    expect(screen.getByTestId("roadmap")).toBeTruthy();

    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Delete" })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Backspace" })).toBe(true);
    expect(mobileFake.commands).toEqual([]);
  });

  it("0021-A2: Delete and Backspace remove the selected shape and are no-ops without a selection", () => {
    const fake = sessionWith();
    render(<App openSession={() => fake} />);
    closeRoadmap();

    fireEvent.keyDown(window, { key: "Delete" });
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(fake.commands).toEqual([]);

    clickCell(0, 0);
    expect(fireEvent.keyDown(window, { key: "Delete" })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "Backspace", ctrlKey: true })).toBe(true);
    expect(fake.commands).toEqual([{ kind: "remove", id: 1 }]);

    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(fake.commands).toEqual([
      { kind: "remove", id: 1 },
      { kind: "remove", id: 1 },
    ]);
  });

  it("0021-A3: Ctrl/Cmd+Z undo and Ctrl/Cmd+Shift+Z and Ctrl+Y redo when available", () => {
    const fake = sessionWith({
      onUndo: () => "whole",
      onRedo: () => "whole",
    });
    render(<App openSession={() => fake} />);

    expect(fireEvent.keyDown(window, { key: "z", ctrlKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "z", metaKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "Z", ctrlKey: true, shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "Z", metaKey: true, shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "y", ctrlKey: true })).toBe(false);
    expect(fireEvent.keyDown(window, { key: "y", metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "y", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "z", ctrlKey: true, altKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "y", ctrlKey: true, altKey: true })).toBe(true);

    expect(fake.undoCalls).toBe(2);
    expect(fake.redoCalls).toBe(3);
  });

  it("0021-A3: history shortcuts do nothing when Undo or Redo is unavailable", () => {
    const fake = sessionWith({
      canUndo: false,
      canRedo: false,
      onUndo: () => "whole",
      onRedo: () => "whole",
    });
    render(<App openSession={() => fake} />);

    expect(fireEvent.keyDown(window, { key: "z", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "y", ctrlKey: true })).toBe(true);
    expect(fake.undoCalls).toBe(0);
    expect(fake.redoCalls).toBe(0);
  });

  it("0021-A4: shortcuts do not fire from inputs, textareas, selects, contenteditable elements, or while text editor modal is open", () => {
    const fake = sessionWith({
      onUndo: () => "whole",
      onRedo: () => "whole",
    });
    render(<App openSession={() => fake} />);
    closeRoadmap();
    clickCell(0, 0);

    openAiModal();
    const prompt = screen.getByLabelText(/Describe a diagram/i);
    const input = document.createElement("input");
    input.type = "text";
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const fixture = document.createElement("div");
    fixture.append(input, select, editable);
    document.body.appendChild(fixture);

    try {
      for (const target of [prompt, input, select, editable]) {
        expect(fireEvent.keyDown(target, { key: "ArrowRight" })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "Delete" })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "Backspace" })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "z", ctrlKey: true })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "z", metaKey: true })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "Z", ctrlKey: true, shiftKey: true })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "Z", metaKey: true, shiftKey: true })).toBe(true);
        expect(fireEvent.keyDown(target, { key: "y", ctrlKey: true })).toBe(true);
      }

      expect(isEditableTarget(prompt)).toBe(true);
      expect(isEditableTarget(input)).toBe(true);
      expect(isEditableTarget(select)).toBe(true);
      expect(isEditableTarget(editable)).toBe(true);
      expect(isEditableTarget(window)).toBe(false);
    } finally {
      fixture.remove();
    }
    fireEvent.keyDown(screen.getByTestId("ai-prompt-modal"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    // While the text editor modal is open, canvas and history shortcuts stay blocked even when
    // focus is on Save or Cancel buttons (where isEditableTarget is false).
    fireEvent.click(screen.getByRole("button", { name: "Edit text" }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    const dialog = screen.getByRole("dialog");
    const saveButton = within(dialog).getByRole("button", { name: "Save" });
    const cancelButton = within(dialog).getByRole("button", { name: "Cancel" });
    expect(isEditableTarget(saveButton)).toBe(false);
    expect(isEditableTarget(cancelButton)).toBe(false);

    for (const target of [screen.getByLabelText("Box text"), saveButton, cancelButton]) {
      expect(fireEvent.keyDown(target, { key: "ArrowRight" })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "Delete" })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "Backspace" })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "z", ctrlKey: true })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "z", metaKey: true })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "Z", ctrlKey: true, shiftKey: true })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "Z", metaKey: true, shiftKey: true })).toBe(true);
      expect(fireEvent.keyDown(target, { key: "y", ctrlKey: true })).toBe(true);
    }
    expect(fireEvent.keyDown(saveButton, { key: "Enter" })).toBe(true);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(fake.commands).toEqual([]);
    expect(fake.undoCalls).toBe(0);
    expect(fake.redoCalls).toBe(0);
  });

  it("0021-A5: Escape closes strictly one layer per press in order modal > roadmap > selection", () => {
    const fake = sessionWith();
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(screen.getByRole("button", { name: "Edit text" }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.keyDown(screen.getByLabelText("Box text"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.click(screen.getByRole("button", { name: "Edit text" }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("roadmap")).toBeNull();
    expect(selectedText()).toBe("Selected shape: 1");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(selectedText()).toBe("No shape selected");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fake.commands).toEqual([]);
  });

  it("0021-A5: ignores IME composition keystrokes on Escape and other shortcuts", () => {
    const fake = sessionWith({
      onUndo: () => "whole",
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Edit text" }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    expect(
      fireEvent.keyDown(screen.getByLabelText("Box text"), { key: "Escape", isComposing: true }),
    ).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Escape", isComposing: true })).toBe(true);
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(fireEvent.keyDown(window, { key: "Escape", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Process", keyCode: 229 })).toBe(true);
    expect(screen.getByTestId("roadmap")).toBeTruthy();
    expect(selectedText()).toBe("Selected shape: 1");

    closeRoadmap();
    expect(fireEvent.keyDown(window, { key: "ArrowRight", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "z", ctrlKey: true, isComposing: true })).toBe(true);
    expect(fake.commands).toEqual([]);
    expect(fake.undoCalls).toBe(0);
  });

  it("0021-A6: Enter opens the text editor for a selected box without inserting a newline", () => {
    const fake = sessionWith({
      description: {
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 8, height: 3 },
            stroke: "light",
            text: "Hello",
          },
        ],
      },
    });
    render(<App openSession={() => fake} />);
    clickCell(0, 0);

    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(false);
    expect(screen.getByRole("dialog")).toBeTruthy();
    const textarea = screen.getByLabelText("Box text") as unknown as HTMLTextAreaElement;
    expect(textarea.value).toBe("Hello");
    expect(document.activeElement).toBe(textarea);
  });

  it("0021-A6: Enter is a no-op without a selected box, with modifiers, on editable targets, on interactive controls, or when Roadmap blocks canvas", () => {
    const fake = sessionWith({
      description: {
        next_id: 4,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 4, height: 3 },
            stroke: "light",
            text: "Box",
          },
          {
            kind: "line",
            id: 2,
            at: { x: 0, y: 4 },
            len: 4,
            orientation: "horizontal",
            stroke: "light",
          },
          {
            kind: "connector",
            id: 3,
            from: {
              at: { kind: "point", x: 5, y: 1 },
              leaving: "right",
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "point", x: 9, y: 1 },
              leaving: "left",
              terminal: { kind: "symbol", style: "arrow" },
            },
            stroke: "light",
          },
        ],
      },
      owners: ownersWith([
        [0, 0, 1],
        [1, 0, 2],
        [2, 0, 3],
      ]),
    });
    render(<App openSession={() => fake} />);

    // Nothing selected
    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    // Non-box shapes (line and connector)
    clickCell(1, 0);
    expect(selectedText()).toBe("Selected shape: 2");
    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    clickCell(2, 0);
    expect(selectedText()).toBe("Selected shape: 3");
    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    // Select the box and verify modifier keys, editable targets, interactive controls, and roadmap guards
    clickCell(0, 0);
    expect(selectedText()).toBe("Selected shape: 1");

    expect(fireEvent.keyDown(window, { key: "Enter", shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Enter", ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Enter", metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: "Enter", altKey: true })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    openAiModal();
    const prompt = screen.getByLabelText(/Describe a diagram/i);
    fireEvent.keyDown(prompt, { key: "Enter" });
    expect(screen.queryByRole("dialog", { name: /Edit box/i })).toBeNull();
    fireEvent.keyDown(screen.getByTestId("ai-prompt-modal"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    const duplicate = screen.getByRole("button", { name: "Duplicate" });
    expect(fireEvent.keyDown(duplicate, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    const roadmapLink = within(screen.getByTestId("roadmap")).getByRole("link", {
      name: "andresmoschini/monospace",
    });
    expect(fireEvent.keyDown(roadmapLink, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    const fixture = document.createElement("div");
    const input = document.createElement("input");
    input.type = "text";
    const link = document.createElement("a");
    link.href = "https://example.com";
    link.textContent = "External";
    const summary = document.createElement("summary");
    summary.textContent = "Details";
    const roleButton = document.createElement("div");
    roleButton.setAttribute("role", "button");
    const roleLink = document.createElement("span");
    roleLink.setAttribute("role", "link");
    fixture.append(input, link, summary, roleButton, roleLink);
    document.body.appendChild(fixture);
    try {
      expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
      expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
      expect(fireEvent.keyDown(summary, { key: "Enter" })).toBe(true);
      expect(fireEvent.keyDown(roleButton, { key: "Enter" })).toBe(true);
      expect(fireEvent.keyDown(roleLink, { key: "Enter" })).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      fixture.remove();
    }

    expect(fireEvent.keyDown(screen.getByTestId("roadmap-now"), { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(max-width: 767px)",
        media: query,
      })),
    );
    const mobileFake = sessionWith();
    render(<App openSession={() => mobileFake} />);
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: /About & Roadmap/ }));
    expect(fireEvent.keyDown(window, { key: "Enter" })).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("0021-A7 0049-A7: Toolbar Edit action buttons display aria-hidden shortcut hints and aria-keyshortcuts without altering accessible names", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    const fake = sessionWith();
    render(<App openSession={() => fake} />);

    const expected: Array<{
      name: string;
      kbd: string;
      keyshortcuts: string;
      title: string;
    }> = [
      {
        name: "Delete",
        kbd: "Del",
        keyshortcuts: "Delete Backspace",
        title: "Delete the selected shape (Del)",
      },
      {
        name: "Edit text",
        kbd: "Enter",
        keyshortcuts: "Enter",
        title: "Edit the selected box's text (Enter or double-click)",
      },
      {
        name: "Undo",
        kbd: "Ctrl+Z",
        keyshortcuts: "Control+Z Meta+Z",
        title: "Undo the last edit (Ctrl+Z)",
      },
      {
        name: "Redo",
        kbd: "Ctrl+Y",
        keyshortcuts: "Control+Shift+Z Meta+Shift+Z Control+Y",
        title: "Redo the last undone edit (Ctrl+Y)",
      },
    ];

    clickCell(0, 0);
    for (const item of expected) {
      const button = screen.getByRole("button", { name: item.name });
      expect(button.getAttribute("aria-keyshortcuts")).toBe(item.keyshortcuts);
      expect(button.getAttribute("title")).toBe(item.title);
      const kbd = button.querySelector("kbd.tool-shortcut");
      expect(kbd).not.toBeNull();
      expect(kbd?.getAttribute("aria-hidden")).toBe("true");
      expect(kbd?.textContent).toBe(item.kbd);
    }

    for (const name of [
      "New",
      "Open",
      "Save",
      "Export as text",
      "Copy as Markdown",
      "Share",
      "Duplicate",
      "Zoom out",
      "Reset zoom (100%)",
      "Zoom in",
      "Center view",
      "Grid & Rulers",
    ]) {
      const button = screen.getByRole("button", { name });
      expect(button.querySelector("kbd.tool-shortcut")).toBeNull();
      expect(button.getAttribute("aria-keyshortcuts")).toBeNull();
    }

    const orderShortcuts: Record<string, string> = {
      "Bring forward": "PgUp",
      "Send backward": "PgDn",
      "Bring to front": "Home",
      "Send to back": "End",
    };
    for (const [name, shortcut] of Object.entries(orderShortcuts)) {
      const button = screen.getByRole("button", { name });
      expect(button.querySelector("kbd.tool-shortcut")).toBeNull();
      expect(button.getAttribute("aria-keyshortcuts")).not.toBeNull();
      expect(button.getAttribute("title")).toContain(shortcut);
    }

    cleanup();
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    expect(isApplePlatform()).toBe(true);
    expect(getToolbarShortcutLabels(true)).toEqual({
      moveUp: "↑",
      moveDown: "↓",
      moveLeft: "←",
      moveRight: "→",
      bringForward: "PgUp",
      sendBackward: "PgDn",
      bringToFront: "Home",
      sendToBack: "End",
      delete: "⌫",
      editText: "Enter",
      rotateLine: "R",
      undo: "⌘Z",
      redo: "⌘⇧Z",
    });
    const macFake = sessionWith();
    render(<App openSession={() => macFake} />);
    expect(
      screen.getByRole("button", { name: "Delete" }).querySelector("kbd.tool-shortcut")
        ?.textContent,
    ).toBe("⌫");
    expect(
      screen.getByRole("button", { name: "Undo" }).querySelector("kbd.tool-shortcut")?.textContent,
    ).toBe("⌘Z");
    expect(
      screen.getByRole("button", { name: "Redo" }).querySelector("kbd.tool-shortcut")?.textContent,
    ).toBe("⌘⇧Z");
  });
});

describe("isEditableTarget", () => {
  it("recognizes contenteditable descendants, empty contenteditable attributes, and Text nodes", () => {
    const host = document.createElement("div");
    host.setAttribute("contenteditable", "true");
    const child = document.createElement("span");
    const textNode = document.createTextNode("hello");
    child.appendChild(textNode);
    host.appendChild(child);

    const emptyHost = document.createElement("div");
    emptyHost.setAttribute("contenteditable", "");
    const emptyChild = document.createElement("span");
    emptyHost.appendChild(emptyChild);

    const optOut = document.createElement("span");
    optOut.setAttribute("contenteditable", "false");
    const optOutText = document.createTextNode("locked");
    optOut.appendChild(optOutText);
    host.appendChild(optOut);

    const plainDiv = document.createElement("div");
    const plainText = document.createTextNode("canvas");
    plainDiv.appendChild(plainText);

    expect(isEditableTarget(child)).toBe(true);
    expect(isEditableTarget(textNode)).toBe(true);
    expect(isEditableTarget(emptyChild)).toBe(true);
    expect(isEditableTarget(optOut)).toBe(false);
    expect(isEditableTarget(optOutText)).toBe(false);
    expect(isEditableTarget(plainDiv)).toBe(false);
    expect(isEditableTarget(plainText)).toBe(false);
    expect(isEditableTarget(document)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("0021-A4: ignores shortcuts dispatched from a contenteditable child element or Text node", () => {
    const fake = sessionWith();
    render(<App openSession={() => fake} />);
    closeRoadmap();
    clickCell(0, 0);

    const host = document.createElement("div");
    host.setAttribute("contenteditable", "true");
    const child = document.createElement("span");
    const textNode = document.createTextNode("editing");
    child.appendChild(textNode);
    host.appendChild(child);
    document.body.appendChild(host);

    try {
      fireEvent.keyDown(child, { key: "ArrowRight" });
      fireEvent.keyDown(child, { key: "Delete" });
      fireEvent.keyDown(textNode, { key: "ArrowRight" });
      fireEvent.keyDown(textNode, { key: "Backspace" });
      expect(fake.commands).toEqual([]);
    } finally {
      host.remove();
    }
  });
});
