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
import { submitAiPrompt, openAiModal } from "./test/support/ai-modal.ts";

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
    expect(stage.style.cursor).toBe("default");

    fireEvent.click(box);
    expect(box.getAttribute("aria-pressed")).toBe("true");
    expect(select.getAttribute("aria-pressed")).toBe("false");
    expect(stage.getAttribute("data-active-tool")).toBe("box");
    expect(stage.style.cursor).toBe("crosshair");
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

    openAiModal();
    const prompt = screen.getByLabelText(/Describe a diagram/i);
    prompt.focus();
    fireEvent.keyDown(prompt, { key: "b" });
    expect(select.getAttribute("aria-pressed")).toBe("true");
    expect(stage.getAttribute("data-active-tool")).toBe("select");
    fireEvent.keyDown(screen.getByTestId("ai-prompt-modal"), { key: "Escape" });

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

  it("0045-A8 0052-A5: Enter with the Box tool inserts a centered 11x3 box in one undoable step and keeps Box active", async () => {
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

    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");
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
    submitAiPrompt("draw a login box");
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

  it("0052-A4 0052-A5 0045-A4 0045-A7: keeps Box, Line, and Connector sticky across consecutive pointer and Enter creations", async () => {
    const diagram: Description = {
      next_id: 3,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
        {
          kind: "box",
          id: 2,
          at: { x: 14, y: 0 },
          size: { width: 6, height: 3 },
          stroke: "light",
        },
      ],
    };
    render(<App openSession={() => openWasmSession(diagram)} />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).not.toBe("");
    });
    const stage = stubStageRect();
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const addCount = (): number =>
      performSpy.mock.calls.filter(([command]) => (command as { kind: string }).kind === "add")
        .length;
    const drag = (
      pointerId: number,
      from: { row: number; column: number },
      to: { row: number; column: number },
    ): void => {
      const start = clientPointForCell(from.row, from.column);
      const end = clientPointForCell(to.row, to.column);
      pointerDown(stage, pointerId, start);
      pointerMove(stage, pointerId, end);
      pointerUp(stage, pointerId, end);
    };

    // Box: two drag creations in a row without re-selecting the tool.
    fireEvent.click(button("Box"));
    drag(1, { row: 0, column: 0 }, { row: 3, column: 4 });
    expect(addCount()).toBe(1);
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    drag(2, { row: 5, column: 5 }, { row: 8, column: 9 });
    expect(addCount()).toBe(2);
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");

    // Line: two drag creations in a row.
    fireEvent.click(button("Line"));
    drag(3, { row: 10, column: 0 }, { row: 10, column: 4 });
    expect(addCount()).toBe(3);
    expect(button("Line").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    drag(4, { row: 12, column: 0 }, { row: 12, column: 4 });
    expect(addCount()).toBe(4);
    expect(button("Line").getAttribute("aria-pressed")).toBe("true");

    // Connector: two box-to-box drag creations in a row.
    fireEvent.click(button("Connector"));
    drag(5, { row: 1, column: 5 }, { row: 1, column: 14 });
    expect(addCount()).toBe(5);
    expect(button("Connector").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector("[data-near-anchor]")).toBeNull();
    drag(6, { row: 2, column: 5 }, { row: 2, column: 14 });
    expect(addCount()).toBe(6);
    expect(button("Connector").getAttribute("aria-pressed")).toBe("true");

    // Enter: repeated centered creation keeps Box, then Line, active.
    fireEvent.click(button("Box"));
    document.body.focus();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(addCount()).toBe(7);
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(addCount()).toBe(8);
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(button("Line"));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(addCount()).toBe(9);
    expect(button("Line").getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(addCount()).toBe(10);
    expect(button("Line").getAttribute("aria-pressed")).toBe("true");
  });

  it("0052-A4 0045-A4 0045-A7: keeps Box, Line, and Connector sticky across single-click and invalid-preview no-ops", async () => {
    const diagram: Description = {
      next_id: 3,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 6, height: 3 }, stroke: "light" },
        {
          kind: "box",
          id: 2,
          at: { x: 14, y: 0 },
          size: { width: 6, height: 3 },
          stroke: "light",
        },
      ],
    };
    render(<App openSession={() => openWasmSession(diagram)} />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).not.toBe("");
    });
    const stage = stubStageRect();
    const performSpy = vi.spyOn(MonospaceSession.prototype, "perform");
    const addCount = (): number =>
      performSpy.mock.calls.filter(([command]) => (command as { kind: string }).kind === "add")
        .length;
    const singleClick = (pointerId: number, row: number, column: number): void => {
      const point = clientPointForCell(row, column);
      pointerDown(stage, pointerId, point);
      pointerUp(stage, pointerId, point);
    };

    // Box and Line single-click creation each insert once and keep the tool active.
    fireEvent.click(button("Box"));
    singleClick(1, 20, 0);
    expect(addCount()).toBe(1);
    expect(button("Box").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(button("Line"));
    singleClick(2, 20, 10);
    expect(addCount()).toBe(2);
    expect(button("Line").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");

    // Connector single-click over an anchor is a no-op and keeps Connector active.
    fireEvent.click(button("Connector"));
    const anchorPoint = clientPointForCell(1, 5);
    pointerMove(stage, 3, anchorPoint);
    expect(document.querySelectorAll("[data-near-anchor]").length).toBeGreaterThan(0);
    performSpy.mockClear();
    pointerDown(stage, 3, anchorPoint);
    pointerUp(stage, 3, anchorPoint);
    expect(performSpy).not.toHaveBeenCalled();
    expect(button("Connector").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector("[data-near-anchor]")).toBeNull();

    // A Connector drag that returns to its origin anchor is an invalid-preview no-op.
    const origin = clientPointForCell(1, 5);
    const target = clientPointForCell(1, 14);
    pointerDown(stage, 4, origin);
    pointerMove(stage, 4, target);
    pointerMove(stage, 4, origin);
    expect(screen.getByTestId("drag-badge").textContent).toBe("Same anchor — pick another target");
    pointerUp(stage, 4, origin);
    expect(performSpy).not.toHaveBeenCalled();
    expect(button("Connector").getAttribute("aria-pressed")).toBe("true");
    expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector("[data-near-anchor]")).toBeNull();
  });

  it("0052-A6 0045-A9 0050-A9: explicit exits return a sticky creation tool to Select", async () => {
    const diagram: Description = {
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      ],
    };
    render(<App openSession={() => openWasmSession(diagram)} />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).not.toBe("");
    });
    const stage = stubStageRect();
    const stickyBox = (): void => {
      fireEvent.click(button("Box"));
      document.body.focus();
      fireEvent.keyDown(window, { key: "Enter" });
      expect(button("Box").getAttribute("aria-pressed")).toBe("true");
      expect(button("Select").getAttribute("aria-pressed")).toBe("false");
    };
    const expectSelect = (): void => {
      expect(button("Select").getAttribute("aria-pressed")).toBe("true");
      expect(button("Box").getAttribute("aria-pressed")).toBe("false");
    };

    // Escape while idle exits a sticky creation tool after a completed creation.
    stickyBox();
    fireEvent.keyDown(window, { key: "Escape" });
    expectSelect();

    // Clicking Select exits a sticky creation tool.
    stickyBox();
    fireEvent.click(button("Select"));
    expectSelect();

    // The V shortcut exits a sticky creation tool.
    stickyBox();
    fireEvent.keyDown(window, { key: "v" });
    expectSelect();

    // Right-click exits a sticky creation tool.
    stickyBox();
    pointerDown(stage, 7, clientPointForCell(10, 10), 2);
    expectSelect();

    // Window blur exits a sticky creation tool.
    stickyBox();
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expectSelect();

    // New exits a sticky creation tool.
    stickyBox();
    fireEvent.click(button("New"));
    expectSelect();

    // AI generation flight start exits a sticky creation tool.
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
    stickyBox();
    submitAiPrompt("draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    expectSelect();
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
  });
});
