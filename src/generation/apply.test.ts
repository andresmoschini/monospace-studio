import { describe, expect, it } from "vitest";
import type { Description } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import { importCandidate, replaceWithCandidate } from "./apply.ts";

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

  it("0013-A4: importCandidate handles an empty candidate returning null and frees it once", () => {
    const active = new FakeSession({ onPerform: () => ({ kind: "noop" }) });
    const candidate = new FakeSession({ description: { next_id: 1, shapes: [] } });

    const result = importCandidate(active, candidate);

    expect(result).toEqual({ kind: "noop" });
    expect(active.commands).toEqual([{ kind: "import", diagram: { next_id: 1, shapes: [] } }]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A1: replaceWithCandidate performs clear then import and frees the candidate once", () => {
    const active = new FakeSession({
      onPerform: (command) =>
        command.kind === "clear" || command.kind === "import"
          ? { kind: "applied", affected: "whole" }
          : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    const result = replaceWithCandidate(active, candidate);

    expect(result).toEqual({ kind: "applied", affected: "whole" });
    expect(active.commands).toEqual([{ kind: "clear" }, { kind: "import", diagram: CANDIDATE }]);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A3: replaceWithCandidate on an empty canvas leaves only the import step", () => {
    const active = new FakeSession({
      onPerform: (command) =>
        command.kind === "import" ? { kind: "applied", affected: "whole" } : { kind: "noop" },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    const result = replaceWithCandidate(active, candidate);

    expect(result).toEqual({ kind: "applied", affected: "whole" });
    expect(active.commands[0]).toEqual({ kind: "clear" });
    expect(active.commands[1]).toEqual({ kind: "import", diagram: CANDIDATE });
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A8: replaceWithCandidate undoes the clear and frees the candidate when import throws", () => {
    const active = new FakeSession({
      onPerform: (command) => {
        if (command.kind === "import") {
          throw new Error("import refused for test");
        }
        return { kind: "applied", affected: "whole" };
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    expect(() => replaceWithCandidate(active, candidate)).toThrow("import refused for test");
    expect(active.undoCalls).toBe(1);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A8: an empty canvas clear answering null is not undone when import throws", () => {
    const active = new FakeSession({
      onPerform: (command) => {
        if (command.kind === "import") {
          throw new Error("import refused for test");
        }
        return { kind: "noop" };
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    expect(() => replaceWithCandidate(active, candidate)).toThrow("import refused for test");
    expect(active.undoCalls).toBe(0);
    expect(candidate.freeCount).toBe(1);
  });

  it("0013-A8: a throwing rollback surfaces the rollback error and still frees the candidate", () => {
    const active = new FakeSession({
      onPerform: (command) => {
        if (command.kind === "import") {
          throw new Error("import refused for test");
        }
        return { kind: "applied", affected: "whole" };
      },
      onUndo: () => {
        throw new Error("undo refused for test");
      },
    });
    const candidate = new FakeSession({ description: CANDIDATE });

    expect(() => replaceWithCandidate(active, candidate)).toThrow("undo refused for test");
    expect(active.undoCalls).toBe(1);
    expect(candidate.freeCount).toBe(1);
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
