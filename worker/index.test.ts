// 0010-A8: this suite pins the worker split preserved behavior: routes, statuses,
// error strings, rate limit, timeout, single upstream call and telemetry shape.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { GENERATE_DESCRIPTION_SCHEMA } from "./description-schema.ts";
import { AI_DEFAULT_BASE_URL, resolveAiConfig } from "./config.ts";
import type { Env } from "./config.ts";
import { handleRequest } from "./index.ts";
import { GENERATE_SYSTEM_PROMPT, buildMessages, normalizeCandidate } from "./prompt.ts";
import { MAX_PROMPT_LENGTH } from "../shared/generate-contract.ts";

const workerDirectory = dirname(fileURLToPath(import.meta.url));

function readProjectFile(...parts: string[]): string {
  return readFileSync(join(workerDirectory, "..", ...parts), "utf8");
}

function parseJson(text: string): unknown {
  return JSON.parse(text) as unknown;
}

function envWithAsset(assetBody: string): { env: Env; assetFetch: ReturnType<typeof vi.fn> } {
  const assetFetch = vi.fn(() => Promise.resolve(new Response(assetBody, { status: 200 })));
  const env: Env = {
    ASSETS: {
      fetch: assetFetch,
      connect: () => {
        throw new Error("connect is not used by these tests");
      },
    },
  };
  return { env, assetFetch };
}

describe("Worker", () => {
  it("0006-A3 0032-A2: resolves AI config from sample env without exposing the key", () => {
    const sample = resolveAiConfig({
      AI_API_KEY: "sample-not-a-real-key",
      AI_DEFAULT_PROFILE: " mini-low ",
      AI_BASE_URL: " https://api.openai.com/v1/ ",
    });

    expect(sample).toEqual({
      baseUrl: "https://api.openai.com/v1",
      defaultProfile: "mini-low",
      hasApiKey: true,
    });
    expect(JSON.stringify(sample)).not.toContain("sample-not-a-real-key");
    expect(resolveAiConfig({})).toEqual({
      baseUrl: AI_DEFAULT_BASE_URL,
      defaultProfile: "luna-medium",
      hasApiKey: false,
    });
    expect(normalizeCandidate('  ```json\n{"a":1}\n```  ')).toBe('{"a":1}');
    expect(normalizeCandidate('{"a":1}')).toBe('{"a":1}');
  });

  it("0006-A9: the Description response schema is strict and stays inside the structured-output subset", () => {
    const definitions = GENERATE_DESCRIPTION_SCHEMA.$defs as unknown as Record<
      string,
      Record<string, unknown>
    >;

    const visit = (node: unknown, where: string): void => {
      if (Array.isArray(node)) {
        node.forEach((entry, index) => {
          visit(entry, `${where}[${String(index)}]`);
        });
        return;
      }
      if (typeof node !== "object" || node === null) {
        return;
      }
      const record = node as Record<string, unknown>;

      // The supported subset of strict structured outputs has none of these keywords.
      for (const forbidden of ["allOf", "not", "if", "then", "else", "dependentRequired"]) {
        expect(record[forbidden], `${where} uses ${forbidden}`).toBeUndefined();
      }

      const reference = record.$ref;
      if (typeof reference === "string") {
        expect(
          definitions[reference.replace("#/$defs/", "")],
          `${where} names a missing def`,
        ).toBeDefined();
        return;
      }

      const properties = (record.properties ?? {}) as Record<string, unknown>;
      if (record.type === "object") {
        expect(record.additionalProperties, `${where} must close its object`).toBe(false);
        expect(
          [...((record.required as string[] | undefined) ?? [])].sort(),
          `${where} must require every property`,
        ).toEqual(Object.keys(properties).sort());
      }

      for (const [name, property] of Object.entries(properties)) {
        visit(property, `${where}.properties.${name}`);
      }
      for (const keyword of ["items", "anyOf"] as const) {
        if (record[keyword] !== undefined) {
          visit(record[keyword], `${where}.${keyword}`);
        }
      }
      // Definitions are referenced, never inlined, so walk them where they live; a `$ref` above
      // only checks that the name resolves, it does not descend into the definition.
      for (const [name, definition] of Object.entries(
        (record.$defs ?? {}) as Record<string, unknown>,
      )) {
        visit(definition, `${where}.$defs.${name}`);
      }
    };

    visit(GENERATE_DESCRIPTION_SCHEMA, "root");
    expect(definitions.shape).toBeDefined();
    expect(definitions.endpoint).toBeDefined();
    expect((GENERATE_DESCRIPTION_SCHEMA as { type: string }).type).toBe("object");
    expect(JSON.stringify(GENERATE_DESCRIPTION_SCHEMA)).toContain('"minimum":2');
    expect(JSON.stringify(GENERATE_DESCRIPTION_SCHEMA)).toContain('"minimum":1');
    expect(JSON.stringify(GENERATE_DESCRIPTION_SCHEMA)).toContain("light-round");
    expect(JSON.stringify(GENERATE_DESCRIPTION_SCHEMA)).toContain("small-outline");
  });

  it("0005-A1: wrangler configuration wires dist assets to the Worker entry point", () => {
    const config = readProjectFile("wrangler.jsonc");

    expect(config).toContain('"name": "monospace-studio"');
    expect(config).toContain('"compatibility_date": "2026-12-01"');
    expect(config).toContain('"main": "worker/index.ts"');
    expect(config).toContain('"directory": "./dist"');
    expect(config).toContain('"binding": "ASSETS"');
    expect(config).toContain('"run_worker_first": ["/api", "/api/*"]');
  });

  it('0005-A2: GET /api/health returns 200 with {"ok": true}', async () => {
    const { env, assetFetch } = envWithAsset("asset");

    const response = await handleRequest(new Request("http://localhost/api/health"), env);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(parseJson(await response.text())).toEqual({ ok: true });
    expect(assetFetch).not.toHaveBeenCalled();
  });

  it("0005-A2: non-GET methods on /api/health return 405 JSON with Allow: GET", async () => {
    const { env } = envWithAsset("asset");

    const response = await handleRequest(
      new Request("http://localhost/api/health", { method: "POST" }),
      env,
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET");
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(parseJson(await response.text())).toEqual({ error: "Method not allowed" });
  });

  it("0005-A3: unknown /api routes return 404 JSON instead of the client HTML", async () => {
    const { env, assetFetch } = envWithAsset("<html>client</html>");

    for (const path of ["/api", "/api/unknown"]) {
      const response = await handleRequest(new Request(`http://localhost${path}`), env);
      expect(response.status).toBe(404);
      expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
      expect(parseJson(await response.text())).toEqual({ error: "Not found" });
    }
    expect(assetFetch).not.toHaveBeenCalled();
  });

  it("0006-A6 0006-A9: POST /api/generate calls the AI provider with sample env, strips fences, and returns telemetry", async () => {
    const upstreamFetch = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            model: "sample-model-live",
            choices: [{ message: { content: '```json\n{"kind":"description"}\n```' } }],
            usage: { completion_tokens: 800 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const response = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "draw a login box" }),
        }),
        sampleEnv,
      );
      const text = await response.text();

      expect(response.status).toBe(200);
      expect(text).not.toContain("sample-not-a-real-key");
      const body = parseJson(text) as {
        candidate: string;
        telemetry: {
          model: string;
          latencyMs: number;
          tokensPerSec: number | null;
          profile: string;
          effort: string;
        };
      };
      expect(body.candidate).toBe('{"kind":"description"}');
      expect(body.telemetry.model).toBe("sample-model-live");
      expect(body.telemetry.latencyMs).toBeGreaterThanOrEqual(0);
      expect(body.telemetry.tokensPerSec === null || body.telemetry.tokensPerSec > 0).toBe(true);
      expect(body.telemetry.profile).toBe("luna-medium");
      expect(body.telemetry.effort).toBe("medium");

      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      const [url, init] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("https://api.openai.com/v1/chat/completions");
      expect((init.headers as Record<string, string>).Authorization).toBe(
        "Bearer sample-not-a-real-key",
      );
      const upstreamBody = JSON.parse(init.body as string) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
        response_format: {
          type: string;
          json_schema: { name: string; strict: boolean; schema: unknown };
        };
        max_completion_tokens: number;
        reasoning_effort?: string;
      };
      expect(upstreamBody.model).toBe("gpt-6-luna");
      expect(upstreamBody.messages[0]?.content).toBe(GENERATE_SYSTEM_PROMPT);
      expect(GENERATE_SYSTEM_PROMPT).toContain("light-round");
      expect(GENERATE_SYSTEM_PROMPT).toContain("Never assign mixing table names");
      expect(GENERATE_SYSTEM_PROMPT).toContain("solid-pointer");
      expect(GENERATE_SYSTEM_PROMPT).toContain("Containers and frames");
      expect(GENERATE_SYSTEM_PROMPT).toContain("Trees, class hierarchies, and fan-in/fan-out");
      expect(GENERATE_SYSTEM_PROMPT).toContain("Sequence diagrams and lifelines");
      expect(GENERATE_SYSTEM_PROMPT).not.toContain("98 by 29");
      expect(upstreamBody.response_format.type).toBe("json_schema");
      expect(upstreamBody.response_format.json_schema.name).toBe("description");
      expect(upstreamBody.response_format.json_schema.strict).toBe(true);
      expect(upstreamBody.response_format.json_schema.schema).toEqual(GENERATE_DESCRIPTION_SCHEMA);
      expect(upstreamBody.max_completion_tokens).toBe(4_096);
      // luna-medium sends the table's medium effort on the OpenAI host.
      expect(upstreamBody.reasoning_effort).toBe("medium");
      expect(upstreamBody.messages[1]?.content).toContain("draw a login box");
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0006-A4: invalid prompts, malformed repairs and missing config never call the AI provider", async () => {
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const post = (body: string, targetEnv: Env) =>
        handleRequest(
          new Request("http://localhost/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          }),
          targetEnv,
        );

      for (const body of [
        "not json",
        "null",
        "[]",
        '"hello"',
        JSON.stringify({ prompt: "  " }),
        JSON.stringify({ prompt: "x".repeat(1001) }),
        JSON.stringify({ prompt: "draw a box", repair: { candidate: 42, error: "bad" } }),
        JSON.stringify({
          prompt: "draw a box",
          repair: { candidate: "x".repeat(20_001), error: "bad" },
        }),
      ]) {
        const response = await post(body, sampleEnv);
        expect(response.status).toBe(400);
      }

      const missingConfig = await post(JSON.stringify({ prompt: "draw a box" }), env);
      expect(missingConfig.status).toBe(502);
      expect(parseJson(await missingConfig.text())).toEqual({
        error: "AI provider is not configured",
      });

      const wrongMethod = await handleRequest(
        new Request("http://localhost/api/generate"),
        sampleEnv,
      );
      expect(wrongMethod.status).toBe(405);
      expect(wrongMethod.headers.get("Allow")).toBe("POST");

      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0015-A4: a valid occupied area adds the placement block to the system message and the repair round inherits it", async () => {
    const upstreamFetch = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            model: "sample-model-live",
            choices: [{ message: { content: '{"next_id":1,"shapes":[]}' } }],
            usage: { completion_tokens: 10 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const occupied = { min: { x: 1, y: 2 }, max: { x: 10, y: 5 } };
      const response = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "draw a box", occupied }),
        }),
        sampleEnv,
      );
      expect(response.status).toBe(200);
      const [, init] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      const first = JSON.parse(init.body as string) as {
        messages: Array<{ role: string; content: string }>;
      };
      const firstSystem = first.messages[0]?.content ?? "";
      expect(firstSystem.startsWith(GENERATE_SYSTEM_PROMPT)).toBe(true);
      expect(firstSystem).toContain("(1, 2)");
      expect(firstSystem).toContain("(10, 5)");
      expect(firstSystem).toContain("outside this rectangle");
      expect(firstSystem).toContain("(1, 7)");
      expect(firstSystem).toContain("unless the prompt says otherwise");

      upstreamFetch.mockClear();
      const repaired = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: "draw a box",
            repair: { candidate: "not json", error: "bad" },
            occupied,
          }),
        }),
        sampleEnv,
      );
      expect(repaired.status).toBe(200);
      const [, repairInit] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      const repairBody = JSON.parse(repairInit.body as string) as {
        messages: Array<{ role: string; content: string }>;
      };
      expect(repairBody.messages).toHaveLength(4);
      expect(repairBody.messages[0]?.content).toContain("(1, 2)");
      expect(repairBody.messages[0]?.content).toContain("(10, 5)");
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0015-A4: buildMessages without occupied matches today's messages and guards the below start against 32767", () => {
    expect(buildMessages("draw a box", undefined)).toEqual([
      { role: "system", content: GENERATE_SYSTEM_PROMPT },
      { role: "user", content: "draw a box" },
    ]);
    expect(buildMessages("draw a box", undefined, null)[0]?.content).toBe(GENERATE_SYSTEM_PROMPT);

    const overflow = buildMessages("draw a box", undefined, {
      min: { x: 1, y: 100 },
      max: { x: 10, y: 32_767 },
    });
    const system = overflow[0]?.content ?? "";
    expect(system).not.toContain("32769");
    expect(system).toContain("(12, 100)");
    expect(system).toContain("beside it");

    const nearRightEdge = buildMessages("draw a box", undefined, {
      min: { x: 32_760, y: 100 },
      max: { x: 32_767, y: 32_767 },
    });
    expect(nearRightEdge[0]?.content).not.toContain("32769");
    expect(nearRightEdge[0]?.content).toContain("schema coordinate bounds");
    expect(system).toContain("unless the prompt says otherwise");

    const bothBounds = buildMessages("draw a box", undefined, {
      min: { x: 0, y: 0 },
      max: { x: 32_767, y: 32_767 },
    });
    const bothSystem = bothBounds[0]?.content ?? "";
    expect(bothSystem).not.toContain("32769");
    expect(bothSystem).toContain("nearest free area within 0..32767 on both axes");
    expect(bothSystem).toContain("do not start near (2, 1) unless the prompt says otherwise");
  });

  it("0015-A3: a malformed occupied area is rejected with 400 without calling the provider", async () => {
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const malformed: unknown[] = [
        null,
        "area",
        5,
        [],
        {},
        { min: { x: 0, y: 0 } },
        { min: { x: 0, y: 0 }, max: { x: 1 } },
        { min: { x: 0 }, max: { x: 1, y: 1 } },
        { min: { x: 0, y: 0 }, max: { x: 1.5, y: 1 } },
        { min: { x: 0, y: 0 }, max: { x: "1", y: 1 } },
        { min: { x: 0, y: 0 }, max: { x: 32_768, y: 1 } },
        { min: { x: -32_769, y: 0 }, max: { x: 1, y: 1 } },
        { min: { x: 2, y: 0 }, max: { x: 1, y: 1 } },
        { min: { x: 0, y: 2 }, max: { x: 1, y: 1 } },
        { min: null, max: { x: 1, y: 1 } },
      ];

      for (const occupied of malformed) {
        const response = await handleRequest(
          new Request("http://localhost/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: "draw a box", occupied }),
          }),
          sampleEnv,
        );
        expect(response.status, JSON.stringify(occupied)).toBe(400);
      }
      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0006-A7: a repair request forwards the refused candidate and error as multi-turn messages", async () => {
    const upstreamFetch = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            model: "sample-model-live",
            choices: [{ message: { content: '{"next_id":1,"shapes":[]}' } }],
            usage: { completion_tokens: 10 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const response = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: "draw a login box",
            repair: { candidate: "not json", error: "missing field `terminal`" },
          }),
        }),
        { ...env, AI_API_KEY: "sample-not-a-real-key", AI_DEFAULT_PROFILE: "luna-medium" },
      );

      expect(response.status).toBe(200);
      const [, init] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      const upstreamBody = JSON.parse(init.body as string) as {
        messages: Array<{ role: string; content: string }>;
      };
      expect(upstreamBody.messages).toHaveLength(4);
      expect(upstreamBody.messages[1]).toEqual({ role: "user", content: "draw a login box" });
      expect(upstreamBody.messages[2]).toEqual({ role: "assistant", content: "not json" });
      expect(upstreamBody.messages[3]?.role).toBe("user");
      expect(upstreamBody.messages[3]?.content).toContain("missing field `terminal`");
      expect(upstreamBody.messages[3]?.content).toContain("corrected Description JSON");
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0006-A6 0006-A8: sets medium reasoning effort for OpenAI gpt-6 models, low for the gpt-5 rollback path, and rejects truncated completions", async () => {
    const upstreamFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: "gpt-6-luna",
            choices: [{ message: { content: '{"next_id":1,"shapes":[]}' }, finish_reason: "stop" }],
            usage: { completion_tokens: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: "gpt-6-luna",
            choices: [{ message: { content: '{"next_id":' }, finish_reason: "length" }],
            usage: { completion_tokens: 4096 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: "gpt-5.4-mini",
            choices: [{ message: { content: '{"next_id":1,"shapes":[]}' }, finish_reason: "stop" }],
            usage: { completion_tokens: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const openAiEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };

      const okResponse = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "draw a box" }),
        }),
        openAiEnv,
      );
      expect(okResponse.status).toBe(200);
      const [, okInit] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      const okPayload = JSON.parse(okInit.body as string) as { reasoning_effort?: string };
      expect(okPayload.reasoning_effort).toBe("medium");

      const truncatedResponse = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "draw a huge diagram" }),
        }),
        openAiEnv,
      );
      expect(truncatedResponse.status).toBe(502);
      expect(parseJson(await truncatedResponse.text())).toEqual({
        error: "AI provider response exceeded token limit",
      });

      // Rollback is a pure AI_DEFAULT_PROFILE change to mini-low.
      const rollbackResponse = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "draw a box" }),
        }),
        { ...openAiEnv, AI_DEFAULT_PROFILE: "mini-low" },
      );
      expect(rollbackResponse.status).toBe(200);
      const [, rollbackInit] = upstreamFetch.mock.calls[2] as unknown as [string, RequestInit];
      const rollbackPayload = JSON.parse(rollbackInit.body as string) as {
        reasoning_effort?: string;
      };
      expect(rollbackPayload.reasoning_effort).toBe("low");
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0006-A5: an exceeded IP rate limit returns 429 without calling the AI provider", async () => {
    const config = readProjectFile("wrangler.jsonc");
    expect(config).toContain('"ratelimits"');
    expect(config).toContain('"name": "AI_RATE_LIMIT"');
    expect(config).toContain('"limit": 10');
    expect(config).toContain('"period": 60');
    // Previews do not inherit production settings: the AI vars and the rate limit binding must
    // be mirrored inside the previews block, or a preview deploy sees neither.
    const previewsSection = config.slice(config.indexOf('"previews"'));
    expect(previewsSection).toContain('"AI_DEFAULT_PROFILE": "luna-medium"');
    expect(config).toContain('"AI_DEFAULT_PROFILE": "luna-medium"');
    expect(config).not.toContain("AI_MODEL_ID");
    expect(previewsSection).toContain('"AI_BASE_URL": "https://api.openai.com/v1"');
    expect(previewsSection).toContain('"name": "AI_RATE_LIMIT"');
    expect(previewsSection).toContain('"limit": 10');

    const limit = vi.fn(() => Promise.resolve({ success: false }));
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const response = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7" },
          body: JSON.stringify({ prompt: "draw a box" }),
        }),
        {
          ...env,
          AI_API_KEY: "sample-not-a-real-key",
          AI_DEFAULT_PROFILE: "luna-medium",
          AI_RATE_LIMIT: { limit },
        },
      );

      expect(response.status).toBe(429);
      expect(parseJson(await response.text())).toEqual({ error: "Rate limit exceeded" });
      expect(limit).toHaveBeenCalledWith({ key: "203.0.113.7" });
      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0032-A2: rejects with 429 for an exceeded rate limit even when AI is not configured", async () => {
    const limit = vi.fn(() => Promise.resolve({ success: false }));
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const response = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7" },
          body: JSON.stringify({ prompt: "draw a box" }),
        }),
        {
          ...env,
          AI_RATE_LIMIT: { limit },
        },
      );

      expect(response.status).toBe(429);
      expect(parseJson(await response.text())).toEqual({ error: "Rate limit exceeded" });
      expect(limit).toHaveBeenCalledWith({ key: "203.0.113.7" });
      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0006-A5: an upstream timeout returns 504", async () => {
    vi.useFakeTimers();
    const upstreamFetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        }),
    );
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const pending = handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "draw a box" }),
        }),
        { ...env, AI_API_KEY: "sample-not-a-real-key", AI_DEFAULT_PROFILE: "luna-medium" },
      );
      await vi.advanceTimersByTimeAsync(30_000);
      const response = await pending;

      expect(response.status).toBe(504);
      expect(parseJson(await response.text())).toEqual({ error: "AI provider timed out" });
    } finally {
      vi.useRealTimers();
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0005-A4: non-API requests serve the built client assets", async () => {
    const { env, assetFetch } = envWithAsset("built asset body");
    const request = new Request("http://localhost/");

    const response = await handleRequest(request, env);

    expect(assetFetch).toHaveBeenCalledWith(request);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("built asset body");
  });

  it("0005-A5: the gate covers Worker source and tests with no checks outside it", () => {
    expect(readProjectFile("tsconfig.json")).toContain("./tsconfig.worker.json");
    expect(readProjectFile("tsconfig.json")).toContain("./tsconfig.worker-test.json");
    // Runtime Worker code is checked against the Workers types alone; only the tests that read
    // repository files through Node built-ins also see the Node types.
    expect(readProjectFile("tsconfig.worker.json")).toContain('"worker"');
    expect(readProjectFile("tsconfig.worker.json")).not.toContain('"node"');
    expect(readProjectFile("tsconfig.worker-test.json")).toContain('"node"');
    expect(readProjectFile("eslint.config.ts")).toContain("worker/**/*.ts");
    expect(readProjectFile("eslint.config.ts")).toContain(".wrangler/**");
    expect(readProjectFile("vitest.config.ts")).toContain("worker/**/*.test.ts");
    expect(readProjectFile("tools", "lib", "spec.mjs")).toContain(
      'collectTestFiles(path.join(root, "worker"), files);',
    );
  });

  it("0005-A6: local development is same-origin and .dev.vars is gitignored", () => {
    expect(readProjectFile("vite.config.ts")).toContain("http://127.0.0.1:8787");
    expect(readProjectFile("vite.config.ts")).toContain('"/api"');
    expect(readProjectFile("package.json")).toContain('"dev:worker": "wrangler dev --port 8787"');

    const gitignoreLines = readProjectFile(".gitignore").split(/\r?\n/u);
    expect(gitignoreLines).toContain(".dev.vars");
    expect(gitignoreLines).toContain(".dev.vars.*");
    expect(gitignoreLines).toContain(".wrangler/");
  });

  it("0010-A7: a prompt over MAX_PROMPT_LENGTH returns 400 with the message built from the shared constant", async () => {
    const { env } = envWithAsset("asset");

    const response = await handleRequest(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "x".repeat(MAX_PROMPT_LENGTH + 1) }),
      }),
      env,
    );

    expect(response.status).toBe(400);
    expect(parseJson(await response.text())).toEqual({
      error: `Prompt must be 1 to ${MAX_PROMPT_LENGTH} characters`,
    });
  });
});

describe("Worker iterative AI editing (spec 0023)", () => {
  const validDiagram = JSON.stringify({
    next_id: 2,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 0, y: 0 },
        size: { width: 10, height: 3 },
        stroke: "light",
        text: "Old",
      },
    ],
  });

  it("0023-A4: rejects malformed currentDiagram and currentDiagram combined with occupied with 400 before the provider", async () => {
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const malformed: unknown[] = [
        null,
        5,
        ["shapes"],
        {},
        "",
        "   ",
        "x".repeat(20_001),
        "not json",
        "null",
        "42",
        "[]",
        JSON.stringify({ next_id: 1 }),
        JSON.stringify({ next_id: 1, shapes: "nope" }),
      ];
      for (const currentDiagram of malformed) {
        const response = await handleRequest(
          new Request("http://localhost/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: "rename the box", currentDiagram }),
          }),
          sampleEnv,
        );
        expect(response.status, JSON.stringify(currentDiagram).slice(0, 60)).toBe(400);
      }

      const combined = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: "rename the box",
            currentDiagram: validDiagram,
            occupied: { min: { x: 0, y: 0 }, max: { x: 10, y: 3 } },
          }),
        }),
        sampleEnv,
      );
      expect(combined.status).toBe(400);
      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0023-A5: buildMessages injects current_diagram only when present and keeps it on repair", () => {
    const withDiagram = buildMessages("rename Old to New", undefined, undefined, validDiagram);
    expect(withDiagram[0]?.content.startsWith(GENERATE_SYSTEM_PROMPT)).toBe(true);
    expect(withDiagram[0]?.content).toContain("<current_diagram>");
    expect(withDiagram[0]?.content).toContain(validDiagram);
    expect(withDiagram[0]?.content).toContain("</current_diagram>");

    const without = buildMessages("rename Old to New", undefined);
    expect(without).toEqual([
      { role: "system", content: GENERATE_SYSTEM_PROMPT },
      { role: "user", content: "rename Old to New" },
    ]);
    expect(without[0]?.content).not.toContain("<current_diagram>");
    expect(buildMessages("rename Old to New", undefined, undefined, "")).toEqual(without);

    const repaired = buildMessages(
      "rename Old to New",
      { candidate: "not json", error: "bad" },
      undefined,
      validDiagram,
    );
    expect(repaired).toHaveLength(4);
    expect(repaired[0]?.content).toContain("<current_diagram>");
    expect(repaired[0]?.content).toContain(validDiagram);
  });

  it("0023-A4 0023-A5: a valid currentDiagram returns 200 and forwards <current_diagram> to upstream on initial and repair requests", async () => {
    const upstreamFetch = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            model: "sample-model-live",
            choices: [{ message: { content: '{"next_id":1,"shapes":[]}' } }],
            usage: { completion_tokens: 10 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const response = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "rename Old to New", currentDiagram: validDiagram }),
        }),
        sampleEnv,
      );
      expect(response.status).toBe(200);
      const [, firstInit] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      const firstBody = JSON.parse(firstInit.body as string) as {
        messages: Array<{ role: string; content: string }>;
      };
      const firstSystem = firstBody.messages[0]?.content ?? "";
      expect(firstSystem.startsWith(GENERATE_SYSTEM_PROMPT)).toBe(true);
      expect(firstSystem).toContain("<current_diagram>");
      expect(firstSystem).toContain(validDiagram);
      expect(firstSystem).toContain("</current_diagram>");
      expect(firstSystem).not.toContain("<occupied_area>");
      expect(firstBody.messages[1]?.content).toBe("rename Old to New");

      upstreamFetch.mockClear();
      const repaired = await handleRequest(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: "rename Old to New",
            repair: { candidate: "not json", error: "bad" },
            currentDiagram: validDiagram,
          }),
        }),
        sampleEnv,
      );
      expect(repaired.status).toBe(200);
      const [, repairInit] = upstreamFetch.mock.calls[0] as unknown as [string, RequestInit];
      const repairBody = JSON.parse(repairInit.body as string) as {
        messages: Array<{ role: string; content: string }>;
      };
      expect(repairBody.messages).toHaveLength(4);
      const repairSystem = repairBody.messages[0]?.content ?? "";
      expect(repairSystem).toContain("<current_diagram>");
      expect(repairSystem).toContain(validDiagram);
      expect(repairSystem).toContain("</current_diagram>");
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });
});

describe("Worker generation profiles (spec 0032)", () => {
  function okUpstream() {
    return vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            model: "upstream-model",
            choices: [{ message: { content: '{"next_id":1,"shapes":[]}' } }],
            usage: { completion_tokens: 10 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
  }

  async function postGenerate(body: unknown, targetEnv: Env): Promise<Response> {
    return handleRequest(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      targetEnv,
    );
  }

  it("0032-A2: resolves each profile key and configured default to model and effort, omitting effort for non-OpenAI hosts", async () => {
    const upstreamFetch = okUpstream();
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_DEFAULT_PROFILE: "luna-medium",
      };
      const cases = [
        { profile: "luna-medium", model: "gpt-6-luna", effort: "medium" },
        { profile: "luna-low", model: "gpt-6-luna", effort: "low" },
        { profile: "mini-low", model: "gpt-5.4-mini", effort: "low" },
      ] as const;
      for (const entry of cases) {
        const response = await postGenerate(
          { prompt: "draw a box", profile: entry.profile },
          sampleEnv,
        );
        expect(response.status).toBe(200);
        const [, init] = upstreamFetch.mock.calls[
          upstreamFetch.mock.calls.length - 1
        ] as unknown as [string, RequestInit];
        const payload = JSON.parse(init.body as string) as {
          model: string;
          reasoning_effort?: string;
        };
        expect(payload.model).toBe(entry.model);
        expect(payload.reasoning_effort).toBe(entry.effort);
      }

      // Absent profile resolves the configured default (and repair requests can carry their own key).
      const absentResponse = await postGenerate(
        { prompt: "draw a box" },
        { ...sampleEnv, AI_DEFAULT_PROFILE: "mini-low" },
      );
      expect(absentResponse.status).toBe(200);
      const [, absentInit] = upstreamFetch.mock.calls[
        upstreamFetch.mock.calls.length - 1
      ] as unknown as [string, RequestInit];
      const absentPayload = JSON.parse(absentInit.body as string) as {
        model: string;
        reasoning_effort?: string;
      };
      expect(absentPayload.model).toBe("gpt-5.4-mini");
      expect(absentPayload.reasoning_effort).toBe("low");

      const repairResponse = await postGenerate(
        { prompt: "draw a box", profile: "luna-low", repair: { candidate: "bad", error: "bad" } },
        sampleEnv,
      );
      expect(repairResponse.status).toBe(200);
      const [, repairInit] = upstreamFetch.mock.calls[
        upstreamFetch.mock.calls.length - 1
      ] as unknown as [string, RequestInit];
      const repairPayload = JSON.parse(repairInit.body as string) as {
        model: string;
        reasoning_effort?: string;
      };
      expect(repairPayload.model).toBe("gpt-6-luna");
      expect(repairPayload.reasoning_effort).toBe("low");

      // Non-OpenAI-compatible hosts receive the profile model id but no reasoning_effort.
      const otherHostResponse = await postGenerate(
        { prompt: "draw a box", profile: "luna-medium" },
        { ...sampleEnv, AI_BASE_URL: "https://compatible.example.test/v1" },
      );
      expect(otherHostResponse.status).toBe(200);
      const [, otherInit] = upstreamFetch.mock.calls[
        upstreamFetch.mock.calls.length - 1
      ] as unknown as [string, RequestInit];
      const otherPayload = JSON.parse(otherInit.body as string) as {
        model: string;
        reasoning_effort?: string;
      };
      expect(otherPayload.model).toBe("gpt-6-luna");
      expect(otherPayload.reasoning_effort).toBeUndefined();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0032-A2: unknown or non-string profiles return 400 before rate limit and upstream", async () => {
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const limit = vi.fn(() => Promise.resolve({ success: true }));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const sampleEnv: Env = {
        ...env,
        AI_API_KEY: "sample-not-a-real-key",
        AI_RATE_LIMIT: { limit },
      };
      for (const profile of ["gpt-6-luna", "bogus", 42, null, {}, []]) {
        const response = await postGenerate({ prompt: "draw a box", profile }, sampleEnv);
        expect(response.status, JSON.stringify(profile)).toBe(400);
        expect(parseJson(await response.text())).toEqual({ error: "Unknown generation profile" });
      }
      expect(limit).not.toHaveBeenCalled();
      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("0032-A2 0032-A3: invalid configured default fails 502 before upstream and AI_MODEL_ID is retired", async () => {
    const upstreamFetch = vi.fn(() => Promise.reject(new Error("must not be called")));
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", upstreamFetch);
    try {
      const { env } = envWithAsset("asset");
      const response = await postGenerate(
        { prompt: "draw a box" },
        {
          ...env,
          AI_API_KEY: "sample-not-a-real-key",
          AI_DEFAULT_PROFILE: "bogus-profile",
        },
      );
      expect(response.status).toBe(502);
      expect(parseJson(await response.text())).toEqual({
        error: "AI provider is not configured",
      });
      expect(upstreamFetch).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }

    const wrangler = readProjectFile("wrangler.jsonc");
    const previewsSection = wrangler.slice(wrangler.indexOf('"previews"'));
    expect(previewsSection).toContain('"AI_DEFAULT_PROFILE": "luna-medium"');
    expect(wrangler.match(/"AI_DEFAULT_PROFILE": "luna-medium"/g) ?? []).toHaveLength(2);
    expect(wrangler).not.toContain("AI_MODEL_ID");
    const envExample = readProjectFile(".env.example");
    expect(envExample).toContain("AI_DEFAULT_PROFILE=luna-medium");
    expect(envExample).not.toContain("AI_MODEL_ID");
  });

  it("0032-A5: spec 0006 is amended for profiles and documents the AI_DEFAULT_PROFILE=mini-low rollback", () => {
    const spec = readProjectFile("specs/0006-generate-from-a-prompt.md");
    expect(spec).toContain("Amended by spec 0032");
    expect(spec).toContain("AI_DEFAULT_PROFILE=mini-low");
    expect(spec).toContain("· {profile} · effort {effort}");
    expect(spec).not.toContain("AI_MODEL_ID");
  });
});
