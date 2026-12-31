import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App.tsx";
import { openSampleSession } from "./test/support/sample-session.ts";
import {
  clickDiagramCell,
  panViewportByWheel,
  readRenderedOrigin,
} from "./test/support/stage-hit-test.ts";
import { DIAGRAM_STORAGE_KEY, isolateDiagramStorage } from "./test/support/storage-isolation.ts";
import type { OpenSession } from "./session/diagram-session.ts";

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
  clickDiagramCell(row, column);
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as unknown as HTMLButtonElement;
}

function typeText(): string {
  return screen.getByTestId("diagram-output").textContent ?? "";
}

async function flushStartup(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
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

function successResponse(): Response {
  return jsonResponse({
    candidate: validCandidate(),
    telemetry: {
      model: "test-model",
      latencyMs: 50,
      tokensPerSec: 40,
      profile: "luna-medium",
      effort: "medium",
    },
  });
}

function submitPrompt(container: HTMLElement, prompt: string): void {
  fireEvent.change(
    screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
    { target: { value: prompt } },
  );
  const form = container.querySelector("form.prompt-bar");
  if (form === null) {
    throw new Error("prompt form not found");
  }
  fireEvent.submit(form);
}

function stubDeferredFetch(): {
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
} {
  const deferred: {
    resolve: ((response: Response) => void) | null;
    reject: ((error: unknown) => void) | null;
  } = { resolve: null, reject: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve, reject) => {
          deferred.resolve = resolve;
          deferred.reject = reject;
        }),
    ),
  );
  return {
    resolve: (response) => {
      if (deferred.resolve !== null) {
        deferred.resolve(response);
      }
    },
    reject: (error) => {
      if (deferred.reject !== null) {
        deferred.reject(error);
      }
    },
  };
}

const LOCKED_BUTTON_NAMES = [
  "New diagram",
  "Clear",
  "Undo",
  "Redo",
  "Move up",
  "Move down",
  "Move left",
  "Move right",
  "Delete",
  "Edit text",
  "Box",
  "Line",
  "Connector",
  "Duplicate",
];

function expectMutatingControlsDisabled(disabled: boolean): void {
  for (const name of LOCKED_BUTTON_NAMES) {
    expect(button(name).disabled, `${name} disabled`).toBe(disabled);
  }
  const stroke = screen.getByLabelText("Stroke") as unknown as HTMLSelectElement;
  expect(stroke.disabled, "Stroke disabled").toBe(disabled);
  const openInput = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
  expect(openInput.disabled, "Open input disabled").toBe(disabled);
}

describe("App generation mutation guard (spec 0029)", () => {
  it("0029-A1: disables every mutating control during flight and blocked attempts do nothing", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    clickCell(0, 0);
    fireEvent.click(button("Move right"));
    fireEvent.click(button("Move right"));
    fireEvent.click(button("Undo"));
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(false);
    const pictureBefore = typeText();
    const storedBefore = window.localStorage.getItem(DIAGRAM_STORAGE_KEY);

    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    expectMutatingControlsDisabled(true);
    expect(button("Copy as Markdown").disabled).toBe(false);
    expect(button("Zoom out").disabled).toBe(false);
    expect(button("Reset zoom (100%)").disabled).toBe(false);
    expect(button("Zoom in").disabled).toBe(false);
    expect(button("Center view").disabled).toBe(false);
    expect(button("Grid & Rulers").disabled).toBe(false);
    expect(button("Save diagram as JSON").disabled).toBe(false);
    expect(button("Save diagram as text").disabled).toBe(false);
    expect(button("Share").disabled).toBe(false);

    for (const name of LOCKED_BUTTON_NAMES) {
      fireEvent.click(button(name));
    }
    fireEvent.change(screen.getByLabelText("Stroke"), { target: { value: "heavy" } });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(typeText()).toBe(pictureBefore);
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(storedBefore);
    expect(screen.queryByRole("alert")).toBeNull();

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("could not reach the generation");
    });
    expectMutatingControlsDisabled(false);
    expect(button("New diagram").disabled).toBe(false);
    expect(button("Delete").disabled).toBe(false);
    expect(button("Box").disabled).toBe(false);
    expect(button("Line").disabled).toBe(false);
    expect(button("Connector").disabled).toBe(false);
  });

  it("0029-A1: stays locked through the repair round and re-enables after success", async () => {
    const repair: { resolve: ((response: Response) => void) | null } = { resolve: null };
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: "not json",
          telemetry: {
            model: "test-model",
            latencyMs: 50,
            tokensPerSec: 40,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            repair.resolve = resolve;
          }),
      );
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    clickCell(0, 0);
    submitPrompt(container, "draw a login box");

    await waitFor(() => {
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });
    expectMutatingControlsDisabled(true);

    if (repair.resolve === null) {
      throw new Error("repair request was not started");
    }
    repair.resolve(successResponse());
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(button("New diagram").disabled).toBe(false);
    expect(button("Clear").disabled).toBe(false);
    expect(button("Box").disabled).toBe(false);
    // Adoption clears selection and leaves one box, so selection-dependent controls stay disabled.
    expect(button("Delete").disabled).toBe(true);
    expect(button("Move up").disabled).toBe(true);
    expect(button("Duplicate").disabled).toBe(true);
    expect(button("Rotate line").disabled).toBe(true);
  });

  it("0029-A2: the lock engages synchronously for same-tick mutations and releases on provider error", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    clickCell(0, 0);
    const pictureBefore = typeText();
    const storedBefore = window.localStorage.getItem(DIAGRAM_STORAGE_KEY);
    const form = container.querySelector("form.prompt-bar") as HTMLFormElement;
    fireEvent.change(
      screen.getByPlaceholderText("A login box with a field above a button, both inside a frame"),
      { target: { value: "draw a login box" } },
    );

    act(() => {
      fireEvent.submit(form);
      fireEvent.keyDown(window, { key: "ArrowRight" });
      fireEvent.keyDown(window, { key: "Delete" });
    });

    expect(typeText()).toBe(pictureBefore);
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(storedBefore);

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("could not reach the generation");
    });
    // Selection was never changed by the blocked shortcuts, so selection-dependent controls re-enable.
    expect(button("New diagram").disabled).toBe(false);
    expect(button("Clear").disabled).toBe(false);
    expect(button("Delete").disabled).toBe(false);
    expect(button("Move right").disabled).toBe(false);
    expect((screen.getByLabelText("Stroke") as unknown as HTMLSelectElement).disabled).toBe(false);
    // There was no valid history step in this test, so Undo and Redo stay disabled.
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(true);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(typeText()).not.toBe(pictureBefore);
  });

  it("0029-A2: validation failure after repair releases the lock", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        candidate: "not json",
        telemetry: {
          model: "test-model",
          latencyMs: 50,
          tokensPerSec: 40,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    submitPrompt(container, "draw a login box");

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(button("New diagram").disabled).toBe(false);
    expect(button("Box").disabled).toBe(false);
  });

  it("0029-A3 0042-A8: non-mutating actions including pan, zoom, Center view, Grid & Rulers, and selection stay usable during flight", async () => {
    const pending = stubDeferredFetch();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const downloads: string[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:diagram"),
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });

    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    // Selection on canvas stays available.
    clickCell(0, 0);
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");

    // Panning via wheel and centering via Center view stay active during flight.
    const viewport = screen.getByRole("main", { name: "Diagram canvas" });
    const centeredOrigin = readRenderedOrigin();
    act(() => {
      panViewportByWheel(viewport, 120, 80);
    });
    expect(readRenderedOrigin()).not.toEqual(centeredOrigin);
    fireEvent.click(button("Center view"));
    expect(readRenderedOrigin()).toEqual(centeredOrigin);

    // Discrete zoom controls (+ / reset / - / Ctrl+wheel) stay active during flight.
    fireEvent.click(button("Zoom in"));
    expect(screen.getByRole("button", { name: "Reset zoom (115%)" })).toBeTruthy();
    fireEvent.click(button("Zoom out"));
    expect(screen.getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();
    act(() => {
      viewport.dispatchEvent(
        new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 }),
      );
    });
    expect(screen.getByRole("button", { name: "Reset zoom (115%)" })).toBeTruthy();
    fireEvent.click(button("Reset zoom (115%)"));
    expect(screen.getByRole("button", { name: "Reset zoom (100%)" })).toBeTruthy();

    const grid = button("Grid & Rulers");
    expect(grid.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(grid);
    expect(grid.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(button("Copy as Markdown"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalled();
    });
    const copyCalls = writeText.mock.calls.length;
    fireEvent.click(button("Share"));
    await waitFor(() => {
      expect(writeText.mock.calls.length).toBeGreaterThan(copyCalls);
    });

    fireEvent.click(button("Save diagram as JSON"));
    fireEvent.click(button("Save diagram as text"));
    expect(downloads).toEqual(["diagram.json", "diagram.txt"]);

    fireEvent.click(screen.getByRole("button", { name: /Hide/ }));
    expect(screen.queryByTestId("roadmap")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About & Roadmap/ }));
    expect(screen.getByTestId("roadmap")).toBeTruthy();

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
  });

  it("0029-A2: a duplicate submit while in flight never toggles the gate", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    submitPrompt(container, "draw a second login box");

    // The first flight keeps the lock; releasing it unlocks once.
    pending.resolve(successResponse());
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(button("New diagram").disabled).toBe(false);
  });

  it("0029-A3: an async file open started before flight is refused at adoption and resets the input", async () => {
    const textRead: { resolve: ((text: string) => void) | null } = { resolve: null };
    const openSpy = vi.fn<OpenSession>((desc) => openSampleSession(desc));
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={openSpy} />);
    await flushStartup();
    expect(openSpy).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText("Open JSON file") as unknown as HTMLInputElement;
    const file = new File(["placeholder"], "opened.json", { type: "application/json" });
    Object.defineProperty(file, "text", {
      configurable: true,
      value: () =>
        new Promise<string>((resolve) => {
          textRead.resolve = resolve;
        }),
    });
    fireEvent.change(input, { target: { files: [file] } });
    expect(input.value).toBe("");

    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    // Attempting another file selection while locked is refused and resets the input value.
    fireEvent.change(input, { target: { files: [file] } });
    expect(input.value).toBe("");

    if (textRead.resolve === null) {
      throw new Error("file read was not started");
    }
    textRead.resolve(
      JSON.stringify({
        next_id: 2,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 0, y: 0 },
            size: { width: 8, height: 3 },
            stroke: "light",
            text: "Opened later",
          },
        ],
      }),
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(typeText()).not.toContain("Opened later");
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("could not reach the generation");
    });

    // Once unlocked, the same file can be selected again and the input resets its value.
    fireEvent.change(input, { target: { files: [file] } });
    expect(input.value).toBe("");
  });

  it("0029-A4: keyboard mutation shortcuts are ignored while locked with focus outside a control", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    clickCell(0, 0);
    fireEvent.click(button("Move right"));
    fireEvent.click(button("Move right"));
    fireEvent.click(button("Undo"));
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(false);
    const pictureBefore = typeText();
    const storedBefore = window.localStorage.getItem(DIAGRAM_STORAGE_KEY);

    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();
    if (document.activeElement !== document.body) {
      (document.activeElement as HTMLElement | null)?.blur();
    }

    const shortcuts: KeyboardEventInit[] = [
      { key: "ArrowUp" },
      { key: "ArrowDown" },
      { key: "ArrowLeft" },
      { key: "ArrowRight" },
      { key: "Delete" },
      { key: "Backspace" },
      { key: "Enter" },
      { key: "z", ctrlKey: true },
      { key: "z", metaKey: true },
      { key: "z", ctrlKey: true, shiftKey: true },
      { key: "y", ctrlKey: true },
    ];
    for (const init of shortcuts) {
      fireEvent.keyDown(window, init);
    }

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(typeText()).toBe(pictureBefore);
    expect(window.localStorage.getItem(DIAGRAM_STORAGE_KEY)).toBe(storedBefore);
    expect(screen.getByTestId("selected-shape").textContent).toContain("Selected shape: 1");
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();

    pending.reject(new TypeError("Failed to fetch"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("could not reach the generation");
    });
    // After release the same shortcuts work again from the settled history.
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(typeText()).not.toBe(pictureBefore);
  });

  it("0029-A5: an accepted candidate applies internally while locked and clears selection and alert", async () => {
    const pending = stubDeferredFetch();
    const { container } = render(<App openSession={openSampleSession} />);
    await flushStartup();
    submitPrompt(container, "draw a login box");
    expect(await screen.findByTestId("prompt-spinner")).toBeTruthy();

    // Selection changes are allowed while locked.
    clickCell(1, 2);
    expect(screen.getByTestId("selected-shape").textContent).not.toBe("No shape selected");

    pending.resolve(successResponse());
    expect(await screen.findByTestId("generation-telemetry")).toBeTruthy();
    expect(typeText()).toContain("Login");
    expect(screen.getByTestId("selected-shape").textContent).toBe("No shape selected");
    expect(screen.queryByRole("alert")).toBeNull();
    // Controls re-enable per the settled state: selection was cleared and the adoption is undoable.
    expect(button("New diagram").disabled).toBe(false);
    expect(button("Clear").disabled).toBe(false);
    expect(button("Box").disabled).toBe(false);
    expect(button("Undo").disabled).toBe(false);
    expect(button("Redo").disabled).toBe(true);
    expect(button("Delete").disabled).toBe(true);
    expect(button("Edit text").disabled).toBe(true);
    expect((screen.getByLabelText("Stroke") as unknown as HTMLSelectElement).disabled).toBe(true);
    expect(button("Duplicate").disabled).toBe(true);
    expect(button("Rotate line").disabled).toBe(true);
  });
});
