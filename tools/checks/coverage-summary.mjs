// Coverage and CRAP summary for the CRAP workflow's job summary and PR comment.
//
// `vitest run --coverage` writes `coverage/coverage-summary.json` through `json-summary` and the
// browsable per-file report through `html`; `tools/checks/crap.mjs --json` optionally writes
// `coverage/crap.json`. This script turns the totals, changed-file coverage, and CRAP highlights
// into a short Markdown summary and notes where the full report lives. It never fails the step on
// a missing report: the coverage or CRAP step owns that failure, so a later summary is still
// written.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { cleanGitEnv } from "../lib/process.mjs";
import { toPosix, workspaceRoot } from "./ast-metrics.mjs";

/** The summary V8 coverage writes through `json-summary`, relative to the root. */
export const COVERAGE_SUMMARY_FILE = "coverage/coverage-summary.json";

/** The browsable report `html` writes, relative to the root. */
export const COVERAGE_HTML_FILE = "coverage/index.html";

/** Default CRAP JSON output path inside the artifact directory, relative to the root. */
export const CRAP_JSON_FILE = "coverage/crap.json";

/** Maximum CRAP function rows shown in the summary before truncating. */
export const MAX_CRAP_ROWS = 15;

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
 * @typedef {{total: CoverageSummary, files: Map<string, CoverageSummary>}} CoverageReport
 * @typedef {{path: string, name: string, cc: number, coverage: number, crap: number}} FunctionScore
 * @typedef {{ok: boolean, errors: string[], scores: FunctionScore[], ceiling: number}} CrapReport
 * @typedef {{summaryFile: string | undefined, crapOutcome: string | undefined,
 *   crapJson: string | undefined, base: string | undefined, head: string}} Options
 * @typedef {{crapOutcome?: string, crapReport?: CrapReport,
 *   changedPaths?: Set<string>}} FormatContext
 */

/** Flags this script takes with one value. */
const VALUE_FLAGS = new Set([
  "--summary-file",
  "--crap-outcome",
  "--crap-json",
  "--base",
  "--head",
]);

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
      throw new Error(
        `unknown argument \`${arg}\`; expected --summary-file, --crap-outcome, --crap-json, ` +
          "--base or --head",
      );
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
    crapJson: values.get("--crap-json"),
    base: values.get("--base"),
    head: values.get("--head") ?? "HEAD",
  };
}

/**
 * Validates one `CoverageSummary` object.
 *
 * @param {unknown} raw Raw entry.
 * @param {string} label Label used in error messages.
 * @returns {CoverageSummary} The validated metrics entry.
 */
function validateMetrics(raw, label) {
  if (raw === null || typeof raw !== "object") {
    throw new Error(`${COVERAGE_SUMMARY_FILE} has no \`${label}\` entry`);
  }
  const record = /** @type {Record<string, unknown>} */ (raw);
  for (const [key] of METRICS) {
    const entry = /** @type {{pct?: unknown, covered?: unknown, total?: unknown}} | undefined */ (
      record[key]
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
  return /** @type {CoverageSummary} */ (record);
}

/**
 * Reads the coverage summary JSON including per-file entries normalized to workspace-relative
 * POSIX paths.
 *
 * @param {string} root Workspace root.
 * @returns {CoverageReport} The `total` entry and per-file entries.
 * @throws {Error} When the file is missing, unreadable, invalid JSON or lacks its totals.
 */
export function readCoverageReport(root) {
  const file = path.join(root, COVERAGE_SUMMARY_FILE);
  if (!fs.existsSync(file)) {
    throw new Error(`${COVERAGE_SUMMARY_FILE} is missing`);
  }
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (parsed === null || typeof parsed !== "object") {
    throw new Error(`${COVERAGE_SUMMARY_FILE} is not a JSON object`);
  }
  const raw = /** @type {Record<string, unknown>} */ (parsed);
  const total = validateMetrics(raw.total, "total");
  /** @type {Map<string, CoverageSummary>} */
  const files = new Map();
  for (const [key, value] of Object.entries(raw)) {
    if (key === "total") {
      continue;
    }
    const relative = path.isAbsolute(key) ? toPosix(path.relative(root, key)) : toPosix(key);
    files.set(relative, validateMetrics(value, key));
  }
  return { total, files };
}

/**
 * Reads the coverage summary JSON totals.
 *
 * @param {string} root Workspace root.
 * @returns {CoverageSummary} The `total` entry.
 * @throws {Error} When the file is missing, unreadable, invalid JSON or lacks its totals.
 */
export function readCoverageSummary(root) {
  return readCoverageReport(root).total;
}

/**
 * Reads a CRAP evaluation JSON report written by `tools/checks/crap.mjs --json`.
 *
 * @param {string} file Path to the JSON report.
 * @param {number} [ceiling] Default ceiling when the report omits one.
 * @returns {CrapReport} The parsed report.
 */
export function readCrapReport(file, ceiling = 30) {
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (parsed === null || typeof parsed !== "object") {
    throw new Error("CRAP report is not a JSON object");
  }
  const raw = /** @type {{ok?: unknown, errors?: unknown, scores?: unknown}} */ (parsed);
  if (typeof raw.ok !== "boolean" || !Array.isArray(raw.errors) || !Array.isArray(raw.scores)) {
    throw new Error("CRAP report is missing ok, errors, or scores");
  }
  /** @type {FunctionScore[]} */
  const scores = [];
  for (const item of /** @type {unknown[]} */ (raw.scores)) {
    if (item === null || typeof item !== "object") {
      throw new Error("CRAP report contains an invalid score entry");
    }
    const score = /** @type {Record<string, unknown>} */ (item);
    if (
      typeof score.path !== "string" ||
      typeof score.name !== "string" ||
      typeof score.cc !== "number" ||
      typeof score.coverage !== "number" ||
      typeof score.crap !== "number"
    ) {
      throw new Error("CRAP report contains an invalid score entry");
    }
    scores.push({
      path: score.path,
      name: score.name,
      cc: score.cc,
      coverage: score.coverage,
      crap: score.crap,
    });
  }
  return {
    ok: raw.ok,
    errors: raw.errors.filter((entry) => typeof entry === "string"),
    scores,
    ceiling,
  };
}

/**
 * Lists workspace-relative POSIX paths changed between `base` and `head`.
 *
 * @param {string} root Workspace root.
 * @param {string} base Base ref.
 * @param {string} [head] Head ref.
 * @returns {Set<string>} Changed file paths.
 */
export function changedFiles(root, base, head = "HEAD") {
  const result = spawnSync("git", ["diff", "--name-only", `${base}...${head}`], {
    cwd: root,
    encoding: "utf8",
    env: cleanGitEnv(),
  });
  if (result.status !== 0) {
    const detail = (result.stderr ?? result.error?.message ?? "").trim();
    throw new Error(`git diff against \`${base}\` failed: ${detail}`);
  }
  return new Set(
    result.stdout
      .split(/\r?\n/u)
      .filter((line) => line !== "")
      .map(toPosix),
  );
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
 * Escapes pipes and collapses newlines for a single Markdown table cell.
 *
 * @param {string} text Raw text.
 * @returns {string} Cell-safe text.
 */
function markdownCell(text) {
  return text.replace(/\r?\n/gu, " ").replace(/\|/gu, "\\|").trim();
}

/**
 * Formats the changed-file coverage section.
 *
 * @param {Map<string, CoverageSummary>} files Per-file coverage entries.
 * @param {Set<string>} changedPaths Changed workspace-relative POSIX paths.
 * @returns {string[]} Markdown lines.
 */
function formatChangedFilesSection(files, changedPaths) {
  const rows = [...changedPaths]
    .filter((filePath) => files.has(filePath))
    .sort((left, right) => left.localeCompare(right));
  if (rows.length === 0) {
    return ["", "### Changed files", "", "No measured source files changed in this diff."];
  }
  return [
    "",
    "### Changed files",
    "",
    "| File | Statements | Branches | Functions | Lines |",
    "| ---- | ---------- | -------- | --------- | ----- |",
    ...rows.map((filePath) => {
      const entry = /** @type {CoverageSummary} */ (files.get(filePath));
      return (
        `| \`${markdownCell(filePath)}\` | ${formatPct(entry.statements.pct)} | ` +
        `${formatPct(entry.branches.pct)} | ${formatPct(entry.functions.pct)} | ` +
        `${formatPct(entry.lines.pct)} |`
      );
    }),
  ];
}

/**
 * Formats the CRAP errors and top scores section.
 *
 * @param {CrapReport} report Parsed CRAP report.
 * @param {Set<string> | undefined} changedPaths Optional diff scope.
 * @returns {string[]} Markdown lines.
 */
function formatCrapSection(report, changedPaths) {
  const lines = ["", "### CRAP scores"];
  if (report.errors.length > 0) {
    lines.push("", "Ratchet findings:", "");
    for (const error of report.errors.slice(0, MAX_CRAP_ROWS)) {
      lines.push(`- ${error}`);
    }
    if (report.errors.length > MAX_CRAP_ROWS) {
      lines.push(`- …and ${String(report.errors.length - MAX_CRAP_ROWS)} more`);
    }
  }

  const scoped = report.scores.filter(
    (score) => changedPaths === undefined || changedPaths.has(score.path),
  );
  const notable = scoped
    .filter((score) => score.crap > report.ceiling || score.coverage < 1)
    .sort((left, right) => right.crap - left.crap);

  if (notable.length === 0) {
    const label =
      changedPaths === undefined
        ? "All measured functions"
        : scoped.length === 0
          ? "No measured functions changed in this diff."
          : "All functions in changed files";
    lines.push(
      "",
      scoped.length === 0 && changedPaths !== undefined
        ? label
        : `${label} are at 100% coverage and within the CRAP ${String(report.ceiling)} ceiling.`,
    );
    return lines;
  }

  const shown = notable.slice(0, MAX_CRAP_ROWS);
  const heading =
    changedPaths === undefined
      ? `Top functions over CRAP ${String(report.ceiling)} or under 100% coverage:`
      : `Functions in changed files over CRAP ${String(report.ceiling)} or under 100% coverage:`;
  lines.push(
    "",
    heading,
    "",
    "| Function | CC | Coverage | CRAP |",
    "| -------- | -- | -------- | ---- |",
    ...shown.map(
      (score) =>
        `| \`${markdownCell(`${score.path}::${score.name}`)}\` | ${String(score.cc)} | ` +
        `${formatPct(score.coverage * 100)} | ${score.crap.toFixed(1)} |`,
    ),
  );
  if (notable.length > shown.length) {
    lines.push("", `Showing top ${String(shown.length)} of ${String(notable.length)} functions.`);
  }
  return lines;
}

/**
 * Formats the coverage summary as Markdown for a step summary or PR comment.
 *
 * @param {CoverageSummary} summary The `total` entry.
 * @param {string | undefined} [crapOutcome] The CRAP step outcome, when provided.
 * @param {{files?: Map<string, CoverageSummary>, crapReport?: CrapReport,
 *   changedPaths?: Set<string>}} [context] Optional per-file coverage, CRAP data, and diff scope.
 * @returns {string} Markdown.
 */
export function formatSummary(summary, crapOutcome = undefined, context = {}) {
  /** @type {string[]} */
  const lines = [
    "## Coverage and CRAP",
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
  if (context.changedPaths !== undefined && context.files !== undefined) {
    lines.push(...formatChangedFilesSection(context.files, context.changedPaths));
  }
  if (context.crapReport !== undefined) {
    lines.push(...formatCrapSection(context.crapReport, context.changedPaths));
  }
  lines.push(
    "",
    `The browsable per-file report (\`${COVERAGE_HTML_FILE}\`, including uncovered lines and ` +
      `branches) and \`${CRAP_JSON_FILE}\` (when CRAP ran) are attached as the ` +
      "`coverage-report` artifact.",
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
    "## Coverage and CRAP\n\n" +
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
      const report = readCoverageReport(root);
      /** @type {Set<string> | undefined} */
      let changedPaths;
      if (options.base !== undefined) {
        try {
          changedPaths = changedFiles(root, options.base, options.head);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error(`coverage-summary: ${message}`);
        }
      }
      /** @type {CrapReport | undefined} */
      let crapReport;
      if (options.crapJson !== undefined) {
        const crapPath = path.resolve(root, options.crapJson);
        if (fs.existsSync(crapPath)) {
          try {
            crapReport = readCrapReport(crapPath);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`coverage-summary: failed to read ${options.crapJson}: ${message}`);
          }
        }
      }
      markdown = formatSummary(report.total, options.crapOutcome, {
        files: report.files,
        crapReport,
        changedPaths,
      });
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
