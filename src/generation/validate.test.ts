import { describe, expect, it } from "vitest";
import type { OpenSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import type { FakeSessionOptions } from "../test/support/fake-session.ts";
import {
  duplicateCandidate,
  nullableCandidate,
  validCandidate,
} from "../test/support/generation-fixtures.ts";
import { validateCandidate, validationProofRect } from "./validate.ts";

function fakeHarness(options: FakeSessionOptions = {}): {
  created: FakeSession[];
  openSession: OpenSession;
} {
  const created: FakeSession[] = [];
  const openSession: OpenSession = (description) => {
    const session = new FakeSession({
      ...options,
      description: options.description ?? description,
    });
    created.push(session);
    return session;
  };
  return { created, openSession };
}

describe("generation validation", () => {
  it("0011-A2 0011-A3 0006-A1 0009-A10: validates a candidate and returns the picture rendered over its tight footprint", () => {
    const { created, openSession } = fakeHarness({
      footprint: { min: { x: 0, y: 0 }, max: { x: 15, y: 2 } },
      renderText: () => "Login\n",
    });
    const result = validateCandidate(validCandidate(), openSession);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.picture.text).toContain("Login");
      expect(result.session.footprint()).toEqual({ min: { x: 0, y: 0 }, max: { x: 15, y: 2 } });
      expect(created[0]?.freeCount).toBe(0);
      result.session.free();
    }
  });

  it("0006-A1: accepts a candidate whose shapes fall outside the current window", () => {
    const outside = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 200, y: 100 },
          size: { width: 10, height: 3 },
          stroke: "light",
          text: "Far away",
        },
      ],
    });

    const { created, openSession } = fakeHarness({
      footprint: { min: { x: 200, y: 100 }, max: { x: 209, y: 102 } },
      renderText: () => "Far away\n",
    });
    const result = validateCandidate(outside, openSession);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.picture.text).toContain("Far away");
      expect(created[0]?.freeCount).toBe(0);
      result.session.free();
    }
  });

  it("0006-A1: accepts an empty candidate with a null footprint", () => {
    const { created, openSession } = fakeHarness({ footprint: null });
    const result = validateCandidate(JSON.stringify({ next_id: 1, shapes: [] }), openSession);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.footprint()).toBeNull();
      expect(typeof result.picture.text).toBe("string");
      expect(created[0]?.freeCount).toBe(0);
      result.session.free();
    }
  });

  it("0006-A7: bounds the validation proof render over a large footprint", () => {
    // A span wider than WindowRect accepts is refused before rendering.
    const tooWide = validationProofRect({ min: { x: 0, y: 0 }, max: { x: 65_535, y: 0 } });
    expect(tooWide).toEqual({
      ok: false,
      error: "Candidate footprint spans more than 65535 cells on an axis",
    });

    // A huge but valid line footprint (32768 cells wide) is accepted quickly through a bounded
    // sub-rect of its tight box instead of allocating the entire footprint.
    const longLine = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "line",
          id: 1,
          at: { x: 0, y: 0 },
          len: 32_767,
          orientation: "horizontal",
          stroke: "light",
        },
      ],
    });
    const { created, openSession } = fakeHarness({
      footprint: { min: { x: 0, y: 0 }, max: { x: 32_767, y: 0 } },
    });
    const result = validateCandidate(longLine, openSession);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.picture.text.length).toBeLessThanOrEqual(4097);
      expect(created[0]?.freeCount).toBe(0);
      result.session.free();
    }
  });

  it("0006-A7: fast-refuses a candidate with huge coordinates before rendering", () => {
    const huge = JSON.stringify({
      next_id: 2,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 60_000, y: 60_000 },
          size: { width: 5000, height: 5000 },
          stroke: "light",
        },
      ],
    });

    const { created, openSession } = fakeHarness({
      footprint: { min: { x: 60_000, y: 60_000 }, max: { x: 64_999, y: 64_999 } },
      onRender: (rect) => {
        if (rect.x > 32_767 || rect.y > 32_767) {
          throw new Error("window coordinates out of range for test");
        }
      },
    });
    const result = validateCandidate(huge, openSession);

    expect(result.ok).toBe(false);
    expect(created[0]?.freeCount).toBe(1);
  });

  it("0006-A1: a candidate carrying strict-mode nulls validates, opens and holds no nulls", () => {
    const { created, openSession } = fakeHarness();
    const result = validateCandidate(nullableCandidate(), openSession);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.describe()).toEqual({
        next_id: 3,
        shapes: [
          {
            kind: "box",
            id: 1,
            at: { x: 2, y: 1 },
            size: { width: 10, height: 3 },
            stroke: "light",
          },
          {
            kind: "connector",
            id: 2,
            from: {
              // The fake stores the cleaned normalized description as opened:
              // stripped nulls stay absent (inserting Rust defaults is
              // real-adapter behavior, not validation behavior).
              at: { kind: "reference", shape: 1, anchor: "right" },
              terminal: { kind: "arm" },
            },
            to: {
              at: { kind: "point", x: 20, y: 2 },
              leaving: "left",
              terminal: { kind: "symbol", style: "solid" },
            },
            stroke: "light",
          },
        ],
      });
      expect(created[0]?.freeCount).toBe(0);
      result.session.free();
    }
  });

  it("0006-A7: a refusal sends back the cleaned and normalized candidate, never raw nulls", () => {
    const refused = JSON.stringify({
      next_id: 99,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
          fill: null,
          text: null,
        },
        {
          kind: "box",
          id: 1,
          at: { x: 6, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
          fill: null,
          text: null,
        },
      ],
    });

    const { created, openSession } = fakeHarness();
    const result = validateCandidate(refused, openSession);

    expect(created).toHaveLength(0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Duplicate shape id 1");
      expect(result.refusedCandidate).not.toContain("null");
      expect((JSON.parse(result.refusedCandidate) as { next_id: number }).next_id).toBe(2);
    }
  });

  it("0006-A7: a parse failure refuses the candidate exactly as received", () => {
    const { created, openSession } = fakeHarness();
    const result = validateCandidate("not json", openSession);

    expect(created).toHaveLength(0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.refusedCandidate).toBe("not json");
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("0006-A7 0006-A11: a diagnostic refusal carries the serialized normalized candidate", () => {
    const { created, openSession } = fakeHarness();
    const result = validateCandidate(duplicateCandidate(), openSession);

    expect(created).toHaveLength(0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Duplicate shape id 1");
      // Normalization ran first: next_id is one greater than the largest id (1), not the
      // model's stale 99, so the repair round is never spent on it.
      expect((JSON.parse(result.refusedCandidate) as { next_id: number }).next_id).toBe(2);
    }
  });
});
