// Tests for the coverage summary writer.
//
// The flags, the table and the missing-report note are what the CRAP job summary relies on; each
// is checked against a hand-built input.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  appendSummary,
  formatMissingSummary,
  formatSummary,
  parseArgs,
  readCoverageReport,
  readCoverageSummary,
  readCrapReport,
} from "./coverage-summary.mjs";

const summary = {
  statements: { pct: 85.12, covered: 170, total: 200 },
  branches: { pct: 75, covered: 30, total: 40 },
  functions: { pct: 90.5, covered: 19, total: 21 },
  lines: { pct: 84.4, covered: 168, total: 199 },
};

test("parseArgs accepts all flags and rejects unknown, missing and repeated values", () => {
  assert.deepEqual(
    parseArgs([
      "--summary-file",
      "out.md",
      "--crap-outcome",
      "success",
      "--crap-json",
      "coverage/crap.json",
      "--base",
      "origin/main",
      "--head",
      "abc123",
    ]),
    {
      summaryFile: "out.md",
      crapOutcome: "success",
      crapJson: "coverage/crap.json",
      base: "origin/main",
      head: "abc123",
    },
  );
  assert.deepEqual(parseArgs(["--crap-outcome", "skipped"]), {
    summaryFile: undefined,
    crapOutcome: "skipped",
    crapJson: undefined,
    base: undefined,
    head: "HEAD",
  });
  assert.throws(() => parseArgs(["--nope"]), /unknown argument `--nope`/u);
  assert.throws(() => parseArgs(["--summary-file"]), /--summary-file needs a value/u);
  assert.throws(() => parseArgs(["--summary-file", "--crap-outcome"]), /needs a value/u);
  assert.throws(() => parseArgs(["--summary-file", "a", "--summary-file", "b"]), /more than once/u);
  assert.throws(
    () => parseArgs(["--crap-outcome", "ok", "--crap-outcome", "fail"]),
    /more than once/u,
  );
});

test("formatSummary renders the four metrics and the CRAP outcome", () => {
  const markdown = formatSummary(summary, "success");

  assert.match(markdown, /## Coverage and CRAP/u);
  assert.match(markdown, /\| Metric \| Coverage \| Covered \/ Total \|/u);
  assert.match(markdown, /\| Statements \| 85\.12% \| 170 \/ 200 \|/u);
  assert.match(markdown, /\| Branches \| 75\.00% \| 30 \/ 40 \|/u);
  assert.match(markdown, /\| Functions \| 90\.50% \| 19 \/ 21 \|/u);
  assert.match(markdown, /\| Lines \| 84\.40% \| 168 \/ 199 \|/u);
  assert.match(markdown, /CRAP check outcome: `success`/u);
  assert.match(markdown, /coverage\/index\.html/u);
  assert.match(markdown, /coverage\/crap\.json/u);
  assert.match(markdown, /coverage-report/u);
});

test("formatSummary includes changed-file coverage and CRAP scores when provided", () => {
  const markdown = formatSummary(summary, "failure", {
    files: new Map([
      ["src/a.ts", summary],
      ["src/untouched.ts", summary],
    ]),
    changedPaths: new Set(["src/a.ts", "README.md"]),
    crapReport: {
      ok: false,
      errors: ["CRAP: `src/a.ts::big` is 42 and has no baseline entry"],
      ceiling: 30,
      scores: [
        { path: "src/a.ts", name: "big", cc: 12, coverage: 0.4, crap: 41.2 },
        { path: "src/a.ts", name: "clean", cc: 2, coverage: 1, crap: 2 },
        { path: "src/untouched.ts", name: "other", cc: 20, coverage: 0, crap: 420 },
      ],
    },
  });

  assert.match(markdown, /### Changed files/u);
  assert.match(markdown, /\| `src\/a\.ts` \| 85\.12% \| 75\.00% \| 90\.50% \| 84\.40% \|/u);
  assert.doesNotMatch(markdown, /src\/untouched\.ts/u);
  assert.match(markdown, /### CRAP scores/u);
  assert.match(markdown, /CRAP: `src\/a\.ts::big` is 42/u);
  assert.match(markdown, /\| `src\/a\.ts::big` \| 12 \| 40\.00% \| 41\.2 \|/u);
  assert.doesNotMatch(markdown, /src\/a\.ts::clean/u);
  assert.doesNotMatch(markdown, /src\/untouched\.ts::other/u);
});

test("formatSummary notes when no measured files or functions changed in the diff", () => {
  const markdown = formatSummary(summary, "success", {
    files: new Map([["src/a.ts", summary]]),
    changedPaths: new Set(["README.md"]),
    crapReport: {
      ok: true,
      errors: [],
      ceiling: 30,
      scores: [{ path: "src/a.ts", name: "big", cc: 12, coverage: 0.4, crap: 41.2 }],
    },
  });

  assert.match(markdown, /No measured source files changed in this diff\./u);
  assert.match(markdown, /No measured functions changed in this diff\./u);
});

test("readCoverageReport normalizes absolute keys to workspace-relative POSIX paths", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-summary-"));

  try {
    const dir = path.join(root, "coverage");
    fs.mkdirSync(dir);
    const absoluteFile = path.join(root, "src", "a.ts");
    fs.writeFileSync(
      path.join(dir, "coverage-summary.json"),
      JSON.stringify({ total: summary, [absoluteFile]: summary }),
      "utf8",
    );
    const report = readCoverageReport(root);
    assert.deepEqual(report.total, summary);
    assert.deepEqual(report.files.get("src/a.ts"), summary);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readCrapReport validates the CRAP JSON structure", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-summary-"));

  try {
    const file = path.join(root, "crap.json");
    fs.writeFileSync(file, JSON.stringify({ nope: true }), "utf8");
    assert.throws(() => readCrapReport(file), /missing ok, errors, or scores/u);

    const payload = { ok: true, errors: [], scores: [] };
    fs.writeFileSync(file, JSON.stringify(payload), "utf8");
    assert.deepEqual(readCrapReport(file), { ...payload, ceiling: 30 });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("formatSummary omits the CRAP line when no outcome or a blank one is given", () => {
  assert.doesNotMatch(formatSummary(summary), /CRAP check outcome/u);
  assert.doesNotMatch(formatSummary(summary, ""), /CRAP check outcome/u);
  assert.doesNotMatch(formatSummary(summary, "   "), /CRAP check outcome/u);
});

test("formatMissingSummary says the coverage report was not produced", () => {
  const markdown = formatMissingSummary("coverage/coverage-summary.json is missing");

  assert.match(markdown, /Coverage report was not produced/u);
  assert.match(markdown, /coverage-summary\.json is missing/u);
});

test("readCoverageSummary reads totals and rejects missing or invalid files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-summary-"));

  try {
    assert.throws(() => readCoverageSummary(root), /is missing/u);

    const dir = path.join(root, "coverage");
    fs.mkdirSync(dir);
    const file = path.join(dir, "coverage-summary.json");

    fs.writeFileSync(file, "{not json", "utf8");
    assert.throws(() => readCoverageSummary(root), SyntaxError);

    fs.writeFileSync(file, JSON.stringify({ total: {} }), "utf8");
    assert.throws(() => readCoverageSummary(root), /no valid `statements` total/u);

    fs.writeFileSync(file, JSON.stringify({ total: summary, "src/a.ts": summary }), "utf8");
    assert.deepEqual(readCoverageSummary(root), summary);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("appendSummary adds Markdown to an existing or new file", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-summary-"));
  const file = path.join(root, "step-summary.md");

  try {
    appendSummary(file, "## one\n");
    appendSummary(file, "## two\n");
    assert.equal(fs.readFileSync(file, "utf8"), "## one\n## two\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
