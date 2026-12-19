// 0011-A9: the generation suites are split by module (candidate, diagnostics,
// validate, client, use-generation) with shared fixtures defined once in
// test/support/generation-fixtures.ts and every pre-existing assertion preserved.

import { describe, expect, it, vi } from "vitest";
import type { OpenSession } from "../session/diagram-session.ts";
import { FakeSession } from "../test/support/fake-session.ts";
import {
  duplicateCandidate,
  jsonResponse,
  validCandidate,
} from "../test/support/generation-fixtures.ts";
import { generateFromPrompt } from "./client.ts";

function fakeClientHarness(): { openSession: OpenSession } {
  const openSession: OpenSession = (description) =>
    new FakeSession({
      description,
      renderText: () =>
        typeof description === "string"
          ? ""
          : `${description.shapes
              .map((shape) =>
                shape.kind === "box" && typeof shape.text === "string" ? shape.text : "",
              )
              .join("\n")}\n`,
    });
  return { openSession };
}

describe("generation client", () => {
  it("0011-A3 0011-A4 0006-A7: sends at most one repair request and accepts the repaired candidate with its telemetry", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: {
            model: "first-model",
            latencyMs: 111,
            tokensPerSec: 10,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "repair-model",
            latencyMs: 222,
            tokensPerSec: 44,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      );
    const { openSession } = fakeClientHarness();

    const result = await generateFromPrompt("draw a login box", { fetchFn, openSession });

    expect(result.status).toBe("success");
    if (result.status === "success") {
      expect(result.picture.text).toContain("Login");
      expect(result.session.describe()).toEqual(JSON.parse(validCandidate()) as unknown);
      result.session.free();
      expect(result.telemetry).toEqual({
        model: "repair-model",
        latencyMs: 222,
        tokensPerSec: 44,
        profile: "luna-medium",
        effort: "medium",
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
          telemetry: {
            model: "first-model",
            latencyMs: 111,
            tokensPerSec: 10,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: {
            model: "repair-model",
            latencyMs: 222,
            tokensPerSec: 44,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      );
    const { openSession } = fakeClientHarness();

    const result = await generateFromPrompt("draw a login box", { fetchFn, openSession });

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("Duplicate shape id 1");
    }
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("0015-A1: an occupied area is sent on the initial and the repair request", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: {
            model: "first-model",
            latencyMs: 111,
            tokensPerSec: 10,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "repair-model",
            latencyMs: 222,
            tokensPerSec: 44,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      );
    const { openSession } = fakeClientHarness();
    const occupied = { min: { x: 1, y: 2 }, max: { x: 10, y: 5 } };

    const result = await generateFromPrompt("draw a login box", {
      fetchFn,
      openSession,
      occupied,
    });

    expect(result.status).toBe("success");
    if (result.status === "success") {
      result.session.free();
    }
    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const call of fetchFn.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as { occupied?: unknown };
      expect(body.occupied).toEqual(occupied);
    }
  });

  it("0015-A2: no occupied field is sent when it is absent or null", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        candidate: validCandidate(),
        telemetry: {
          model: "first-model",
          latencyMs: 111,
          tokensPerSec: 10,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );
    const { openSession } = fakeClientHarness();

    const absent = await generateFromPrompt("draw a login box", { fetchFn, openSession });
    if (absent.status === "success") {
      absent.session.free();
    }
    const empty = await generateFromPrompt("draw a login box", {
      fetchFn,
      openSession,
      occupied: null,
    });
    if (empty.status === "success") {
      empty.session.free();
    }

    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const call of fetchFn.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      expect("occupied" in body).toBe(false);
    }
  });

  it("0023-A2: currentDiagram is sent on the initial and the repair request without occupied", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: {
            model: "first-model",
            latencyMs: 111,
            tokensPerSec: 10,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "repair-model",
            latencyMs: 222,
            tokensPerSec: 44,
            profile: "luna-medium",
            effort: "medium",
          },
        }),
      );
    const { openSession } = fakeClientHarness();
    const currentDiagram = validCandidate();

    const result = await generateFromPrompt("rename Login", {
      fetchFn,
      openSession,
      currentDiagram,
    });

    expect(result.status).toBe("success");
    if (result.status === "success") {
      result.session.free();
    }
    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const call of fetchFn.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      expect(body.currentDiagram).toBe(currentDiagram);
      expect("occupied" in body).toBe(false);
    }
  });

  it("0023-A2 0023-A3: no currentDiagram field is sent when it is absent or null", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        candidate: validCandidate(),
        telemetry: {
          model: "first-model",
          latencyMs: 111,
          tokensPerSec: 10,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );
    const { openSession } = fakeClientHarness();

    const absent = await generateFromPrompt("draw a login box", { fetchFn, openSession });
    if (absent.status === "success") {
      absent.session.free();
    }
    const empty = await generateFromPrompt("draw a login box", {
      fetchFn,
      openSession,
      currentDiagram: null,
    });
    if (empty.status === "success") {
      empty.session.free();
    }

    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const call of fetchFn.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      expect("currentDiagram" in body).toBe(false);
    }
  });

  it("0006-A8: a rate-limit response surfaces the server error in English", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ error: "Rate limit exceeded" }, 429));
    const { openSession } = fakeClientHarness();

    const result = await generateFromPrompt("draw a login box", { fetchFn, openSession });

    expect(result).toEqual({ status: "error", error: "Rate limit exceeded" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("0006-A8: a network failure reports that the service could not be reached", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { openSession } = fakeClientHarness();

    const result = await generateFromPrompt("draw a login box", { fetchFn, openSession });

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("could not reach the generation service");
    }
  });

  it("0032-A4: validates resolved profile and effort in telemetry and rejects malformed telemetry", async () => {
    const validFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        candidate: validCandidate(),
        telemetry: {
          model: "repair-model",
          latencyMs: 222,
          tokensPerSec: 44,
          profile: "mini-low",
          effort: "low",
        },
      }),
    );
    const { openSession } = fakeClientHarness();
    const success = await generateFromPrompt("draw a login box", {
      fetchFn: validFetch,
      openSession,
    });
    expect(success.status).toBe("success");
    if (success.status === "success") {
      success.session.free();
      expect(success.telemetry).toEqual({
        model: "repair-model",
        latencyMs: 222,
        tokensPerSec: 44,
        profile: "mini-low",
        effort: "low",
      });
    }

    const malformed = [
      { model: "m", latencyMs: 10, tokensPerSec: null, profile: "bogus", effort: "low" },
      { model: "m", latencyMs: 10, tokensPerSec: null, profile: "mini-low" },
      { model: "m", latencyMs: 10, tokensPerSec: null, profile: "mini-low", effort: "high" },
      { model: "m", latencyMs: 10, tokensPerSec: null, effort: "low" },
    ];
    for (const telemetry of malformed) {
      const fetchFn = vi
        .fn()
        .mockResolvedValue(jsonResponse({ candidate: validCandidate(), telemetry }));
      const result = await generateFromPrompt("draw a login box", { fetchFn, openSession });
      expect(result.status).toBe("error");
      if (result.status === "error") {
        expect(result.error).toContain("invalid response");
      }
    }
  });

  it("0032-A1: sends the selected profile on initial and repair requests and never sends model or effort", async () => {
    const defaultFetch = vi.fn().mockResolvedValue(
      jsonResponse({
        candidate: validCandidate(),
        telemetry: {
          model: "m",
          latencyMs: 10,
          tokensPerSec: null,
          profile: "luna-medium",
          effort: "medium",
        },
      }),
    );
    const { openSession } = fakeClientHarness();
    const defaultResult = await generateFromPrompt("draw a login box", {
      fetchFn: defaultFetch,
      openSession,
    });
    expect(defaultResult.status).toBe("success");
    if (defaultResult.status === "success") {
      defaultResult.session.free();
    }
    const [, defaultInit] = defaultFetch.mock.calls[0] as unknown as [string, RequestInit];
    const defaultBody = JSON.parse(defaultInit.body as string) as Record<string, unknown>;
    expect(defaultBody.profile).toBe("luna-medium");
    expect("model" in defaultBody).toBe(false);
    expect("effort" in defaultBody).toBe(false);

    const explicitFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: duplicateCandidate(),
          telemetry: {
            model: "m",
            latencyMs: 10,
            tokensPerSec: null,
            profile: "mini-low",
            effort: "low",
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          candidate: validCandidate(),
          telemetry: {
            model: "m",
            latencyMs: 10,
            tokensPerSec: null,
            profile: "mini-low",
            effort: "low",
          },
        }),
      );
    const explicitResult = await generateFromPrompt("draw a login box", {
      fetchFn: explicitFetch,
      openSession,
      profile: "mini-low",
    });
    expect(explicitResult.status).toBe("success");
    if (explicitResult.status === "success") {
      explicitResult.session.free();
    }
    expect(explicitFetch).toHaveBeenCalledTimes(2);
    for (const call of explicitFetch.mock.calls) {
      const [, init] = call as unknown as [string, RequestInit];
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      expect(body.profile).toBe("mini-low");
      expect("model" in body).toBe(false);
      expect("effort" in body).toBe(false);
    }
  });
});
