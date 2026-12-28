// Shared helpers for the reusable mutation audit scripts in `tools/audit/`.
//
// These are the pieces the manifest builder, the queue runner and the consolidator would otherwise
// repeat: CSV formatting and parsing, POSIX path normalization, atomic writes, source and area
// classification, mutant counting, and the mutation score with its Wilson 95% interval. The score
// reuses `wilsonInterval95` from `tools/checks/wilson.mjs` rather than keeping a second copy.

import fs from "node:fs";
import path from "node:path";

import { wilsonInterval95 } from "../checks/wilson.mjs";

/** Prefixes whose tracked source files are eligible for mutation testing. */
export const ELIGIBLE_PREFIXES = ["src/", "shared/", "worker/"];

/** Extensions an eligible mutated file must have. */
export const ELIGIBLE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);

/** Where Stryker writes its JSON report, relative to the worktree (matches `stryker.config.mjs`). */
export const REPORT_FILE = "reports/mutation/mutation.json";

/** English header for `inventory.csv`, aligned 1:1 with `docs/test-audits/2026-12-27/inventory.csv`. */
export const INVENTORY_HEADERS = [
  "file",
  "kind",
  "area",
  "suite",
  "coverage_status",
  "mutation_status",
  "lines",
  "stmt_pct",
  "branch_pct",
  "fn_pct",
  "line_pct",
  "max_crap",
];

/** English header for `summary.csv`, aligned 1:1 with `docs/test-audits/2026-12-27/summary.csv`. */
export const SUMMARY_HEADERS = [
  "file",
  "area",
  "lines",
  "stmt_pct",
  "branch_pct",
  "fn_pct",
  "line_pct",
  "max_crap",
  "mutation_status",
  "killed",
  "timeout",
  "survived",
  "no_coverage",
  "ignored",
  "runtime_error",
  "compile_error",
  "detected",
  "denominator",
  "mutation_score_pct",
  "wilson_low_pct",
  "wilson_high_pct",
];

/** English header for the per-mutant `mutants.csv` artifact (local only, never committed). */
export const MUTANTS_HEADERS = [
  "file",
  "area",
  "start_line",
  "start_col",
  "end_line",
  "end_col",
  "mutator",
  "status",
  "static",
  "killed_by_count",
  "covered_by_count",
  "replacement",
  "status_reason",
  "batch",
  "evidence",
];

/**
 * @typedef {{Killed: number, Timeout: number, Survived: number, NoCoverage: number,
 *   CompileError: number, RuntimeError: number, Ignored: number, Pending: number,
 *   Other: number}} MutantCounts
 * @typedef {{present: boolean, stmtCov: number, stmtTotal: number, stmtPct: string,
 *   brCov: number, brTotal: number, brPct: string, fnCov: number, fnTotal: number,
 *   fnPct: string, lineCov: number, lineTotal: number, linePct: string}} FileCoverage
 * @typedef {{detected: number, denominator: number, scorePct: number | null,
 *   wilsonLowPct: number | null, wilsonHighPct: number | null}} MutationScore
 * @typedef {{kind: string, suite: string, coverageStatus: string,
 *   mutationStatus: string}} FileClassification
 * @typedef {string | number | boolean | null | undefined} CsvValue
 */

/**
 * Whether a value is a non-null, non-array object, narrowing `unknown` to a string-keyed record.
 *
 * @param {unknown} value Value to check.
 * @returns {value is Record<string, unknown>} Whether it is a plain object.
 */
export function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Normalizes a path or identifier to forward slashes.
 *
 * @param {string} value Path to normalize.
 * @returns {string} The path with `\` replaced by `/`.
 */
export function toPosix(value) {
  return value.replace(/\\/gu, "/");
}

/**
 * Quotes one CSV cell when it contains a comma, quote, or newline.
 *
 * @param {CsvValue} value Cell value.
 * @returns {string} The escaped cell text.
 */
export function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\n\r]/u.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/**
 * Formats headers and rows as CSV text with a trailing newline.
 *
 * @param {string[]} headers Column headers.
 * @param {CsvValue[][]} rows Data rows.
 * @returns {string} CSV document.
 */
export function formatCsv(headers, rows) {
  const lines = [headers, ...rows].map((row) => row.map(csvEscape).join(","));
  return `${lines.join("\n")}\n`;
}

/**
 * Parses CSV text into rows of cells, honoring double-quoted fields and doubled quotes.
 *
 * @param {string} text CSV document.
 * @returns {string[][]} Parsed rows, without a trailing blank line.
 */
export function parseCsv(text) {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (character !== "\r") {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((candidate) => !(candidate.length === 1 && candidate[0] === ""));
}

/**
 * Parses JSON text and returns it as `unknown` so callers narrow every property they use.
 *
 * `JSON.parse` returns `any`; keeping it out of the type-aware lint rules here means no caller
 * inherits an unchecked value by accident.
 *
 * @param {string} raw JSON text.
 * @returns {unknown} The parsed value.
 */
export function parseJson(raw) {
  /** @type {unknown} */
  const value = JSON.parse(raw);
  return value;
}

/**
 * Writes text atomically: a sibling temporary file is renamed over the destination.
 *
 * @param {string} filePath Destination path.
 * @param {string} text Content to write.
 * @returns {void}
 */
export function atomicWriteText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(temporary, text, "utf8");
  fs.renameSync(temporary, filePath);
}

/**
 * Writes a value as formatted JSON atomically.
 *
 * @param {string} filePath Destination path.
 * @param {unknown} value Value to serialize.
 * @returns {void}
 */
export function atomicWriteJson(filePath, value) {
  atomicWriteText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * The audit area for a workspace-relative POSIX path.
 *
 * @param {string} relativePath Workspace-relative POSIX path.
 * @returns {string} Area label such as `src/canvas`, `shared`, `worker`, or `src/root`.
 */
export function areaOf(relativePath) {
  if (relativePath.startsWith("shared/")) {
    return "shared";
  }
  if (relativePath.startsWith("worker/")) {
    return "worker";
  }
  if (relativePath.startsWith("tools/")) {
    return "tools";
  }
  if (relativePath === "src/App.tsx") {
    return "src/app";
  }
  const parts = relativePath.split("/");
  if (parts.length >= 3) {
    return `${parts[0]}/${parts[1]}`;
  }
  return "src/root";
}

/**
 * Whether a tracked path is product source eligible for mutation testing.
 *
 * Matches `isEligible` in `tools/checks/mutation-sample.mjs`: `src/`, `shared/`, `worker/`,
 * TypeScript source extensions, excluding tests, specs, declarations, and `src/test/`.
 *
 * @param {string} relativePath Workspace-relative POSIX path.
 * @returns {boolean} Whether the file is eligible.
 */
export function isEligibleSource(relativePath) {
  if (!ELIGIBLE_PREFIXES.some((prefix) => relativePath.startsWith(prefix))) {
    return false;
  }
  if (relativePath.startsWith("src/test/")) {
    return false;
  }
  if (/\.(test|spec)\./u.test(relativePath)) {
    return false;
  }
  if (/\.d\.ts$/u.test(relativePath)) {
    return false;
  }
  return ELIGIBLE_EXTENSIONS.has(path.extname(relativePath));
}

/**
 * Classifies a tracked path into the inventory schema's kind, suite, and status tokens.
 *
 * Eligible source files report `vitest-v8`, which the manifest builder may replace with `uncovered`
 * when the V8 report has no entry for them.
 *
 * @param {string} relativePath Workspace-relative POSIX path.
 * @returns {FileClassification} Inventory classification tokens.
 */
export function classifyTrackedFile(relativePath) {
  if (relativePath.startsWith("src/test/")) {
    return {
      kind: "test-support",
      suite: "vitest (support)",
      coverageStatus: "excluded",
      mutationStatus: "not-mutated",
    };
  }
  if (/\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs)$/u.test(relativePath)) {
    const suite = relativePath.startsWith("tools/")
      ? "node-test"
      : relativePath.startsWith("worker/")
        ? "vitest:worker"
        : "vitest:app";
    return { kind: "test-file", suite, coverageStatus: "excluded", mutationStatus: "not-mutated" };
  }
  if (relativePath.endsWith(".css")) {
    return {
      kind: "style",
      suite: "vitest:app (index-css.test.ts partial)",
      coverageStatus: "excluded",
      mutationStatus: "stryker-unsupported",
    };
  }
  if (relativePath.endsWith(".d.ts")) {
    return {
      kind: "types",
      suite: "tsc -b",
      coverageStatus: "excluded",
      mutationStatus: "types-only",
    };
  }
  if (relativePath.endsWith(".json")) {
    return {
      kind: "baseline-config",
      suite: "tools/checks/*",
      coverageStatus: "excluded",
      mutationStatus: "stryker-unsupported",
    };
  }
  if (relativePath.startsWith("tools/") && relativePath.endsWith(".mjs")) {
    return {
      kind: "tool-source",
      suite: "node --test tools/**/*.test.mjs",
      coverageStatus: "node-coverage",
      mutationStatus: "stryker-unsupported",
    };
  }
  if (isEligibleSource(relativePath)) {
    const suite = relativePath.startsWith("worker/")
      ? "vitest:worker"
      : relativePath.startsWith("shared/")
        ? "vitest:app+worker (indirect)"
        : "vitest:app";
    return {
      kind: "source",
      suite,
      coverageStatus: "vitest-v8",
      mutationStatus: "not-mutated",
    };
  }
  return { kind: "other", suite: "n/a", coverageStatus: "excluded", mutationStatus: "not-mutated" };
}

/**
 * Maps a batch-derived mutation status to the inventory `mutation_status` token.
 *
 * @param {string} status Batch-derived status such as `complete` or `complete-no-active-mutants`.
 * @returns {string} Inventory token such as `stryker-complete`.
 */
export function mutationStatusToInventory(status) {
  switch (status) {
    case "complete":
      return "stryker-complete";
    case "complete-no-active-mutants":
      return "stryker-no-active-mutants";
    case "timeout":
      return "stryker-timeout";
    case "error":
      return "stryker-error";
    default:
      return "stryker-pending";
  }
}

/**
 * A fresh all-zero mutant status counter.
 *
 * @returns {MutantCounts} Zeroed counts.
 */
export function emptyMutantCounts() {
  return {
    Killed: 0,
    Timeout: 0,
    Survived: 0,
    NoCoverage: 0,
    CompileError: 0,
    RuntimeError: 0,
    Ignored: 0,
    Pending: 0,
    Other: 0,
  };
}

/**
 * Adds one mutant status to a counter; unknown statuses count as `Other`.
 *
 * @param {MutantCounts} counts Counter to update.
 * @param {string} status Mutant status.
 * @returns {void}
 */
export function addMutantStatus(counts, status) {
  switch (status) {
    case "Killed":
      counts.Killed += 1;
      break;
    case "Timeout":
      counts.Timeout += 1;
      break;
    case "Survived":
      counts.Survived += 1;
      break;
    case "NoCoverage":
      counts.NoCoverage += 1;
      break;
    case "CompileError":
      counts.CompileError += 1;
      break;
    case "RuntimeError":
      counts.RuntimeError += 1;
      break;
    case "Ignored":
      counts.Ignored += 1;
      break;
    case "Pending":
      counts.Pending += 1;
      break;
    default:
      counts.Other += 1;
      break;
  }
}

/**
 * Counts the mutants in one Stryker JSON report.
 *
 * @param {string} reportPath Path to a Stryker JSON report.
 * @returns {{counts: MutantCounts, files: number, total: number}} Counts, file count, mutant count.
 */
export function countMutantsFromReport(reportPath) {
  const counts = emptyMutantCounts();
  if (!fs.existsSync(reportPath)) {
    return { counts, files: 0, total: 0 };
  }

  const report = parseJson(fs.readFileSync(reportPath, "utf8"));
  const files = isRecord(report) && isRecord(report.files) ? report.files : {};
  let total = 0;

  for (const file of Object.values(files)) {
    if (!isRecord(file) || !Array.isArray(file.mutants)) {
      continue;
    }
    for (const mutant of file.mutants) {
      total += 1;
      const status =
        isRecord(mutant) && typeof mutant.status === "string" ? mutant.status : "Other";
      addMutantStatus(counts, status);
    }
  }

  return { counts, files: Object.keys(files).length, total };
}

/**
 * Computes the mutation score and its Wilson 95% interval.
 *
 * The denominator is `Killed + Timeout + Survived + NoCoverage`; timeouts count as detected.
 * `Ignored`, `CompileError`, `RuntimeError`, and `Pending` stay outside the denominator. A counter
 * with an empty denominator yields `null` percentages rather than an invented 100%.
 *
 * @param {MutantCounts} counts Mutant status counts.
 * @returns {MutationScore} Detected count, denominator, score, and Wilson bounds in percent.
 */
export function computeMutationScore(counts) {
  const detected = counts.Killed + counts.Timeout;
  const denominator = detected + counts.Survived + counts.NoCoverage;
  if (denominator <= 0) {
    return { detected, denominator, scorePct: null, wilsonLowPct: null, wilsonHighPct: null };
  }

  const interval = wilsonInterval95(detected, denominator);
  return {
    detected,
    denominator,
    scorePct: Number((interval.score * 100).toFixed(1)),
    wilsonLowPct: Number((interval.low * 100).toFixed(1)),
    wilsonHighPct: Number((interval.high * 100).toFixed(1)),
  };
}
