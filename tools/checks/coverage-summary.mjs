// Coverage summary for the CRAP workflow's job summary.
//
// `vitest run --coverage` writes `coverage/coverage-summary.json` through `json-summary` and the
// browsable per-file report through `html`. This script turns the totals into a short Markdown
// table and notes where the full report lives. It never fails the step on a missing report: the
// coverage or CRAP step owns that failure, so a later summary is still written.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { workspaceRoot } from "./ast-metrics.mjs";

/** The summary V8 coverage writes through `json-summary`, relative to the root. */
export const COVERAGE_SUMMARY_FILE = "coverage/coverage-summary.json";

/** The browsable report `html` writes, relative to the root. */
export const COVERAGE_HTML_FILE = "coverage/index.html";

/** Metrics shown in the summary table, in display order. */
const METRICS = [
  ["statements", "Statements"],
  ["branches", "Branches"],
  ["functions", "Functions"],
  ["lines", "Lines"],
];

/**
 * @typedef {{pct: number, covered: number, total: number}} MetricTotal
 * @typedef {{statements: MetricTotal, branches: MetricTotal, functions: MetricTotal,
 *   lines: MetricTotal}} CoverageSummary
 * @typedef {{summaryFile: string | undefined, crapOutcome: string | undefined}} Options
 */

/** Flags this script takes with one value. */
const VALUE_FLAGS = new Set(["--summary-file", "--crap-outcome"]);

/**
 * Parses the flags this script accepts.
 *
 * A misspelt flag, a repeated single-value flag, or a flag whose value is missing or is itself a
 * flag is an error rather than a silently ignored argument.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {Options} The options.
 * @throws {Error} When a flag or its value is not valid.
 */
export function parseArgs(argv) {
  /** @type {Map<string, string>} */
  const values = new Map();

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!VALUE_FLAGS.has(arg)) {
      throw new Error(`unknown argument \`${arg}\`; expected --summary-file or --crap-outcome`);
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${arg} needs a value`);
    }
    if (values.has(arg)) {
      throw new Error(`${arg} was passed more than once`);
    }
    values.set(arg, value);
    index += 1;
  }

  return {
    summaryFile: values.get("--summary-file"),
    crapOutcome: values.get("--crap-outcome"),
  };
}

/**
 * Reads the coverage summary JSON.
 *
 * @param {string} root Workspace root.
 * @returns {CoverageSummary} The `total` entry.
 * @throws {Error} When the file is missing, unreadable, invalid JSON or lacks its totals.
 */
export function readCoverageSummary(root) {
  const file = path.join(root, COVERAGE_SUMMARY_FILE);
  if (!fs.existsSync(file)) {
    throw new Error(`${COVERAGE_SUMMARY_FILE} is missing`);
  }
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const total = /** @type {{total?: unknown}} */ (parsed)?.total;
  if (total === null || typeof total !== "object") {
    throw new Error(`${COVERAGE_SUMMARY_FILE} has no \`total\` entry`);
  }
  const raw = /** @type {Record<string, unknown>} */ (total);
  for (const [key] of METRICS) {
    const entry = /** @type {{pct?: unknown, covered?: unknown, total?: unknown}} | undefined */ (
      raw[key]
    );
    if (
      entry === undefined ||
      typeof entry.pct !== "number" ||
      typeof entry.covered !== "number" ||
      typeof entry.total !== "number"
    ) {
      throw new Error(`${COVERAGE_SUMMARY_FILE} has no valid \`${key}\` total`);
    }
  }
  return /** @type {CoverageSummary} */ (raw);
}

/**
 * Formats one metric's percentage.
 *
 * @param {number} pct Coverage percentage.
 * @returns {string} Percentage with two decimals.
 */
function formatPct(pct) {
  return `${pct.toFixed(2)}%`;
}

/**
 * Formats the coverage summary as Markdown for a step summary.
 *
 * @param {CoverageSummary} summary The `total` entry.
 * @param {string | undefined} [crapOutcome] The CRAP step outcome, when provided.
 * @returns {string} Markdown.
 */
export function formatSummary(summary, crapOutcome = undefined) {
  /** @type {string[]} */
  const lines = [
    "## Coverage",
    "",
    "| Metric | Coverage | Covered / Total |",
    "| ------ | -------- | --------------- |",
  ];
  for (const [key, label] of METRICS) {
    const entry = summary[/** @type {keyof CoverageSummary} */ (key)];
    lines.push(
      `| ${label} | ${formatPct(entry.pct)} | ${String(entry.covered)} / ${String(entry.total)} |`,
    );
  }
  if (crapOutcome !== undefined && crapOutcome.trim() !== "") {
    lines.push("", `- CRAP check outcome: \`${crapOutcome.trim()}\``);
  }
  lines.push(
    "",
    `The browsable per-file report (\`${COVERAGE_HTML_FILE}\`, including uncovered lines and ` +
      "branches) is attached as the `coverage-report` artifact.",
  );
  return `${lines.join("\n")}\n`;
}

/**
 * The note written when coverage produced no summary.
 *
 * @param {string} reason What went wrong.
 * @returns {string} Markdown.
 */
export function formatMissingSummary(reason) {
  return (
    "## Coverage\n\n" +
    `Coverage report was not produced: ${reason}. ` +
    "The test or CRAP step owns the failure; see its log for details.\n"
  );
}

/**
 * Appends Markdown to a step summary file, creating it when it does not exist yet.
 *
 * @param {string} file Destination.
 * @param {string} markdown Content to add.
 */
export function appendSummary(file, markdown) {
  fs.appendFileSync(file, markdown, "utf8");
}

/** Runs the summary writer as a program. */
function main() {
  const root = workspaceRoot();

  try {
    const options = parseArgs(process.argv.slice(2));
    /** @type {string} */
    let markdown;
    try {
      markdown = formatSummary(readCoverageSummary(root), options.crapOutcome);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      markdown = formatMissingSummary(reason);
    }
    console.log(markdown);
    if (options.summaryFile !== undefined) {
      appendSummary(options.summaryFile, markdown);
    }
    process.exitCode = 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`coverage-summary: ${message}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
