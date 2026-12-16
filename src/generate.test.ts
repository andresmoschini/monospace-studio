import { afterEach, describe, expect, it, vi } from "vitest";
import { generateFromPrompt } from "./generate.ts";
import {
  duplicateCandidate,
  jsonResponse,
  validCandidate,
} from "./test/support/generation-fixtures.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("generate candidate validation", () => {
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
