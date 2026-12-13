import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "./index.ts";
import type { Env } from "./index.ts";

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

    for (const path of ["/api", "/api/unknown", "/api/generate"]) {
      const response = await handleRequest(new Request(`http://localhost${path}`), env);
      expect(response.status).toBe(404);
      expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
      expect(parseJson(await response.text())).toEqual({ error: "Not found" });
    }
    expect(assetFetch).not.toHaveBeenCalled();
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
});
