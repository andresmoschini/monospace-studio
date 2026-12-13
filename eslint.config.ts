import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/**", "coverage/**", "node_modules/**", ".wrangler/**"],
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
    files: ["src/**/*.{ts,tsx}", "worker/**/*.ts", "tools/**/*.mjs", "*.config.ts"],
  })),
  {
    files: ["src/**/*.{ts,tsx}", "worker/**/*.ts", "tools/**/*.mjs", "*.config.ts"],
    languageOptions: {
      parserOptions: { projectService: true },
    },
  },
  {
    // The Worker runs on the Cloudflare runtime, whose globals come from
    // `@cloudflare/workers-types` rather than from a browser or Node `globals` entry.
    files: ["worker/**/*.ts"],
    languageOptions: {
      globals: {
        Request: "readonly",
        Response: "readonly",
      },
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
    files: ["tools/**/*.mjs", "*.config.ts"],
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
);
