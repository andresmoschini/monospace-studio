import { describe, expect, it } from "vitest";
import type { Description } from "../session/diagram-session.ts";
import { openWasmSession } from "../session/wasm-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import { importCandidate, replaceWithCandidate } from "./apply.ts";

const EXISTING: Description = {
  next_id: 2,
  shapes: [
    {
      kind: "box",
      id: 1,
      at: { x: 0, y: 0 },
      size: { width: 12, height: 3 },
      stroke: "light",
      text: "Hello",
    },
  ],
};

const CANDIDATE: Description = {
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
};

describe("apply candidate helpers", () => {
  it("0013-A4: importCandidate imports the candidate description once and frees the candidate once", () => {
    const active = new FakeSession({
      onPerform: (command) =>
        command.kind === "import" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    const result = importCandidate(active, candidate);

    expect(result).toEqual({ kind: "applied", affected: "whole" });
    expect(active.commands).toEqual([{ kind: "import", diagram: CANDIDATE }]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A4: importCandidate handles an empty candidate returning noop and frees it once", () => {
    const active = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const candidate = new FakeSession({ description: { next_id: 1, shapes: [] } });

    const result = importCandidate(active, candidate);

    expect(result).toEqual({ kind: "noop" });
    expect(active.commands).toEqual([{ kind: "import", diagram: { next_id: 1, shapes: [] } }]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A1 0041-A6: replaceWithCandidate performs atomic batch([clear, import]) and frees the candidate once", () => {
    const active = new FakeSession({
      onPerform: (command) =>
        command.kind === "batch" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    const result = replaceWithCandidate(active, candidate);

    expect(result).toEqual({ kind: "applied", affected: "whole" });
    expect(active.commands).toEqual([
      { kind: "batch", commands: [{ kind: "clear" }, { kind: "import", diagram: CANDIDATE }] },
    ]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A3 0041-A6: replaceWithCandidate records one atomic Undo/Redo step on a real WASM session", () => {
    const active = openWasmSession(EXISTING);
    const candidate = openWasmSession(CANDIDATE);
    try {
      const result = replaceWithCandidate(active, candidate);
      expect(result).toEqual({ kind: "applied", affected: "whole" });
      expect(active.describe().shapes[0]).toMatchObject({ text: "Login" });
      expect(active.canUndo()).toBe(true);
      expect(active.canRedo()).toBe(false);

      expect(active.undo()).toBe("whole");
      expect(active.describe().shapes[0]).toMatchObject({ text: "Hello" });
      expect(active.canUndo()).toBe(false);
      expect(active.canRedo()).toBe(true);

      expect(active.redo()).toBe("whole");
      expect(active.describe().shapes[0]).toMatchObject({ text: "Login" });
      expect(active.canUndo()).toBe(true);
      expect(active.canRedo()).toBe(false);
    } finally {
      active.free();
    }
  });

  it("0013-A8 0041-A6: replaceWithCandidate leaves the prior diagram untouched and frees candidate when batch returns invalid or throws", () => {
    const invalidActive = new FakeSession({
      onPerform: () => ({ kind: "invalid", reason: "batch step failed" }),
    });
    const firstCandidate = new FakeSession({ description: CANDIDATE });
    expect(replaceWithCandidate(invalidActive, firstCandidate)).toEqual({
      kind: "invalid",
      reason: "batch step failed",
    });
    expect(invalidActive.undoCalls).toBe(0);
    expect(firstCandidate.freeCount).toBe(1);

    const throwingActive = new FakeSession({
      onPerform: () => {
        throw new Error("batch refused for test");
      },
    });
    const secondCandidate = new FakeSession({ description: CANDIDATE });
    expect(() => replaceWithCandidate(throwingActive, secondCandidate)).toThrow(
      "batch refused for test",
    );
    expect(throwingActive.undoCalls).toBe(0);
    expect(secondCandidate.freeCount).toBe(1);
  });

  it("0013-A4: importCandidate frees the candidate once when import throws", () => {
    const active = new FakeSession({
      onPerform: () => {
        throw new Error("import refused for test");
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    expect(() => importCandidate(active, candidate)).toThrow("import refused for test");
    expect(candidate.freeCount).toBe(1);
  });
});
