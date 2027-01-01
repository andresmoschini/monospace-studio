import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

// Pure modules: no DOM, network or React runtime usage. Every future pure
// module joins this single list in the same commit that creates it, and the
// purity block below is enforced against exactly this list.
const PURE_MODULES = [
  "src/about/about-content.ts",
  "src/canvas/camera.ts",
  "src/canvas/complete-text.ts",
  "src/canvas/connector-snap.ts",
  "src/canvas/geometry.ts",
  "src/canvas/pointer-creation.ts",
  "src/canvas/pointer-machine.ts",
  "src/canvas/pointer-overlay.ts",
  "src/canvas/rulers.ts",
  "src/canvas/selection.ts",
  "src/canvas/viewport-outcome.ts",
  "src/editing/connector-commands.ts",
  "src/editing/connector-endpoint.ts",
  "src/editing/create-shape.ts",
  "src/editing/resize-shape.ts",
  "src/editing/z-order.ts",
  "src/generation/candidate.ts",
  "src/generation/diagnostics.ts",
  "src/session/picture-geometry.ts",
  "src/share/url-codec.ts",
  "src/workspace/connector-endpoint-options.ts",
  "src/workspace/ai-prompt-config.ts",
  "src/workspace/shortcut-bindings.ts",
  "src/workspace/workspace-view-model.ts",
];

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      ".wrangler/**",
      ".stryker-tmp/**",
      "reports/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  // Type-aware rules, scoped to the files a tsconfig actually includes: `src/` (tsconfig.app),
  // `worker/` (tsconfig.worker), the Node-side configs and the gate's own JavaScript
  // (tsconfig.node, `allowJs` + `checkJs`).
  // Anything else — the OpenCode plugins under Bun, say — keeps the untyped `recommended` above:
  // a type-aware rule over a file no project includes fails for the missing project, not for the
  // code, and that is a second way to say nothing.
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: [
      "src/**/*.{ts,tsx}",
      "shared/**/*.ts",
      "worker/**/*.ts",
      "tools/**/*.mjs",
      "*.config.{ts,mjs}",
    ],
  })),
  {
    files: [
      "src/**/*.{ts,tsx}",
      "shared/**/*.ts",
      "worker/**/*.ts",
      "tools/**/*.mjs",
      "*.config.{ts,mjs}",
    ],
    languageOptions: {
      parserOptions: { projectService: true },
    },
  },
  reactHooks.configs.flat.recommended,
  reactRefresh.configs.vite,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    // The gate and its helpers, the Vite and Vitest configs: Node programs, not browser code.
    files: ["tools/**/*.mjs", "*.config.{ts,mjs}"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // OpenCode plugins run inside OpenCode's Bun runtime, not under Node.
    files: [".opencode/**/*.js"],
    languageOptions: {
      globals: {
        ...globals.node,
        Bun: "readonly",
      },
    },
  },
  {
    // Tests render components and assert on them; they export nothing for Fast Refresh to keep.
    files: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  {
    // A test runner owns the promise a top-level `test()`/`it()` call returns: registration is
    // the statement, and the runner awaits the callback (and so its failures) itself. Nothing is
    // being forgotten here, which is what `no-floating-promises` exists to catch elsewhere.
    files: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts", "tools/**/*.test.mjs"],
    rules: {
      "@typescript-eslint/no-floating-promises": "off",
    },
  },
  // Single value import of the package: the MonospaceSession name only in the adapter.
  // Tests stay exempt (real-package acceptance); the adapter itself turns the rule off below.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "monospace-wasm",
              importNames: ["MonospaceSession"],
              message:
                "Import MonospaceSession only in src/session/wasm-session.ts; use the DiagramSession port.",
            },
          ],
        },
      ],
    },
  },
  // Package type imports only through the port re-export.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/session/diagram-session.ts",
      "src/session/wasm-session.ts",
      "src/**/*.test.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "monospace-wasm",
              allowTypeImports: false,
              message: "Import monospace-wasm types from src/session/diagram-session.ts.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/session/wasm-session.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: PURE_MODULES,
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "window", message: "Pure modules must not use DOM or runtime globals." },
        { name: "document", message: "Pure modules must not use DOM or runtime globals." },
        { name: "navigator", message: "Pure modules must not use DOM or runtime globals." },
        { name: "fetch", message: "Pure modules must not use DOM or runtime globals." },
        { name: "location", message: "Pure modules must not use DOM or runtime globals." },
        { name: "localStorage", message: "Pure modules must not use DOM or runtime globals." },
        { name: "sessionStorage", message: "Pure modules must not use DOM or runtime globals." },
        { name: "history", message: "Pure modules must not use DOM or runtime globals." },
        { name: "alert", message: "Pure modules must not use DOM or runtime globals." },
        { name: "XMLHttpRequest", message: "Pure modules must not use DOM or runtime globals." },
        { name: "WebSocket", message: "Pure modules must not use DOM or runtime globals." },
        {
          name: "requestAnimationFrame",
          message: "Pure modules must not use DOM or runtime globals.",
        },
        {
          name: "cancelAnimationFrame",
          message: "Pure modules must not use DOM or runtime globals.",
        },
        { name: "DOMParser", message: "Pure modules must not use DOM or runtime globals." },
        { name: "getComputedStyle", message: "Pure modules must not use DOM or runtime globals." },
        { name: "globalThis", message: "Pure modules must not use DOM or runtime globals." },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "monospace-wasm",
                "react",
                "react-dom",
                "**/measure.ts",
                "**/wasm-session.ts",
              ],
              message:
                "Pure modules must not import the session adapter, DOM measurement or React.",
            },
          ],
        },
      ],
    },
  },
);
