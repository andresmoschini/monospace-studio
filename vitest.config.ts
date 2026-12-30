import { defineConfig, defineProject } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json", "json-summary", "html"],
      reportsDirectory: "coverage",
      // Still try to write the reports when a test fails, so the artifact and summary show the gap.
      reportOnFailure: true,
      // The same extensions and directories `tools/checks/ast-metrics.mjs` measures: a measured file
      // that the report does not cover counts as 0%, so a missing extension would fail the check.
      include: [
        "src/**/*.{ts,tsx,mts,cts,js,jsx,mjs}",
        "shared/**/*.{ts,tsx,mts,cts,js,jsx,mjs}",
        "worker/**/*.{ts,tsx,mts,cts,js,jsx,mjs}",
      ],
      exclude: ["**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs}", "src/test/**", "**/*.d.ts"],
    },
    projects: [
      defineProject({
        plugins: [react()],
        test: {
          name: "app",
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
        },
      }),
      defineProject({
        test: {
          name: "worker",
          environment: "node",
          include: ["worker/**/*.test.ts"],
        },
      }),
    ],
  },
});
