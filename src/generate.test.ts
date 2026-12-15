import { afterEach, describe, expect, it, vi } from "vitest";
import {
  collectDiagnostics,
  generateFromPrompt,
  normalizeNextId,
  stripNullFields,
  validateCandidate,
  validationProofRect,
} from "./generate.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function validCandidate(): string {
  return JSON.stringify({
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
  });
}

// What strict structured outputs emits for the Rust optionals: every property present, an absent
// one spelled `null`.
function nullableCandidate(): string {
  return JSON.stringify({
    next_id: 3,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 2, y: 1 },
        size: { width: 10, height: 3 },
        stroke: "light",
        fill: null,
        text: null,
      },
      {
        kind: "connector",
        id: 2,
        from: {
          at: { kind: "reference", shape: 1, anchor: "right", offset: null, out: null },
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
}

function duplicateCandidate(): string {
  return JSON.stringify({
    next_id: 99,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      { kind: "box", id: 1, at: { x: 6, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    ],
  });
}

describe("generate candidate validation", () => {
  it("0006-A11: normalizes next_id deterministically from the largest positive integer id", () => {
    const stale = { next_id: 1, shapes: [{ kind: "box", id: 5 }] };
    expect((normalizeNextId(stale) as { next_id: number }).next_id).toBe(6);

    expect((normalizeNextId({ next_id: 9, shapes: [] }) as { next_id: number }).next_id).toBe(1);

    const noPositive = { next_id: 9, shapes: [{ id: 0 }, { id: -2 }, { kind: "box" }] };
    expect((normalizeNextId(noPositive) as { next_id: number }).next_id).toBe(1);

    const atU16Max = { next_id: 1, shapes: [{ kind: "box", id: 65_535 }] };
    expect(normalizeNextId(atU16Max)).toBe(atU16Max);

    expect(normalizeNextId("not a description")).toBe("not a description");
  });

  it("0006-A10: reports duplicate ids and invalid connector references", () => {
    const problems = collectDiagnostics({
      next_id: 5,
      shapes: [
        { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        { kind: "box", id: 1, at: { x: 6, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
        {
          kind: "connector",
          id: 2,
          from: {
            at: { kind: "reference", shape: 99, anchor: "right" },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 3, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right" },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 1, anchor: "left" },
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    });

    expect(problems).toContain("Duplicate shape id 1");
    expect(problems).toContain("Connector 2 references missing shape 99");
    expect(problems).toContain("Connector 2 references connector shape 3");
  });

  it("0006-A10: reports negative coordinates, a small box, an overlong label and an alphanumeric fill", () => {
    const problems = collectDiagnostics({
      next_id: 5,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: -1, y: 0 },
          size: { width: 1, height: 3 },
          stroke: "light",
          fill: "a",
          text: "way too long",
        },
        {
          kind: "line",
          id: 2,
          at: { x: 0, y: -3 },
          len: 4,
          orientation: "horizontal",
          stroke: "light",
        },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "point", x: -2, y: 1 },
            leaving: "right",
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "point", x: 5, y: 1 },
            leaving: "left",
            terminal: { kind: "symbol", style: "solid" },
          },
          stroke: "light",
        },
      ],
    });

    expect(problems).toContain("Box 1 is at negative coordinates");
    expect(problems).toContain("Box 1 is smaller than 2 by 2");
    expect(problems).toContain("Box 1 has a label line longer than the box interior");
    expect(problems).toContain("Box 1 has an alphanumeric fill glyph");
    expect(problems).toContain("Line 2 is at negative coordinates");
    expect(problems).toContain("Connector 3 has a point endpoint at negative coordinates");
  });

  it("0006-A10: reports vertical label overflow, mixing/unknown strokes, unknown symbol styles, and counts graphemes", () => {
    const problems = collectDiagnostics({
      next_id: 4,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light-heavy",
          text: "line1\nline2",
        },
        {
          kind: "box",
          id: 2,
          at: { x: 6, y: 0 },
          size: { width: 4, height: 3 },
          stroke: "light",
          // Two extended grapheme clusters (combining mark + ZWJ emoji) fit a 2-cell interior.
          text: "e\u{301}👩‍💻",
        },
        {
          kind: "connector",
          id: 3,
          from: {
            at: { kind: "reference", shape: 1, anchor: "right" },
            terminal: { kind: "arm" },
          },
          to: {
            at: { kind: "reference", shape: 2, anchor: "left" },
            terminal: { kind: "symbol", style: "triangle" },
          },
          stroke: "single",
        },
      ],
    });

    expect(problems).toContain("Box 1 has more label lines than fit inside the box");
    expect(problems).toContain('Box 1 uses unsupported or non-standalone stroke "light-heavy"');
    expect(problems).toContain('Connector 3 uses unsupported or non-standalone stroke "single"');
    expect(problems).toContain('Connector 3 uses unknown symbol style "triangle"');
    expect(problems).not.toContain("Box 2 has a label line longer than the box interior");
  });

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
