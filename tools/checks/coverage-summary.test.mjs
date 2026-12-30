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
  readCoverageSummary,
} from "./coverage-summary.mjs";

const summary = {
  statements: { pct: 85.12, covered: 170, total: 200 },
  branches: { pct: 75, covered: 30, total: 40 },
  functions: { pct: 90.5, covered: 19, total: 21 },
  lines: { pct: 84.4, covered: 168, total: 199 },
};

test("parseArgs accepts both flags and rejects unknown, missing and repeated values", () => {
  assert.deepEqual(parseArgs(["--summary-file", "out.md", "--crap-outcome", "success"]), {
    summaryFile: "out.md",
    crapOutcome: "success",
  });
  assert.deepEqual(parseArgs(["--crap-outcome", "skipped"]), {
    summaryFile: undefined,
    crapOutcome: "skipped",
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

  assert.match(markdown, /## Coverage/u);
  assert.match(markdown, /\| Metric \| Coverage \| Covered \/ Total \|/u);
  assert.match(markdown, /\| Statements \| 85\.12% \| 170 \/ 200 \|/u);
  assert.match(markdown, /\| Branches \| 75\.00% \| 30 \/ 40 \|/u);
  assert.match(markdown, /\| Functions \| 90\.50% \| 19 \/ 21 \|/u);
  assert.match(markdown, /\| Lines \| 84\.40% \| 168 \/ 199 \|/u);
  assert.match(markdown, /CRAP check outcome: `success`/u);
  assert.match(markdown, /coverage\/index\.html/u);
  assert.match(markdown, /coverage-report/u);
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
