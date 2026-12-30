import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSession } from "../test/support/fake-session.ts";
import type { DiagramSession } from "../session/diagram-session.ts";
import { useShapeEditing } from "./use-shape-editing.ts";
import type { ShapeEditingOptions } from "./use-shape-editing.ts";

function setup(session: DiagramSession, overrides: Partial<ShapeEditingOptions> = {}) {
  const showSessionActionError = vi.fn();
  const snapBack = vi.fn();
  const options: ShapeEditingOptions = {
    runUserMutation: vi.fn(() => true),
    getSession: () => session,
    getOutcome: () => ({ owners: [], window: null }),
    renderCurrentWindow: vi.fn(() => true),
    ensureBoundsVisible: vi.fn(),
    centerOnFootprint: vi.fn(),
    snapBack,
    showSessionActionError,
    clearStarterReplacePending: vi.fn(),
    cancelCreationTool: vi.fn(),
    getBridge: () => null,
    ...overrides,
  };
  const { result } = renderHook(() => useShapeEditing(options));
  act(() => {
    result.current.setSelectedShapeId(7);
  });
  return { result, showSessionActionError, snapBack };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useShapeEditing stroke handling (spec 0041)", () => {
  it("0041-A5: noop stroke snaps back silently", () => {
    const session = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const { result, showSessionActionError, snapBack } = setup(session);

    act(() => {
      result.current.handleStrokeChange("dashed");
    });

    expect(snapBack).toHaveBeenCalledTimes(1);
    expect(showSessionActionError).not.toHaveBeenCalled();
  });

  it("0041-A5: invalid stroke shows the reason and snaps back", () => {
    const session = new FakeSession({
      onPerform: () => ({ kind: "invalid", reason: "invalid stroke color" }),
    });
    const { result, showSessionActionError, snapBack } = setup(session);

    act(() => {
      result.current.handleStrokeChange("bogus");
    });

    expect(showSessionActionError).toHaveBeenCalledTimes(1);
    expect(showSessionActionError).toHaveBeenCalledWith("invalid stroke color");
    expect(snapBack).toHaveBeenCalledTimes(1);
  });

  it("0041-A5: thrown stroke error shows the error and snaps back", () => {
    const error = new Error("stroke failed");
    const session = new FakeSession({
      onPerform: () => {
        throw error;
      },
    });
    const { result, showSessionActionError, snapBack } = setup(session);

    act(() => {
      result.current.handleStrokeChange("dashed");
    });

    expect(showSessionActionError).toHaveBeenCalledTimes(1);
    expect(showSessionActionError).toHaveBeenCalledWith(error);
    expect(snapBack).toHaveBeenCalledTimes(1);
  });

  it("0045-A8 0045-A9: handleCreateCenteredShape returns false without mutating when mutations are locked", () => {
    const performSpy = vi.fn();
    const session = new FakeSession({
      onPerform: () => {
        performSpy();
        return { kind: "applied", affected: 1 };
      },
    });
    const { result } = setup(session, { runUserMutation: vi.fn(() => false) });

    let created = true;
    act(() => {
      created = result.current.handleCreateCenteredShape("box");
    });

    expect(created).toBe(false);
    expect(performSpy).not.toHaveBeenCalled();
  });
});
