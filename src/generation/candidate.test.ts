import { describe, expect, it } from "vitest";
import { normalizeNextId, stripNullFields } from "./candidate.ts";

describe("generation candidate cleanup", () => {
  it("0011-A1 0006-A11: normalizes next_id deterministically from the largest positive integer id", () => {
    const stale = { next_id: 1, shapes: [{ kind: "box", id: 5 }] };
    expect((normalizeNextId(stale) as { next_id: number }).next_id).toBe(6);

    expect((normalizeNextId({ next_id: 9, shapes: [] }) as { next_id: number }).next_id).toBe(1);

    const noPositive = { next_id: 9, shapes: [{ id: 0 }, { id: -2 }, { kind: "box" }] };
    expect((normalizeNextId(noPositive) as { next_id: number }).next_id).toBe(1);

    const atU16Max = { next_id: 1, shapes: [{ kind: "box", id: 65_535 }] };
    expect(normalizeNextId(atU16Max)).toBe(atU16Max);

    expect(normalizeNextId("not a description")).toBe("not a description");
  });

  it("0006-A1: stripNullFields removes null-valued properties and keeps everything else", () => {
    const untouched = { next_id: 2, shapes: [{ kind: "box", id: 1, text: "Login" }] };
    expect(stripNullFields(untouched)).toBe(untouched);

    const stripped = stripNullFields({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          fill: null,
          text: "Login",
        },
        {
          kind: "connector",
          id: 2,
          from: { at: { kind: "reference", shape: 1, offset: { dx: 0, dy: null }, out: null } },
        },
      ],
    });

    expect(stripped).toEqual({
      next_id: 2,
      shapes: [
        { kind: "box", id: 1, text: "Login" },
        {
          kind: "connector",
          id: 2,
          from: { at: { kind: "reference", shape: 1, offset: { dx: 0 } } },
        },
      ],
    });
  });
});
