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
} {
  const gate = vi.fn(() => true);
  const settle = vi.fn(() => true);
  const showError = vi.fn();
  const snapBack = vi.fn();
  return {
    runtime: {
      runUserMutation: gate,
      getSession: () => session,
      settleRecordedStep: settle,
      showError,
      snapBack,
      ...overrides,
    },
    gate,
    settle,
    showError,
    snapBack,
  };
}

describe("connector command dispatcher (spec 0033 / 0041)", () => {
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

  it("0033-A5: noop command return is a silent no-op that snaps back without settlement", () => {
    const fake = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const { runtime, settle, showError, snapBack } = makeRuntime(fake);

    expect(runConnectorCommand(runtime, { kind: "invertTerminals", id: 4 })).toBe(false);
    expect(settle).not.toHaveBeenCalled();
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).toHaveBeenCalledTimes(1);
  });

  it("0033-A5 0041-A5: thrown command error shows an alert and snaps back without settling", () => {
    const fake = new FakeSession({
      onPerform: () => {
        throw new Error("terminal refused");
      },
    });
    const { runtime, settle, showError, snapBack } = makeRuntime(fake);

    expect(runConnectorCommand(runtime, { kind: "invertTerminals", id: 4 })).toBe(false);
    expect(showError).toHaveBeenCalledWith(new Error("terminal refused"));
    expect(settle).not.toHaveBeenCalled();
    expect(snapBack).toHaveBeenCalledTimes(1);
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

  it("0033-A2 0041-A7: anchor change dispatches a single relaxed hang and propagates settleRecordedStep boolean", () => {
    const fake = new FakeSession({ onPerform: () => ({ kind: "applied", affected: 4 }) });
    const { runtime, gate, settle, showError, snapBack } = makeRuntime(fake);

    expect(runConnectorAnchorChange(runtime, 4, "from", 2, "left")).toBe(true);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(fake.commands).toEqual([
      { kind: "hang", id: 4, end: "from", target: 2, anchor: "left" },
    ]);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(fake, 4, "keep");
    expect(showError).not.toHaveBeenCalled();
    expect(snapBack).not.toHaveBeenCalled();

    const failingSettle = makeRuntime(fake, { settleRecordedStep: () => false });
    expect(runConnectorAnchorChange(failingSettle.runtime, 4, "from", 2, "left")).toBe(false);
  });

  it("0033-A5 0041-A7: noop, invalid, or throwing hang leaves history untouched without manual undo", () => {
    const noopFake = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const noopRuntime = makeRuntime(noopFake);
    expect(runConnectorAnchorChange(noopRuntime.runtime, 4, "to", 2, "top")).toBe(false);
    expect(noopFake.commands).toEqual([
      { kind: "hang", id: 4, end: "to", target: 2, anchor: "top" },
    ]);
    expect(noopFake.undoCalls).toBe(0);
    expect(noopRuntime.snapBack).toHaveBeenCalledTimes(1);
    expect(noopRuntime.settle).not.toHaveBeenCalled();
    expect(noopRuntime.showError).not.toHaveBeenCalled();

    const invalidFake = new FakeSession({
      onPerform: () => ({ kind: "invalid", reason: "invalid target shape 2" }),
    });
    const invalidRuntime = makeRuntime(invalidFake);
    expect(runConnectorAnchorChange(invalidRuntime.runtime, 4, "to", 2, "top")).toBe(false);
    expect(invalidFake.undoCalls).toBe(0);
    expect(invalidRuntime.showError).toHaveBeenCalledWith("invalid target shape 2");
    expect(invalidRuntime.snapBack).toHaveBeenCalledTimes(1);
    expect(invalidRuntime.settle).not.toHaveBeenCalled();

    const throwingFake = new FakeSession({
      onPerform: () => {
        throw new Error("hang failed");
      },
    });
    const throwingRuntime = makeRuntime(throwingFake);
    expect(runConnectorAnchorChange(throwingRuntime.runtime, 4, "to", 2, "top")).toBe(false);
    expect(throwingFake.undoCalls).toBe(0);
    expect(throwingRuntime.showError).toHaveBeenCalledWith(new Error("hang failed"));
    expect(throwingRuntime.settle).not.toHaveBeenCalled();
    expect(throwingRuntime.snapBack).toHaveBeenCalledTimes(1);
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
