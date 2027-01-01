import { defineConfig } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { injectAboutPreRenderHtml } from "./src/about/about-content.ts";

// Build-time pre-render: injects the same About content the React panel renders inside #root so
// crawlers and readers without JavaScript get the semantic HTML, headings, and links.
export function aboutPreRenderPlugin(): Plugin {
  return {
    name: "monospace-about-prerender",
    transformIndexHtml(html) {
      return injectAboutPreRenderHtml(html);
    },
  };
}

export default defineConfig({
  plugins: [react(), aboutPreRenderPlugin()],
  // The wasm-bindgen glue and the .wasm instance import each other, so they must stay a single
  // module instance. Letting Vite optimize this dependency copies the glue into the optimizer's
  // bundle while the instance keeps importing the original file, and the copy's `wasm` is never the
  // one the instance reads. Excluding the package serves its files as written, which is the shape
  // the glue expects.
  optimizeDeps: {
    exclude: ["monospace-wasm"],
  },
  // Same-origin local development: the Vite server serves the app and proxies `/api` to the
  // Worker running under `npm run dev:worker` on port 8787.
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
});
