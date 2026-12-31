import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchGlobalKeyDown } from "./shortcut-dispatch.ts";
import type { ShortcutHost } from "./shortcut-dispatch.ts";

function makeHost(overrides: Partial<ShortcutHost> = {}): ShortcutHost {
  return {
    editingShapeId: null,
    handleCancelTextEdit: vi.fn(),
    activeTool: "select",
    onToolChange: vi.fn(),
    hasActiveSession: true,
    handleCreateCenteredShape: vi.fn(),
    roadmapOpen: false,
    closeRoadmap: vi.fn(),
    selectedShapeId: null,
    setSelectedShapeId: vi.fn(),
    runUserMutation: vi.fn(() => true),
    getSession: vi.fn(() => null),
    findShape: vi.fn(() => null),
    canUndo: true,
    canRedo: true,
    editTextDisabled: false,
    rotateLineDisabled: false,
    handleResizeShape: vi.fn(),
    handleMoveShape: vi.fn(),
    handleDeleteShape: vi.fn(),
    handleEditText: vi.fn(),
    handleRotateLine: vi.fn(),
    handleZOrder: vi.fn(),
    handleHistoryStep: vi.fn(),
    ...overrides,
  };
}

function dispatchOn(
  target: EventTarget,
  init: KeyboardEventInit,
  host: ShortcutHost,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, ...init });
  const listener = (received: Event): void => {
    dispatchGlobalKeyDown(received as KeyboardEvent, host);
  };
  target.addEventListener("keydown", listener);
  target.dispatchEvent(event);
  target.removeEventListener("keydown", listener);
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Escape cascade", () => {
  it("0046-A3: consumes Escape in precedence order and prevents default at every level", () => {
    const host = makeHost({
      editingShapeId: 1,
      activeTool: "box",
      roadmapOpen: true,
      selectedShapeId: 7,
    });

    let event = dispatchOn(document.body, { key: "Escape" }, host);
    expect(event.defaultPrevented).toBe(true);
    expect(host.handleCancelTextEdit).toHaveBeenCalledTimes(1);
    expect(host.onToolChange).not.toHaveBeenCalled();
    host.editingShapeId = null;

    event = dispatchOn(document.body, { key: "Escape" }, host);
    expect(event.defaultPrevented).toBe(true);
    expect(host.onToolChange).toHaveBeenCalledWith("select");
    expect(host.closeRoadmap).not.toHaveBeenCalled();
    host.activeTool = "select";

    event = dispatchOn(document.body, { key: "Escape" }, host);
    expect(event.defaultPrevented).toBe(true);
    expect(host.closeRoadmap).toHaveBeenCalledTimes(1);
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();
    host.roadmapOpen = false;

    event = dispatchOn(document.body, { key: "Escape" }, host);
    expect(event.defaultPrevented).toBe(true);
    expect(host.setSelectedShapeId).toHaveBeenCalledWith(null);
  });

  it("0043-A8: cancels an active pointer drag with maximum precedence, above text edit, creation tool, and deselection", () => {
    const cancelPointerDrag = vi.fn(() => true);
    const host = makeHost({
      editingShapeId: 1,
      activeTool: "box",
      roadmapOpen: true,
      selectedShapeId: 7,
      cancelPointerDrag,
    });

    const event = dispatchOn(document.body, { key: "Escape" }, host);
    expect(event.defaultPrevented).toBe(true);
    expect(cancelPointerDrag).toHaveBeenCalledTimes(1);
    expect(host.handleCancelTextEdit).not.toHaveBeenCalled();
    expect(host.onToolChange).not.toHaveBeenCalled();
    expect(host.closeRoadmap).not.toHaveBeenCalled();
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();
  });

  it("0043-A8: without an active drag, Escape keeps the existing precedence cascade", () => {
    const cancelPointerDrag = vi.fn(() => false);
    const host = makeHost({ selectedShapeId: 7, cancelPointerDrag });
    const event = dispatchOn(document.body, { key: "Escape" }, host);
    expect(event.defaultPrevented).toBe(true);
    expect(cancelPointerDrag).toHaveBeenCalledTimes(1);
    expect(host.setSelectedShapeId).toHaveBeenCalledWith(null);
  });
});

describe("history and canvas shortcut guards", () => {
  it("accepts Ctrl+Y for redo but not Cmd+Y or Alt-modified combinations", () => {
    const host = makeHost();
    const ctrlY = dispatchOn(document.body, { key: "y", ctrlKey: true }, host);
    expect(ctrlY.defaultPrevented).toBe(true);
    expect(host.handleHistoryStep).toHaveBeenLastCalledWith("redo");

    const cmdY = dispatchOn(document.body, { key: "y", metaKey: true }, host);
    expect(cmdY.defaultPrevented).toBe(false);
    const altY = dispatchOn(document.body, { key: "y", ctrlKey: true, altKey: true }, host);
    expect(altY.defaultPrevented).toBe(false);
    expect(host.handleHistoryStep).toHaveBeenCalledTimes(1);
  });

  it("accepts Ctrl+Z for undo and Ctrl+Shift+Z for redo", () => {
    const host = makeHost();
    dispatchOn(document.body, { key: "z", ctrlKey: true }, host);
    expect(host.handleHistoryStep).toHaveBeenLastCalledWith("undo");
    dispatchOn(document.body, { key: "z", ctrlKey: true, shiftKey: true }, host);
    expect(host.handleHistoryStep).toHaveBeenLastCalledWith("redo");
  });

  it("blocks canvas shortcuts when focus is inside the roadmap drawer or on mobile", () => {
    const drawer = document.createElement("div");
    drawer.id = "roadmap-drawer";
    const child = document.createElement("span");
    drawer.appendChild(child);
    document.body.appendChild(drawer);

    const host = makeHost({ selectedShapeId: 1 });
    const blocked = dispatchOn(child, { key: "ArrowUp" }, host);
    expect(blocked.defaultPrevented).toBe(false);
    expect(host.handleMoveShape).not.toHaveBeenCalled();

    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true }) as MediaQueryList),
    );
    const mobileHost = makeHost({ selectedShapeId: 1, roadmapOpen: true });
    const mobile = dispatchOn(document.body, { key: "Delete" }, mobileHost);
    expect(mobile.defaultPrevented).toBe(false);
    expect(mobileHost.handleDeleteShape).not.toHaveBeenCalled();
  });

  it("0045-A1 0045-A9: activates B/L/C tool shortcuts only when unlocked with an active session", () => {
    for (const [key, tool] of [
      ["b", "box"],
      ["l", "line"],
      ["c", "connector"],
    ] as const) {
      const host = makeHost();
      const event = dispatchOn(document.body, { key }, host);
      expect(host.onToolChange).toHaveBeenCalledWith(tool);
      expect(event.defaultPrevented).toBe(true);

      const lockedHost = makeHost({ runUserMutation: vi.fn(() => false), hasActiveSession: true });
      const lockedEvent = dispatchOn(document.body, { key }, lockedHost);
      expect(lockedHost.onToolChange).not.toHaveBeenCalled();
      expect(lockedEvent.defaultPrevented).toBe(false);

      const noSessionHost = makeHost({
        runUserMutation: vi.fn(() => true),
        hasActiveSession: false,
      });
      const noSessionEvent = dispatchOn(document.body, { key }, noSessionHost);
      expect(noSessionHost.onToolChange).not.toHaveBeenCalled();
      expect(noSessionEvent.defaultPrevented).toBe(false);

      const bothBlockedHost = makeHost({
        runUserMutation: vi.fn(() => false),
        hasActiveSession: false,
      });
      const bothBlockedEvent = dispatchOn(document.body, { key }, bothBlockedHost);
      expect(bothBlockedHost.onToolChange).not.toHaveBeenCalled();
      expect(bothBlockedEvent.defaultPrevented).toBe(false);
    }
  });

  it("ignores composing and already-prevented keydown events", () => {
    const host = makeHost({ selectedShapeId: 1 });
    dispatchOn(document.body, { key: "ArrowUp", isComposing: true }, host);
    const prevented = new KeyboardEvent("keydown", { key: "ArrowUp", cancelable: true });
    prevented.preventDefault();
    dispatchGlobalKeyDown(prevented, host);
    expect(host.handleMoveShape).not.toHaveBeenCalled();
  });
});
