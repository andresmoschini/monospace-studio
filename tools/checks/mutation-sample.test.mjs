// Tests for the diff-scoped mutation sampler.
//
// The diff parser, the deterministic sampling and the report summary are the parts that decide
// what gets mutated and what the run claims; each is checked against a hand-built input.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  appendSummary,
  buildStrykerArgs,
  chunkRanges,
  DEFAULT_MAX_LINES,
  formatAnnotation,
  formatEmptySummary,
  formatFailureSummary,
  formatMutantDetail,
  formatSummary,
  formatZeroMutantsSummary,
  hashSeed,
  isEligible,
  limitRanges,
  markdownCell,
  parseArgs,
  parseDiff,
  parseMutateSpec,
  sampleRanges,
  strykerEnv,
  summarize,
} from "./mutation-sample.mjs";

/** A scope for the formatting tests. */
const scope = {
  mode: /** @type {"diff" | "mutate"} */ ("diff"),
  base: "origin/main",
  head: "HEAD",
  seed: "test-seed",
  maxRanges: 30,
  maxLines: 60,
  eligibleCount: 5,
  sampledCount: 1,
};

test("isEligible accepts product sources and rejects tests, helpers and other files", () => {
  assert.equal(isEligible("src/editing/z-order.ts"), true);
  assert.equal(isEligible("worker/config.ts"), true);
  assert.equal(isEligible("shared/generate-contract.ts"), true);
  assert.equal(isEligible("src/editing/z-order.test.ts"), false);
  assert.equal(isEligible("src/test/support/sample-session.ts"), false);
  assert.equal(isEligible("src/vite-env.d.ts"), false);
  assert.equal(isEligible("docs/architecture.md"), false);
  assert.equal(isEligible("src/index.css"), false);
});

test("parseArgs rejects an unknown flag, a missing value and a repeated single value", () => {
  assert.throws(() => parseArgs(["--mutate"]), /--mutate needs a value/u);
  assert.throws(() => parseArgs(["--base", "--head", "x"]), /--base needs a value/u);
  assert.throws(() => parseArgs(["--seed", "a", "--seed", "b"]), /more than once/u);
  assert.throws(() => parseArgs(["--nope"]), /unknown argument `--nope`/u);
});

test("parseArgs rejects a max-ranges that is not a positive whole number", () => {
  assert.throws(() => parseArgs(["--max-ranges", "0"]), /positive whole number/u);
  assert.throws(() => parseArgs(["--max-ranges", "-3"]), /positive whole number/u);
  assert.throws(() => parseArgs(["--max-ranges", "many"]), /positive whole number/u);
  assert.equal(parseArgs(["--max-ranges", "7"]).maxRanges, 7);
});

test("parseArgs validates --max-lines and defaults it only in diff mode", () => {
  assert.throws(
    () => parseArgs(["--base", "origin/main", "--max-lines", "0"]),
    /positive whole number/u,
  );
  assert.throws(
    () => parseArgs(["--base", "origin/main", "--max-lines", "-3"]),
    /positive whole number/u,
  );
  assert.throws(
    () => parseArgs(["--base", "origin/main", "--max-lines", "many"]),
    /positive whole number/u,
  );
  assert.equal(parseArgs(["--base", "origin/main"]).maxLines, DEFAULT_MAX_LINES);
  assert.equal(parseArgs(["--mutate", "src/a.ts:1-5"]).maxLines, undefined);
  assert.equal(parseArgs(["--mutate", "src/a.ts:1-5", "--max-lines", "12"]).maxLines, 12);
  assert.equal(parseArgs(["--base", "origin/main", "--max-lines", "12"]).maxLines, 12);
});

test("parseArgs collects every --mutate range", () => {
  const options = parseArgs(["--mutate", "src/a.ts:1-5", "--mutate", "worker/b.ts:6-10"]);

  assert.deepEqual(options.ranges, [
    { path: "src/a.ts", start: 1, end: 5 },
    { path: "worker/b.ts", start: 6, end: 10 },
  ]);
});

test("parseArgs defaults the head ref and reads the explicit one", () => {
  assert.equal(parseArgs(["--base", "origin/main"]).head, "HEAD");
  assert.equal(parseArgs(["--base", "origin/main", "--head", "abc123"]).head, "abc123");
});

test("parseMutateSpec reads a focal range and rejects malformed input", () => {
  assert.deepEqual(parseMutateSpec("src/App.tsx:10-20"), {
    path: "src/App.tsx",
    start: 10,
    end: 20,
  });
  // A bare path mutates the whole file, which Stryker accepts natively.
  assert.deepEqual(parseMutateSpec("src/generation/diagnostics.ts"), {
    path: "src/generation/diagnostics.ts",
  });
  assert.throws(() => parseMutateSpec("src/App.tsx:20-10"), /invalid line range/u);
});

test("parseDiff keeps eligible added-line ranges, merges neighbors and ignores other files", () => {
  const diff = [
    "diff --git a/src/editing/z-order.ts b/src/editing/z-order.ts",
    "--- a/src/editing/z-order.ts",
    "+++ b/src/editing/z-order.ts",
    "@@ -10,0 +11,2 @@",
    "+one",
    "+two",
    "@@ -20,1 +13,2 @@",
    "+three",
    "+four",
    "diff --git a/README.md b/README.md",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -1,0 +2,3 @@",
    "+text",
    "",
  ].join("\n");

  assert.deepEqual(parseDiff(diff), [{ path: "src/editing/z-order.ts", start: 11, end: 14 }]);
});

test("parseDiff keeps a hunk whose added line starts with two plus signs", () => {
  const diff = ["+++ b/src/a.ts", "@@ -1,0 +2,3 @@", "+++ not a header", "+more", "+more", ""].join(
    "\n",
  );

  assert.deepEqual(parseDiff(diff), [{ path: "src/a.ts", start: 2, end: 4 }]);
});

test("parseDiff ignores a deletion-only hunk", () => {
  const diff = ["+++ b/src/config.ts", "@@ -5,3 +4,0 @@", "-gone", "-gone", "-gone", ""].join("\n");

  assert.deepEqual(parseDiff(diff), []);
});

test("parseDiff splits a large added hunk into bounded windows", () => {
  const diff = [
    "+++ b/src/a.ts",
    "@@ -0,0 +1,45 @@",
    ...Array.from({ length: 45 }, () => "+line"),
    "",
  ].join("\n");

  assert.deepEqual(parseDiff(diff), [
    { path: "src/a.ts", start: 1, end: 20 },
    { path: "src/a.ts", start: 21, end: 40 },
    { path: "src/a.ts", start: 41, end: 45 },
  ]);
});

test("chunkRanges splits large ranges and keeps small and whole-file ranges", () => {
  assert.deepEqual(chunkRanges([{ path: "src/a.ts", start: 1, end: 45 }]), [
    { path: "src/a.ts", start: 1, end: 20 },
    { path: "src/a.ts", start: 21, end: 40 },
    { path: "src/a.ts", start: 41, end: 45 },
  ]);
  assert.deepEqual(chunkRanges([{ path: "src/a.ts", start: 1, end: 5 }, { path: "src/b.ts" }]), [
    { path: "src/a.ts", start: 1, end: 5 },
    { path: "src/b.ts" },
  ]);
});

test("limitRanges respects the line budget and trims an oversized first range", () => {
  const ranges = [
    { path: "src/a.ts", start: 1, end: 20 },
    { path: "src/a.ts", start: 21, end: 40 },
    { path: "src/a.ts", start: 41, end: 60 },
  ];

  assert.deepEqual(limitRanges(ranges, 45), ranges.slice(0, 2));
  // A smaller range later in the order still fills the remaining line budget.
  assert.deepEqual(limitRanges([...ranges, { path: "src/b.ts", start: 1, end: 5 }], 45), [
    ranges[0],
    ranges[1],
    { path: "src/b.ts", start: 1, end: 5 },
  ]);
  assert.deepEqual(limitRanges(ranges, 20), ranges.slice(0, 1));
  assert.deepEqual(limitRanges(ranges, 10), [{ path: "src/a.ts", start: 1, end: 10 }]);
  assert.deepEqual(limitRanges([{ path: "src/a.ts", start: 1, end: 100 }], 30), [
    { path: "src/a.ts", start: 1, end: 30 },
  ]);
  assert.deepEqual(limitRanges(ranges, undefined), ranges);
  assert.deepEqual(
    limitRanges([{ path: "src/a.ts" }, { path: "src/b.ts", start: 1, end: 5 }], 10),
    [{ path: "src/a.ts" }],
  );
});

test("buildStrykerArgs passes every range in one comma-joined --mutate", () => {
  assert.deepEqual(
    buildStrykerArgs([
      { path: "src/a.ts", start: 1, end: 5 },
      { path: "worker/b.ts", start: 6, end: 10 },
      { path: "shared/c.ts", start: 11, end: 15 },
    ]),
    ["run", "--mutate", "src/a.ts:1-5,worker/b.ts:6-10,shared/c.ts:11-15"],
  );
  // Stryker keeps only the last value of a repeated flag, so one flag is the only safe form.
  assert.equal(buildStrykerArgs([{ path: "src/a.ts", start: 1, end: 5 }]).length, 3);
  // A whole-file range goes without a line suffix.
  assert.deepEqual(buildStrykerArgs([{ path: "src/a.ts" }]), ["run", "--mutate", "src/a.ts"]);
});

test("sampleRanges is bounded and deterministic for a seed", () => {
  const ranges = Array.from({ length: 10 }, (_unused, index) => ({
    path: "src/a.ts",
    start: index * 10 + 1,
    end: index * 10 + 5,
  }));

  const first = sampleRanges(ranges, 3, "seed-a");
  const second = sampleRanges(ranges, 3, "seed-a");

  assert.equal(first.length, 3);
  assert.deepEqual(first, second);
  for (const range of first) {
    assert.ok(ranges.some((candidate) => candidate.start === range.start));
  }

  // Under the bound, every range is used.
  assert.deepEqual(sampleRanges(ranges.slice(0, 2), 3, "seed-a"), ranges.slice(0, 2));
});

test("sampleRanges shuffles before applying maxLines so later files are not starved", () => {
  // Eight ranges (160 lines total) stay under maxRanges=30, yet exceed maxLines=60. Without
  // shuffling before the line cap, only `src/a.ts` would ever be picked.
  const ranges = [
    { path: "src/a.ts", start: 1, end: 20 },
    { path: "src/a.ts", start: 21, end: 40 },
    { path: "src/a.ts", start: 41, end: 60 },
    { path: "src/a.ts", start: 61, end: 80 },
    { path: "worker/w.ts", start: 1, end: 20 },
    { path: "worker/w.ts", start: 21, end: 40 },
    { path: "worker/w.ts", start: 41, end: 60 },
    { path: "worker/w.ts", start: 61, end: 80 },
  ];

  const sampled = sampleRanges(ranges, 30, "pr-123-seed", 60);
  const totalLines = sampled.reduce(
    (sum, range) => sum + ((range.end ?? 0) - (range.start ?? 0) + 1),
    0,
  );

  assert.equal(totalLines, 60);
  assert.deepEqual(sampled, sampleRanges(ranges, 30, "pr-123-seed", 60));
  // Across several seeds, later files must appear rather than always sticking to `src/a.ts`.
  const seeds = ["seed-1", "seed-2", "seed-3", "seed-4", "seed-5"];
  const pickedWorker = seeds.some((seed) =>
    sampleRanges(ranges, 30, seed, 60).some((range) => range.path === "worker/w.ts"),
  );
  assert.equal(pickedWorker, true);
});

test("hashSeed is stable and 32-bit", () => {
  assert.equal(hashSeed("abc"), hashSeed("abc"));
  assert.notEqual(hashSeed("abc"), hashSeed("abd"));
  assert.ok(hashSeed("abc") <= 0xffffffff);
});

test("summarize counts killed and survivors and classifies the sample", () => {
  const report = {
    files: {
      "src/a.ts": {
        mutants: [
          { mutatorName: "ArithmeticOperator", status: "Killed" },
          { mutatorName: "BooleanLiteral", status: "Survived" },
          { mutatorName: "ConditionalExpression", status: "NoCoverage" },
          { mutatorName: "StringLiteral", status: "Timeout" },
          { mutatorName: "ArrayDeclaration", status: "CompileError" },
          { mutatorName: "BlockStatement", status: "Ignored" },
          { mutatorName: "ObjectLiteral", status: "RuntimeError" },
          { mutatorName: "MethodExpression", status: "Pending" },
        ],
      },
    },
  };

  const summary = summarize(report);

  assert.equal(summary.killed, 2);
  assert.equal(summary.total, 4);
  assert.equal(summary.survivors.length, 2);
  assert.deepEqual(summary.statusCounts, { Killed: 1, Timeout: 1, Survived: 1, NoCoverage: 1 });
  assert.deepEqual(summary.nonScoring, {
    CompileError: 1,
    Ignored: 1,
    RuntimeError: 1,
    Pending: 1,
  });
  // Each survivor carries the file it came from, which the report keys by path.
  assert.deepEqual(
    summary.survivors.map((survivor) => survivor.file),
    ["src/a.ts", "src/a.ts"],
  );
  // 2 of 4 is too small a sample to condemn, which is the point of the interval.
  assert.equal(summary.verdict, "INCONCLUSIVE");

  const allSurvived = summarize({
    files: {
      "src/a.ts": {
        mutants: [
          { mutatorName: "A", status: "Survived" },
          { mutatorName: "B", status: "Survived" },
          { mutatorName: "C", status: "Survived" },
          { mutatorName: "D", status: "Survived" },
        ],
      },
    },
  });
  assert.equal(allSurvived.verdict, "NO-GO");
});

test("formatSummary names the scope, counts, interval and survivors", () => {
  const markdown = formatSummary(
    [{ path: "src/a.ts", start: 1, end: 4 }],
    {
      killed: 9,
      total: 10,
      survivors: [
        {
          file: "src/a.ts",
          mutatorName: "BooleanLiteral",
          status: "Survived",
          location: { start: { line: 3, column: 7 } },
          replacement: "true | false\nnext",
        },
      ],
      verdict: "INCONCLUSIVE",
      low: 0.6,
      high: 0.98,
      score: 0.9,
      statusCounts: { Killed: 8, Timeout: 1, Survived: 1 },
      nonScoring: { Ignored: 2 },
    },
    scope,
  );

  assert.match(markdown, /Mutation sampling/u);
  assert.match(markdown, /\*\*Verdict: INCONCLUSIVE\*\* — advisory/u);
  assert.match(markdown, /- Mode: diff/u);
  assert.match(markdown, /- Base: `origin\/main`/u);
  assert.match(markdown, /- Head: `HEAD`/u);
  assert.match(markdown, /- Seed: `test-seed`/u);
  assert.match(markdown, /- Ranges: 1 sampled of 5 eligible/u);
  assert.match(markdown, /- Limits: 30 ranges, 60 lines/u);
  assert.match(markdown, /Mutants detected: 9 of 10/u);
  assert.match(markdown, /Non-scoring mutants: Ignored: 2/u);
  assert.match(markdown, /\| `src\/a\.ts` \| 1–4 \|/u);
  assert.match(
    markdown,
    /\| `src\/a\.ts:3:7` \| Survived \| BooleanLiteral \| `true \\\| false next` \|/u,
  );
  assert.doesNotMatch(markdown, /^- Verdict:/mu);
  assert.match(markdown, /`reports\/mutation\/mutation\.html`/u);
  assert.match(markdown, /`reports\/mutation\/mutation\.json`/u);
});

test("formatSummary renders a whole-file range as all lines", () => {
  const markdown = formatSummary(
    [{ path: "src/a.ts" }],
    {
      killed: 1,
      total: 1,
      survivors: [],
      verdict: "INCONCLUSIVE",
      low: 0.2,
      high: 1,
      score: 1,
      statusCounts: { Killed: 1 },
      nonScoring: {},
    },
    scope,
  );

  assert.match(markdown, /\| `src\/a\.ts` \| all \|/u);
});

test("formatEmptySummary says the diff had nothing to mutate and shows the scope", () => {
  const markdown = formatEmptySummary({ ...scope, sampledCount: 0 });

  assert.match(markdown, /Nothing was mutated/u);
  assert.match(markdown, /no eligible changed ranges/u);
  assert.match(markdown, /origin\/main/u);
  assert.match(markdown, /No Stryker report was produced/u);
});

test("formatZeroMutantsSummary omits score and interval and reports non-scoring counts", () => {
  const markdown = formatZeroMutantsSummary(
    [{ path: "src/a.ts", start: 1, end: 4 }],
    {
      killed: 0,
      total: 0,
      survivors: [],
      verdict: "INCONCLUSIVE",
      low: 0,
      high: 1,
      score: 0,
      statusCounts: {},
      nonScoring: { Ignored: 3, CompileError: 1 },
    },
    scope,
  );

  assert.match(markdown, /No valid mutants were produced or evaluated/u);
  assert.doesNotMatch(markdown, /Score:/u);
  assert.doesNotMatch(markdown, /Wilson 95%:/u);
  assert.match(markdown, /Ignored: 3, CompileError: 1/u);
  assert.match(markdown, /\| `src\/a\.ts` \| 1–4 \|/u);
  assert.match(markdown, /mutation\.html/u);
});

test("formatFailureSummary includes the error and scope when known", () => {
  const markdown = formatFailureSummary("Stryker exited with status 1", scope);

  assert.match(markdown, /Mutation sampling failed/u);
  assert.match(markdown, /Stryker exited with status 1/u);
  assert.match(markdown, /- Seed: `test-seed`/u);
  assert.doesNotMatch(formatFailureSummary("boom"), /### Scope/u);
});

test("formatAnnotation escapes workflow command characters", () => {
  const message = ["bad 100%", "next"].join("\n");
  assert.equal(
    formatAnnotation("warning", message),
    "::warning title=Mutation sampling::bad 100%25%0A" + "next",
  );
});

test("strykerEnv disables GITHUB_ACTIONS without mutating the input or dropping CI", () => {
  const inherited = { GITHUB_ACTIONS: "true", CI: "true", PATH: "/usr/bin" };
  const child = strykerEnv(inherited);

  assert.equal(child.GITHUB_ACTIONS, "false");
  assert.equal(child.CI, "true");
  assert.equal(child.PATH, "/usr/bin");
  assert.equal(inherited.GITHUB_ACTIONS, "true");
});

test("formatMutantDetail wraps replacements in safe code spans and labels empty ones", () => {
  assert.equal(formatMutantDetail(""), "(empty)");
  assert.equal(formatMutantDetail("   \n  "), "(empty)");
  assert.equal(formatMutantDetail("<Tag />"), "`<Tag />`");
  assert.equal(formatMutantDetail("`a` | ``b``"), "``` `a` \\| ``b`` ```");
});

test("formatSummary shows (empty) for an empty replacement and — when detail is absent", () => {
  const markdown = formatSummary(
    [{ path: "src/a.ts", start: 1, end: 4 }],
    {
      killed: 0,
      total: 2,
      survivors: [
        {
          file: "src/a.ts",
          mutatorName: "BlockStatement",
          status: "Survived",
          location: { start: { line: 2 } },
          replacement: "",
        },
        {
          file: "src/a.ts",
          mutatorName: "ConditionalExpression",
          status: "NoCoverage",
          location: { start: { line: 3 } },
        },
      ],
      verdict: "NO-GO",
      low: 0,
      high: 0.65,
      score: 0,
      statusCounts: { Survived: 1, NoCoverage: 1 },
      nonScoring: {},
    },
    scope,
  );

  assert.match(markdown, /\| `src\/a\.ts:2` \| Survived \| BlockStatement \| \(empty\) \|/u);
  assert.match(markdown, /\| `src\/a\.ts:3` \| NoCoverage \| ConditionalExpression \| — \|/u);
});

test("markdownCell collapses newlines and escapes pipes", () => {
  assert.equal(markdownCell("a | b\nc\r\nd"), "a \\| b c d");
});

test("appendSummary adds Markdown to the file GitHub appends to", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mutation-"));
  const file = path.join(root, "step-summary.md");

  try {
    appendSummary(file, "## one\n");
    appendSummary(file, "## two\n");
    assert.equal(fs.readFileSync(file, "utf8"), "## one\n## two\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
