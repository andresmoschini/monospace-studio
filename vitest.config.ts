import { defineConfig, defineProject } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json"],
      reportsDirectory: "coverage",
      include: ["src/**/*.{ts,tsx}", "worker/**/*.ts", "shared/**/*.ts"],
      exclude: ["**/*.test.{ts,tsx}", "src/test/**", "src/vite-env.d.ts"],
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
