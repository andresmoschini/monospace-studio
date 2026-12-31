import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchGlobalKeyDown } from "./shortcut-dispatch.ts";
import type { ShortcutHost } from "./shortcut-dispatch.ts";

function makeHost(overrides: Partial<ShortcutHost> = {}): ShortcutHost {
  return {
    editingShapeId: null,
    handleCancelTextEdit: vi.fn(),
    aiModalOpen: false,
    handleCancelAiModal: vi.fn(),
    cancelPointerDrag: vi.fn(() => false),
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
    shapesById: new Map(),
    handleDuplicate: vi.fn(),
    handleSwapEnds: vi.fn(),
    workspaceActions: {
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      resetZoom: vi.fn(),
      centerView: vi.fn(),
      toggleGrid: vi.fn(),
      openAi: vi.fn(),
      copyMarkdown: vi.fn(),
    },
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
  it("0046-A3 0050-A9: consumes one Escape level per press, following the current mobile and desktop order", () => {
    const matchMedia = vi.fn(() => ({ matches: true }));
    vi.stubGlobal("matchMedia", matchMedia);
    const cancelPointerDrag = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const host = makeHost({
      aiModalOpen: true,
      activeTool: "box",
      roadmapOpen: true,
      selectedShapeId: 7,
      cancelPointerDrag,
    });
    const pressEscape = (): boolean =>
      dispatchOn(document.body, { key: "Escape" }, host).defaultPrevented;

    expect(pressEscape()).toBe(true);
    expect(cancelPointerDrag).toHaveBeenCalledTimes(1);
    expect(host.handleCancelAiModal).not.toHaveBeenCalled();
    expect(host.handleCancelTextEdit).not.toHaveBeenCalled();
    expect(host.closeRoadmap).not.toHaveBeenCalled();
    expect(host.onToolChange).not.toHaveBeenCalled();
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();

    dispatchOn(document.body, { key: "Escape", repeat: true }, host);
    expect(cancelPointerDrag).toHaveBeenCalledTimes(1);
    expect(host.handleCancelAiModal).not.toHaveBeenCalled();

    expect(pressEscape()).toBe(true);
    expect(host.handleCancelAiModal).toHaveBeenCalledTimes(1);
    expect(host.closeRoadmap).not.toHaveBeenCalled();
    expect(host.onToolChange).not.toHaveBeenCalled();
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();
    host.aiModalOpen = false;
    host.editingShapeId = 7;

    expect(pressEscape()).toBe(true);
    expect(host.handleCancelTextEdit).toHaveBeenCalledTimes(1);
    expect(host.closeRoadmap).not.toHaveBeenCalled();
    expect(host.onToolChange).not.toHaveBeenCalled();
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();
    host.editingShapeId = null;

    expect(pressEscape()).toBe(true);
    expect(host.closeRoadmap).toHaveBeenCalledTimes(1);
    expect(host.onToolChange).not.toHaveBeenCalled();
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();

    // An open desktop drawer yields to both the creation tool and the selection.
    matchMedia.mockReturnValue({ matches: false });
    expect(pressEscape()).toBe(true);
    expect(host.onToolChange).toHaveBeenCalledExactlyOnceWith("select");
    expect(host.setSelectedShapeId).not.toHaveBeenCalled();
    expect(host.closeRoadmap).toHaveBeenCalledTimes(1);
    host.activeTool = "select";

    expect(pressEscape()).toBe(true);
    expect(host.setSelectedShapeId).toHaveBeenCalledExactlyOnceWith(null);
    expect(host.closeRoadmap).toHaveBeenCalledTimes(1);
    host.selectedShapeId = null;

    expect(pressEscape()).toBe(true);
    expect(host.closeRoadmap).toHaveBeenCalledTimes(2);
    host.roadmapOpen = false;
    expect(pressEscape()).toBe(false);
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
  it.each([{ ctrlKey: true }, { metaKey: true }])(
    "0050-A8: reserves browser-conflicting shortcuts only in the supported scope (%j)",
    (modifier) => {
      const host = makeHost();
      const keys = [
        { key: "D", ...modifier },
        { key: "J", ...modifier },
        { key: "M", shiftKey: true, ...modifier },
      ];
      const input = document.createElement("input");
      document.body.appendChild(input);
      for (const key of keys) {
        expect(dispatchOn(input, key, host).defaultPrevented).toBe(false);
        expect(dispatchOn(document.body, key, host).defaultPrevented).toBe(true);
      }
      expect(dispatchOn(document.body, { key: "/" }, host).defaultPrevented).toBe(false);
      expect(
        dispatchOn(document.body, { key: "C", ctrlKey: true, shiftKey: true }, host)
          .defaultPrevented,
      ).toBe(false);
      expect(host.handleDuplicate).toHaveBeenCalledTimes(1);
      expect(host.workspaceActions.openAi).toHaveBeenCalledTimes(1);
      expect(host.workspaceActions.copyMarkdown).toHaveBeenCalledTimes(1);
    },
  );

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

  it("0050-A8: honors undo and redo availability asymmetrically", () => {
    const onlyRedo = makeHost({ canUndo: false, canRedo: true });
    const blockedUndo = dispatchOn(document.body, { key: "z", ctrlKey: true }, onlyRedo);
    expect(blockedUndo.defaultPrevented).toBe(false);
    expect(onlyRedo.handleHistoryStep).not.toHaveBeenCalled();
    const redoFromShift = dispatchOn(
      document.body,
      { key: "z", ctrlKey: true, shiftKey: true },
      onlyRedo,
    );
    expect(redoFromShift.defaultPrevented).toBe(true);
    expect(onlyRedo.handleHistoryStep).toHaveBeenLastCalledWith("redo");
    const redoFromY = dispatchOn(document.body, { key: "y", ctrlKey: true }, onlyRedo);
    expect(redoFromY.defaultPrevented).toBe(true);
    expect(onlyRedo.handleHistoryStep).toHaveBeenLastCalledWith("redo");

    const onlyUndo = makeHost({ canUndo: true, canRedo: false });
    const blockedRedoZ = dispatchOn(
      document.body,
      { key: "z", ctrlKey: true, shiftKey: true },
      onlyUndo,
    );
    expect(blockedRedoZ.defaultPrevented).toBe(false);
    const blockedRedoY = dispatchOn(document.body, { key: "y", ctrlKey: true }, onlyUndo);
    expect(blockedRedoY.defaultPrevented).toBe(false);
    expect(onlyUndo.handleHistoryStep).not.toHaveBeenCalled();
    const undo = dispatchOn(document.body, { key: "z", ctrlKey: true }, onlyUndo);
    expect(undo.defaultPrevented).toBe(true);
    expect(onlyUndo.handleHistoryStep).toHaveBeenCalledExactlyOnceWith("undo");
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
