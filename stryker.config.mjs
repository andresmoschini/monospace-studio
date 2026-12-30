// Mutation testing, scoped small on purpose.
//
// Vitest says a line was executed; a mutation run says a test would notice if that line were
// wrong. It is slow — one test run per mutant — so this configuration mutates only the quick,
// dependency-free modules by default. `tools/checks/mutation-sample.mjs` narrows `mutate` further
// to the ranges a pull request changed, or to one `file:start-end` block.
//
// `coverageAnalysis: "perTest"` lets the runner execute only the tests that covered a mutant, and
// `ignoreStatic` skips mutants nothing can reach. The `vitest` runner runs the repository's own
// `vitest.config.ts`; its two projects (`app` in jsdom, `worker` in node) stay as they are.
export default {
  testRunner: "vitest",
  coverageAnalysis: "perTest",
  ignoreStatic: true,
  mutate: ["src/editing/z-order.ts", "worker/config.ts"],
  tempDirName: ".stryker-tmp",
  reporters: ["clear-text", "progress-append-only", "json", "html"],
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  htmlReporter: { fileName: "reports/mutation/mutation.html" },
  // `break: null` disables threshold failures, which is the documented way to make the run
  // advisory: the sampler classifies the score, so Stryker must not fail the process first.
  thresholds: { high: 90, low: 80, break: null },
  concurrency: 2,
  timeoutMS: 30000,
  vitest: { configFile: "vitest.config.ts" },
};
