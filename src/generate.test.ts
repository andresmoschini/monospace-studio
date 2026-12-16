import { afterEach, describe, expect, it, vi } from "vitest";
import { generateFromPrompt, validateCandidate, validationProofRect } from "./generate.ts";
import {
  duplicateCandidate,
  jsonResponse,
  nullableCandidate,
  validCandidate,
} from "./test/support/generation-fixtures.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("generate candidate validation", () => {
  it("0006-A1 0009-A10: validates a candidate and returns the picture rendered over its tight footprint", () => {
    const result = validateCandidate(validCandidate());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.picture.text).toContain("Login");
      expect(result.session.footprint()).toEqual({ min: { x: 0, y: 0 }, max: { x: 15, y: 2 } });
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

    const result = validateCandidate(outside);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.picture.text).toContain("Far away");
      result.session.free();
    }
  });

  it("0006-A1: accepts an empty candidate with a null footprint", () => {
    const result = validateCandidate(JSON.stringify({ next_id: 1, shapes: [] }));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.footprint()).toBeNull();
      expect(typeof result.picture.text).toBe("string");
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
    const result = validateCandidate(longLine);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.picture.text.length).toBeLessThanOrEqual(4097);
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

    const result = validateCandidate(huge);

    expect(result.ok).toBe(false);
  });

  it("0006-A1: a candidate carrying strict-mode nulls validates, opens and holds no nulls", () => {
    const result = validateCandidate(nullableCandidate());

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
              // A stripped `offset` restores the Rust default, a zero delta.
              at: { kind: "reference", shape: 1, anchor: "right", offset: { dx: 0, dy: 0 } },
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

    const result = validateCandidate(refused);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Duplicate shape id 1");
      expect(result.refusedCandidate).not.toContain("null");
      expect((JSON.parse(result.refusedCandidate) as { next_id: number }).next_id).toBe(2);
    }
  });

  it("0006-A7: a parse failure refuses the candidate exactly as received", () => {
    const result = validateCandidate("not json");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.refusedCandidate).toBe("not json");
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("0006-A7 0006-A11: a diagnostic refusal carries the serialized normalized candidate", () => {
    const result = validateCandidate(duplicateCandidate());

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Duplicate shape id 1");
      // Normalization ran first: next_id is one greater than the largest id (1), not the
      // model's stale 99, so the repair round is never spent on it.
      expect((JSON.parse(result.refusedCandidate) as { next_id: number }).next_id).toBe(2);
    }
  });

  it("0006-A7: sends at most one repair request and accepts the repaired candidate with its telemetry", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: { model: "first-model", latencyMs: 111, tokensPerSec: 10 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: { model: "repair-model", latencyMs: 222, tokensPerSec: 44 },
        }),
      );
    vi.stubGlobal("fetch", fetchFn);

    const result = await generateFromPrompt("draw a login box");

    expect(result.status).toBe("success");
    if (result.status === "success") {
      expect(result.picture.text).toContain("Login");
      expect(result.session.describe()).toEqual(JSON.parse(validCandidate()) as unknown);
      result.session.free();
      expect(result.telemetry).toEqual({
        model: "repair-model",
        latencyMs: 222,
        tokensPerSec: 44,
      });
    }
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const [, init] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as {
      prompt: string;
      repair: { candidate: string; error: string };
    };
    expect(body.prompt).toBe("draw a login box");
    expect(body.repair.error).toContain("Duplicate shape id 1");
    expect((JSON.parse(body.repair.candidate) as { next_id: number }).next_id).toBe(2);
  });

  it("0006-A7: a second refusal reports the repaired candidate's error without a third request", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: "not json",
          telemetry: { model: "first-model", latencyMs: 111, tokensPerSec: 10 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: { model: "repair-model", latencyMs: 222, tokensPerSec: 44 },
        }),
      );
    vi.stubGlobal("fetch", fetchFn);

    const result = await generateFromPrompt("draw a login box");

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("Duplicate shape id 1");
    }
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("0006-A8: a rate-limit response surfaces the server error in English", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ error: "Rate limit exceeded" }, 429));
    vi.stubGlobal("fetch", fetchFn);

    const result = await generateFromPrompt("draw a login box");

    expect(result).toEqual({ status: "error", error: "Rate limit exceeded" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("0006-A8: a network failure reports that the service could not be reached", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchFn);

    const result = await generateFromPrompt("draw a login box");

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("could not reach the generation service");
    }
  });
});
