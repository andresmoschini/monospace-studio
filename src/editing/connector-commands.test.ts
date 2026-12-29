import { describe, expect, it, vi } from "vitest";
import type { Command, DiagramSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import {
  runConnectorAnchorChange,
  runConnectorCommand,
  type ConnectorCommandRuntime,
} from "./connector-commands.ts";

function makeRuntime(
  session: DiagramSession,
  overrides: Partial<ConnectorCommandRuntime> = {},
): {
  runtime: ConnectorCommandRuntime;
  gate: ReturnType<typeof vi.fn>;
  settle: ReturnType<typeof vi.fn>;
  showError: ReturnType<typeof vi.fn>;
  snapBack: ReturnType<typeof vi.fn>;
  resyncSession: ReturnType<typeof vi.fn>;
} {
  const gate = vi.fn(() => true);
  const settle = vi.fn(() => true);
  const showError = vi.fn();
  const snapBack = vi.fn();
  const resyncSession = vi.fn();
  return {
    runtime: {
      runUserMutation: gate,
      getSession: () => session,
      settleRecordedStep: settle,
      showError,
      snapBack,
      resyncSession,
      ...overrides,
    },
    gate,
    settle,
    showError,
    snapBack,
    resyncSession,
  };
}

describe("connector command dispatcher (spec 0033 prep)", () => {
  it("0033-A5: single command routes through the 0029 gate and settles with keep", () => {
    const command: Command = {
      kind: "setEndpointLeaving",
      id: 4,
      end: "from",
      leaving: "up",
    };
    const fake = new FakeSession({ onPerform: () => ({ kind: "applied", affected: 4 }) });
    const { runtime, gate, settle, showError, snapBack } = makeRuntime(fake);

    expect(runConnectorCommand(runtime, command)).toBe(true);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(fake.commands).toEqual([command]);
    expect(settle).toHaveBeenCalledWith(fake, 4, "keep");
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();
  });

  it("0033-A5: null command return is a silent no-op that snaps back without settlement", () => {
    const fake = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const { runtime, settle, showError, snapBack } = makeRuntime(fake);

    expect(runConnectorCommand(runtime, { kind: "invertTerminals", id: 4 })).toBe(false);
    expect(settle).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).toHaveBeenCalledTimes(1);
  });

  it("0033-A5: thrown command error shows an alert without settling or snapping back", () => {
    const fake = new FakeSession({
      onPerform: () => {
        throw new Error("terminal refused");
      },
    });
    const { runtime, settle, showError, snapBack } = makeRuntime(fake);

    expect(runConnectorCommand(runtime, { kind: "invertTerminals", id: 4 })).toBe(false);
    expect(showError).toHaveBeenCalledWith(new Error("terminal refused"));
    expect(settle).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();
  });

  it("0033-A5: disabled mutation gate runs no command and has no side effects", () => {
    const fake = new FakeSession({ onPerform: () => ({ kind: "applied", affected: 4 }) });
    const { runtime, settle, showError, snapBack } = makeRuntime(fake, {
      runUserMutation: () => false,
    });

    expect(runConnectorCommand(runtime, { kind: "invertTerminals", id: 4 })).toBe(false);
    expect(runConnectorAnchorChange(runtime, 4, "from", 2, "left")).toBe(false);
    expect(fake.commands).toEqual([]);
    expect(settle).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();
  });

  it("0033-A2: anchor change dispatches detach then hang to the same target and settles once", () => {
    const fake = new FakeSession({ onPerform: () => ({ kind: "applied", affected: 4 }) });
    const { runtime, gate, settle, showError, snapBack, resyncSession } = makeRuntime(fake);

    expect(runConnectorAnchorChange(runtime, 4, "from", 2, "left")).toBe(true);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(fake.commands).toEqual([
      { kind: "detachEndpoint", id: 4, end: "from" },
      { kind: "hang", id: 4, end: "from", target: 2, anchor: "left" },
    ]);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(fake, 4, "keep");
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();
    expect(resyncSession).not.toHaveBeenCalled();
  });

  it("0033-A5: null hang attempts undo, resyncs without clearing state, and stays silent", () => {
    const fake = new FakeSession({
      onPerform: (command) =>
        command.kind === "detachEndpoint" ? { kind: "applied", affected: 4 } : { kind: "noop" },
    });
    const { runtime, settle, showError, snapBack, resyncSession } = makeRuntime(fake);

    expect(runConnectorAnchorChange(runtime, 4, "to", 2, "top")).toBe(false);
    expect(fake.commands).toHaveLength(2);
    expect(fake.undoCalls).toBe(1);
    expect(resyncSession).toHaveBeenCalledWith(fake);
    expect(settle).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();
  });

  it("0033-A5: throwing hang attempts undo, resyncs and shows the original error", () => {
    const fake = new FakeSession({
      onPerform: (command) => {
        if (command.kind === "detachEndpoint") {
          return { kind: "applied", affected: 4 };
        }
        throw new Error("hang failed");
      },
    });
    const { runtime, settle, showError, snapBack, resyncSession } = makeRuntime(fake);

    expect(runConnectorAnchorChange(runtime, 4, "to", 2, "top")).toBe(false);
    expect(fake.undoCalls).toBe(1);
    expect(resyncSession).toHaveBeenCalledWith(fake);
    expect(showError).toHaveBeenCalledWith(new Error("hang failed"));
    expect(settle).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();
  });

  it("0033-A5: throwing rollback shows the rollback error and still resyncs actual state", () => {
    const fake = new FakeSession({
      onPerform: (command) => {
        if (command.kind === "detachEndpoint") {
          return { kind: "applied", affected: 4 };
        }
        throw new Error("hang failed");
      },
      onUndo: () => {
        throw new Error("undo failed");
      },
    });
    const { runtime, settle, showError, resyncSession } = makeRuntime(fake);

    expect(runConnectorAnchorChange(runtime, 4, "to", 2, "top")).toBe(false);
    expect(fake.undoCalls).toBe(1);
    expect(resyncSession).toHaveBeenCalledWith(fake);
    expect(showError).toHaveBeenCalledWith(new Error("undo failed"));
    expect(settle).not.toHaveBeenCalled();
  });

  it("0033-A5: null detach is a silent no-op without hang or undo", () => {
    const fake = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const { runtime, settle, showError, snapBack, resyncSession } = makeRuntime(fake);

    expect(runConnectorAnchorChange(runtime, 4, "from", 2, "left")).toBe(false);
    expect(fake.commands).toEqual([{ kind: "detachEndpoint", id: 4, end: "from" }]);
    expect(fake.undoCalls).toBe(0);
    expect(snapBack).toHaveBeenCalledTimes(1);
    expect(resyncSession).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
  });

  it("0041-A5: invalid runConnectorCommand surfaces reason and snaps back without settling", () => {
    const fake = new FakeSession({
      onPerform: () => ({ kind: "invalid", reason: "endpoint is already a reference" }),
    });
    const { runtime, settle, showError, snapBack } = makeRuntime(fake);

    expect(
      runConnectorCommand(runtime, {
        kind: "setEndpointLeaving",
        id: 4,
        end: "from",
        leaving: "up",
      }),
    ).toBe(false);
    expect(showError).toHaveBeenCalledWith("endpoint is already a reference");
    expect(snapBack).toHaveBeenCalledTimes(1);
    expect(settle).not.toHaveBeenCalled();
  });
});
