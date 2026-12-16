import type { Env } from "./config.ts";
import { handleGenerate, jsonResponse } from "./handler.ts";

export type { Env } from "./config.ts";

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/api/health") {
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "GET" });
    }
    return jsonResponse({ ok: true }, 200);
  }

  if (url.pathname === "/api/generate") {
    return handleGenerate(request, env);
  }

  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return jsonResponse({ error: "Not found" }, 404);
  }

  return env.ASSETS.fetch(request);
}

export default { fetch: handleRequest } satisfies ExportedHandler<Env>;
