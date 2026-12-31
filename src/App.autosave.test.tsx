import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import {
  clickDiagramCell,
  readRenderedOffsetPx,
  readRenderedOrigin,
  readStageCellMetrics,
} from "./test/support/stage-hit-test.ts";
import { isolateDiagramStorage, DIAGRAM_STORAGE_KEY } from "./test/support/storage-isolation.ts";
import { FakeSession } from "./test/support/fake-session.ts";
import type { Command, Description, OpenSession, WindowRect } from "./session/diagram-session.ts";
import { openWasmSession } from "./session/wasm-session.ts";
import { encodeDiagramHash } from "./share/url-codec.ts";

isolateDiagramStorage();

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function stored(): string | null {
  return window.localStorage.getItem(DIAGRAM_STORAGE_KEY);
}

function storedDescription(): Description | null {
  const raw = stored();
  return raw === null ? null : (JSON.parse(raw) as Description);
}

function storedShape(id: number): Description["shapes"][number] | undefined {
  return storedDescription()?.shapes.find((shape) => shape.id === id);
}

function clickCell(row: number, column: number): void {
  clickDiagramCell(row, column);
}

// The 9x3 draft box at (0, 0) has its footprint center at cell (4.5, 1.5).
function expectDraftCenteredInStage(): void {
  const origin = readRenderedOrigin();
  const offset = readRenderedOffsetPx();
  const metrics = readStageCellMetrics();
  const panX = offset.x - origin.x * metrics.charWidth;
  const panY = offset.y - origin.y * metrics.lineHeight;
  const centerX = panX + 4.5 * metrics.charWidth;
  const centerY = panY + 1.5 * metrics.lineHeight;
  expect(Math.abs(centerX - 500)).toBeLessThanOrEqual(1);
  expect(Math.abs(centerY - 300)).toBeLessThanOrEqual(1);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function validCandidate(): string {
  return JSON.stringify({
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
  });
}

function oneBox(): Description {
  return {
    next_id: 2,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    ],
  };
}

function ownersAtOrigin(): (window: WindowRect) => (number | null)[][] {
  return (window) =>
    Array.from({ length: window.height }, (_, row) =>
      Array.from({ length: window.width }, (_, column) =>
        window.y + row === 0 && window.x + column === 0 ? 1 : null,
      ),
    );
}

describe("App autosave in localStorage (spec 0027)", () => {
  it("0027-A1: persists after recorded mutations, Undo/Redo, Clear and generation applied to a live session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      ),
    );
    render(<App openSession={openSampleSession} />);
    expect(stored()).toBeNull();

    // Selection, zoom and grid toggles do not write.
    clickCell(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: /Grid & Rulers/i }));
    expect(stored()).toBeNull();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 0, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(stored()).not.toBeNull();
    expect(storedDescription()?.shapes).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    // Generation applied to the live session also persists.
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    const form = document.querySelector("form.prompt-bar") as HTMLFormElement;
    fireEvent.submit(form);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(storedDescription()?.shapes).toHaveLength(1);
    expect(storedDescription()?.shapes[0]).toMatchObject({ kind: "box", text: "Login" });
  });

  it("0027-A2: New diagram and Open JSON persist the active diagram and failed attempts keep the draft", async () => {
    render(<App openSession={openSampleSession} />);
    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const badFile = new File(["not json"], "bad.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [badFile] } });
    await screen.findByRole("alert");
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    const opened = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 6, height: 3 },
          stroke: "light",
          text: "Opened",
        },
      ],
    });
    const goodFile = new File([opened], "good.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [goodFile] } });
    await waitFor(() => {
      expect(storedDescription()?.shapes[0]).toMatchObject({ text: "Opened" });
    });

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(storedDescription()?.shapes).toEqual([]);
  });

  it("0027-A2: a refused New clear does not overwrite the saved draft", () => {
    const real = openWasmSession(oneBox());
    const session = {
      footprint: () => real.footprint(),
      render: (window: WindowRect) => real.render(window),
      geometry: () => real.geometry(),
      describe: () => real.describe(),
      serialize: () => real.serialize(),
      perform: (command: Command) => {
        if (command.kind === "clear") {
          throw new Error("clear refused for test");
        }
        return real.perform(command);
      },
      preview: (command: Command, window: WindowRect) => real.preview(command, window),
      undo: () => real.undo(),
      redo: () => real.redo(),
      canUndo: () => real.canUndo(),
      canRedo: () => real.canRedo(),
      free: () => real.free(),
    };
    render(<App openSession={() => session} />);
    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });

    fireEvent.click(screen.getByRole("button", { name: "New" }));

    expect(screen.getByRole("alert").textContent).toContain("clear refused for test");
    expect(storedShape(1)).toMatchObject({ at: { x: 1, y: 0 } });
  });

  it("0027-A2: a generated candidate adopted with no live session is saved", async () => {
    let calls = 0;
    const openSession: OpenSession = (desc) => {
      calls += 1;
      if (calls === 1) {
        throw new Error("startup refused for test");
      }
      return openWasmSession(desc);
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "test-model",
            latencyMs: 123,
            tokensPerSec: 45,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      ),
    );
    render(<App openSession={openSession} />);
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );
    fireEvent.submit(document.querySelector("form.prompt-bar") as HTMLFormElement);
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(storedDescription()?.shapes[0]).toMatchObject({ kind: "box", text: "Login" });
  });

  it("0027-A4: adopting a valid shared hash does not overwrite the draft until a later edit", async () => {
    const draft = JSON.stringify(oneBox());
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, draft);
    const shared = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 10, height: 3 },
          stroke: "light",
          text: "Shared",
        },
      ],
    });
    const hash = await encodeDiagramHash(shared);
    window.history.replaceState(null, "", hash);
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).toContain("Shared");
    });
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(draft);

    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(storedDescription()?.shapes[0]).toMatchObject({ text: "Shared", at: { x: 1, y: 0 } });
  });

  it("0027-A4: an invalid hash keeps its alert and falls back to a valid saved draft", async () => {
    const draft = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 9, height: 3 },
          stroke: "light",
          text: "Draft",
        },
      ],
    });
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, draft);
    window.history.replaceState(null, "", "#d=v1.not-base64!");
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).toContain("Draft");
    });
    expect(screen.getByRole("alert").textContent).toContain("Invalid shared diagram link");
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
  });

  it("0027-A4: an invalid hash without a draft falls back to empty and shows the alert", () => {
    window.history.replaceState(null, "", "#d=invalid");
    render(<App />);
    expect(screen.getByRole("alert").textContent).toContain("Invalid shared diagram link");
    expect(screen.getByTestId("diagram-output").textContent?.trim()).toBe("");
  });

  it("0027-A3 0042-A6: startup opens a valid saved draft with empty history, no selection, and centered camera", async () => {
    const draft = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 9, height: 3 },
          stroke: "light",
          text: "Draft",
        },
      ],
    });
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, draft);
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId("diagram-output").textContent).toContain("Draft");
    });
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
    // D6: non-empty draft recovery centers the footprint inside the 1000x600 stage.
    const origin = readRenderedOrigin();
    expect(origin.x).toBeLessThan(0);
    expect(origin.y).toBeLessThan(0);
    expectDraftCenteredInStage();
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(draft);
  });

  it("0027-A3 0042-A6: a valid saved draft is rendered centered on the first paint without an empty frame", () => {
    const draft = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 9, height: 3 },
          stroke: "light",
          text: "Draft",
        },
      ],
    });
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, draft);
    render(<App />);

    expect(screen.getByTestId("diagram-output").textContent).toContain("Draft");
    expect(screen.getByTestId("status-selection").textContent).toMatch(
      /^(Empty canvas|\d+ shapes?)$/,
    );
    expect(screen.getByRole("button", { name: "Undo" }).hasAttribute("disabled")).toBe(true);
    const origin = readRenderedOrigin();
    expect(origin.x).toBeLessThan(0);
    expect(origin.y).toBeLessThan(0);
    expectDraftCenteredInStage();
  });

  it("0027-A3 0027-A5: malformed or unopenable drafts fall back to empty without alert and are removed", async () => {
    window.localStorage.setItem(DIAGRAM_STORAGE_KEY, "not json");
    const first = render(<App />);
    await waitFor(() => {
      expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBeNull();
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("diagram-output").textContent?.trim()).toBe("");
    first.unmount();

    window.localStorage.setItem(
      DIAGRAM_STORAGE_KEY,
      JSON.stringify({ next_id: 1, shapes: [{ kind: "box" }] }),
    );
    render(<App />);
    await waitFor(() => {
      expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBeNull();
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("diagram-output").textContent?.trim()).toBe("");
  });

  it("0027-A5: throwing storage read leaves the app usable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage denied");
    });
    render(<App />);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Box" }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByTestId("diagram-output").textContent).toContain("┌");
  });

  it("0027-A1 0027-A5: null or throwing mutations do not write and throwing storage never alerts", () => {
    const noop = new FakeSession({
      description: oneBox(),
      owners: ownersAtOrigin(),
      onPerform: () => ({ kind: "noop" }),
    });
    const first = render(<App openSession={() => noop} />);
    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(stored()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();

    const failing = new FakeSession({
      description: oneBox(),
      owners: ownersAtOrigin(),
      onPerform: () => {
        throw new Error("mutation failed for test");
      },
    });
    const second = render(<App openSession={() => failing} />);
    clickCell(0, 0);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(stored()).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("mutation failed for test");
    second.unmount();

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    render(<App openSession={openSampleSession} />);
    clickCell(0, 0);
    expect(() => {
      fireEvent.keyDown(window, { key: "ArrowRight" });
    }).not.toThrow();
    expect(screen.queryByRole("alert")).toBeNull();
    setItem.mockRestore();
  });
});
