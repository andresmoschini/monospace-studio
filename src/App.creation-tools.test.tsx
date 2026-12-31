// cspell:ignore contenteditable
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MonospaceSession } from "monospace-wasm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Description, ShapeInput, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import { createPointerEvent, setupPointerEventsSupport } from "./test/support/pointer-events.ts";
import {
  clickDiagramCell,
  clientPointForCell,
  stubStageRect,
} from "./test/support/stage-hit-test.ts";
import { openSampleSession } from "./test/support/sample-session.ts";
import { isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import App from "./App.tsx";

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

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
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

function pointerDown(
  stage: HTMLElement,
  pointerId: number,
  point: { clientX: number; clientY: number },
  buttonValue = 0,
): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointerdown", {
        pointerId,
        button: buttonValue,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function pointerMove(
  stage: HTMLElement,
  pointerId: number,
  point: { clientX: number; clientY: number },
): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointermove", {
        pointerId,
        button: 0,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

function pointerUp(
  stage: HTMLElement,
  pointerId: number,
  point: { clientX: number; clientY: number },
): void {
  act(() => {
    stage.dispatchEvent(
      createPointerEvent("pointerup", {
        pointerId,
        button: 0,
        clientX: point.clientX,
        clientY: point.clientY,
      }),
    );
  });
}

describe("App creation tools (spec 0045)", () => {
  setupPointerEventsSupport();

  it("0045-A1: tool group exposes pressed shortcuts, crosshair stage, V/B/L/C switching, R rotation, and editable/modal guards", () => {
    const lineDiagram: Description = {
      next_id: 2,
      shapes: [
        {
          kind: "line",
          id: 1,
          at: { x: 0, y: 0 },
          len: 4,
          orientation: "vertical",
          stroke: "light",
        },
      ],
    };
    const fake = new FakeSession({
      description: lineDiagram,
      owners: ownersWith([[0, 0, 1]]),
      renderText: (window) => `${"line".padEnd(window.width, " ")}\n`,
      onPerform: (command) =>
        command.kind === "rotateLine"
          ? { kind: "applied", affected: command.id }
          : { kind: "noop" },
    });
    render(<App openSession={() => fake} />);

    const group = screen.getByRole("group", { name: "Creation tools" });
    const select = within(group).getByRole("button", { name: "Select" });
    const box = within(group).getByRole("button", { name: "Box" });
    const line = within(group).getByRole("button", { name: "Line" });
    const connector = within(group).getByRole("button", { name: "Connector" });
    expect(select.getAttribute("aria-keyshortcuts")).toBe("V");
    expect(box.getAttribute("aria-keyshortcuts")).toBe("B");
    expect(line.getAttribute("aria-keyshortcuts")).toBe("L");
    expect(connector.getAttribute("aria-keyshortcuts")).toBe("C");
    expect(select.getAttribute("aria-pressed")).toBe("true");
    expect(box.getAttribute("aria-pressed")).toBe("false");

    const stage = screen.getByTestId("diagram-stage");
    expect(stage.getAttribute("data-active-tool")).toBe("select");
    const css = readFileSync(join(process.cwd(), "src", "styles", "canvas.css"), "utf8");
    expect(css).toMatch(
      /\.diagram-stage:not\(\[data-active-tool="select"\]\)\s*\{[^}]*cursor:\s*crosshair;/s,
    );

    fireEvent.click(box);
    expect(box.getAttribute("aria-pressed")).toBe("true");
    expect(select.getAttribute("aria-pressed")).toBe("false");
    expect(stage.getAttribute("data-active-tool")).toBe("box");
    fireEvent.click(select);
    expect(stage.getAttribute("data-active-tool")).toBe("select");

    fireEvent.keyDown(window, { key: "b" });
    expect(box.getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("box");
    fireEvent.keyDown(window, { key: "l" });
    expect(line.getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("line");
    fireEvent.keyDown(window, { key: "c" });
    expect(connector.getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("connector");
    fireEvent.keyDown(window, { key: "v" });
    expect(select.getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("select");

    clickDiagramCell(0, 0);
    expect(screen.getByTestId("status-selection").textContent).toContain("#1 ·");
    fake.commands.length = 0;
    fireEvent.keyDown(window, { key: "b" });
    fireEvent.keyDown(window, { key: "r" });
    expect(fake.commands).toEqual([]);
    expect(box.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "v" });
    fireEvent.keyDown(window, { key: "r" });
    expect(fake.commands).toEqual([{ kind: "rotateLine", id: 1 }]);
    expect(select.getAttribute("aria-pressed")).toBe("true");

    const prompt = screen.getByPlaceholderText(
      "A login box with a field above a button, both inside a frame",
    );
    prompt.focus();
    fireEvent.keyDown(prompt, { key: "b" });
    expect(select.getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("select");

    fireEvent.click(button("New"));
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    window.localStorage.clear();
    render(<App openSession={openSampleSession} />);
    clickDiagramCell(0, 0);
    fireEvent.click(button("Edit text"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "b" });
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("diagram-stage").getAttribute("data-active-tool")).toBe("select");
  });

  it("0045-A10: legacy add connector fields and 2-click mode are removed and superseded specs are marked superseded", () => {
    render(<App openSession={openSampleSession} />);
    expect(screen.queryByRole("button", { name: "Add box" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add line" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add connector" })).toBeNull();
    fireEvent.click(button("Connector"));
    expect(screen.queryByText(/Click source box/i)).toBeNull();
    expect(screen.queryByText(/Click target box/i)).toBeNull();

    for (const relative of [
      "src/App.tsx",
      "src/editing/use-connector-editing.ts",
      "src/editing/use-shape-editing.ts",
      "src/editing/create-shape.ts",
      "src/workspace/shortcut-dispatch.ts",
      "src/workspace/workspace-view-model.ts",
      "src/generation/use-generation-bridge.ts",
    ]) {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      expect(source, relative).not.toContain("addConnectorMode");
      expect(source, relative).not.toContain("connectorSourceId");
    }
    for (const file of [
      "0025-basic-manual-creation.md",
      "0034-place-add-box-near-selection.md",
      "0037-create-and-rotate-line.md",
    ]) {
      const spec = readFileSync(join(process.cwd(), "specs", file), "utf8");
      expect(spec, file).toMatch(/^---[\s\S]*\nstatus: superseded\n/u);
    }
  });

  it("0045-A8: Enter with the Box tool inserts a centered 11x3 box in one undoable step and returns to Select", async () => {
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const renderSpy = vi.spyOn(MonospaceSession.prototype, "render");
    render(<App openSession={openSampleSession} />);
    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalled();
    });
    const renderedWindow = renderSpy.mock.calls.at(-1)?.[0];
    if (renderedWindow === undefined) {
      throw new Error("expected rendered window");
    }
    const before = screen.getByTestId("diagram-output").textContent;

    fireEvent.click(button("Box"));
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");
    performSpy.mockClear();
    fireEvent.keyDown(window, { key: "Enter" });

    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(button("Box").getAttribute("aria-pressed")).toBe("false");
    const addCall = performSpy.mock.calls.find(
      ([command]) => (command as { kind: string }).kind === "add",
    );
    expect(addCall).toBeDefined();
    const addedShape = (addCall?.[0] as { kind: "add"; shape: ShapeInput }).shape;
    expect(addedShape).toEqual({
      kind: "box",
      at: {
        x: renderedWindow.x + Math.floor((renderedWindow.width - 11) / 2),
        y: renderedWindow.y + Math.floor((renderedWindow.height - 3) / 2),
      },
      size: { width: 11, height: 3 },
      stroke: "light",
      text: "Box",
    });
    const addIndex = performSpy.mock.calls.indexOf(addCall!);
    const addResult = performSpy.mock.results[addIndex]?.value as {
      kind: string;
      affected?: number;
    };
    expect(addResult.kind).toBe("applied");
    expect(screen.getByTestId("status-selection").textContent).toBe(
      `#${String(addResult.affected)} · Box · 11×3`,
    );
    expect(screen.getByTestId("diagram-output").textContent).not.toBe(before);

    fireEvent.click(button("Undo"));
    expect(screen.getByTestId("diagram-output").textContent).toBe(before);
    fireEvent.click(button("Redo"));
    expect(screen.getByTestId("diagram-output").textContent).not.toBe(before);
  });

  it("0045-A9: Escape, right-click, contextmenu, blur, and AI flight cancel creation drags/tools without mutating", async () => {
    const diagram: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    render(<App openSession={() => openWasmSession(diagram)} />);
    const stage = stubStageRect();
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const start = clientPointForCell(0, 0);
    const end = clientPointForCell(3, 3);

    // Escape cancels an active Box drag and returns to Select.
    fireEvent.click(button("Box"));
    pointerDown(stage, 1, start);
    pointerMove(stage, 1, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingCreate");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("select");
    pointerUp(stage, 1, end);
    expect(performSpy).not.toHaveBeenCalled();

    // Right-click cancels an active creation tool.
    fireEvent.click(button("Box"));
    pointerDown(stage, 2, start, 2);
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("select");

    // contextmenu cancels an active creation tool and is prevented.
    fireEvent.click(button("Line"));
    const contextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(contextMenu);
    });
    expect(contextMenu.defaultPrevented).toBe(true);
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");

    // Window blur cancels an active creation drag.
    fireEvent.click(button("Connector"));
    pointerDown(stage, 3, start);
    pointerMove(stage, 3, end);
    expect(stage.getAttribute("data-pointer-state")).toBe("draggingCreate");
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(stage.getAttribute("data-pointer-state")).toBe("idle");
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    pointerUp(stage, 3, end);
    expect(performSpy).not.toHaveBeenCalled();

    // AI generation flight start cancels the active tool and locks creation tools.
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
    fireEvent.click(button("Box"));
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expect(button("Select").getAttribute("aria-pressed")).toBe("true");
    expect(button("Box").disabled).toBe(true);
    expect(button("Line").disabled).toBe(true);
    expect(button("Connector").disabled).toBe(true);
    expect(performSpy).not.toHaveBeenCalled();

    if (resolvePending !== null) {
      (resolvePending as (response: Response) => void)(
        new Response(JSON.stringify({ error: "Cancelled" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Cancelled");
    });
    expect(button("Box").disabled).toBe(false);
  });
});
