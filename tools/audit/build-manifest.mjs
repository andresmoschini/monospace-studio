// Builds a reusable mutation audit manifest from a clean worktree.
//
// The file list is discovered from `git ls-files`, never hardcoded, so a future tree with new
// modules or a smaller `src/App.tsx` needs no edits here. Any eligible file longer than
// `--window-lines` is split into non-overlapping windows automatically, and the resulting batches
// cover 100% of the eligible files. Output: `inventory.csv`, `evidence/suites/coverage-by-file.json`,
// and `manifest.json` (`schemaVersion: 2`).

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { isEntryPoint } from "../lib/entry-point.mjs";
import { cleanGitEnv } from "../lib/process.mjs";
import {
  INVENTORY_HEADERS,
  REPORT_FILE,
  areaOf,
  atomicWriteJson,
  atomicWriteText,
  classifyTrackedFile,
  formatCsv,
  isEligibleSource,
  isRecord,
  parseJson,
  toPosix,
} from "./shared.mjs";

/** Default largest line window before a file is partitioned. */
export const DEFAULT_WINDOW_LINES = 280;

/** Default per-batch timeout in seconds. */
export const DEFAULT_TIMEOUT_SEC = 900;

/** Default number of pilot batches, chosen from distinct areas. */
export const DEFAULT_PILOT_MAX = 5;

/** Default total budget in hours. */
export const DEFAULT_BUDGET_HOURS = 14;

/** Default minutes reserved at the end of the budget for consolidation. */
export const DEFAULT_RESERVE_MINUTES = 30;

/** External boundaries listed after the tracked files, matching the 2026-12-27 snapshot. */
export const EXTERNAL_BOUNDARIES = [
  [
    "node_modules/monospace-wasm",
    "external-boundary",
    "boundary",
    "contract exercised by src/session/package-boundary.test.ts",
    "not-audited",
    "out-of-scope",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
  [
    "AI provider API (worker/ai-client.ts fetch)",
    "external-boundary",
    "boundary",
    "mocked in worker/index.test.ts",
    "not-audited",
    "out-of-scope",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
  [
    "Cloudflare Workers runtime / wrangler",
    "external-boundary",
    "boundary",
    "vitest worker uses node env, not live workers runtime",
    "not-audited",
    "out-of-scope",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
];

/**
 * @typedef {import("./shared.mjs").FileCoverage} FileCoverage
 * @typedef {import("./shared.mjs").CsvValue} CsvValue
 * @typedef {{path: string, area: string, lines: number, cov: FileCoverage,
 *   maxCrap: number | null}} CoverageFile
 * @typedef {{worktree: string, out: string | null, coverageJson: string | null,
 *   crapJson: string | null, windowLines: number, timeoutSec: number, pilotMax: number,
 *   budgetHours: number, reserveMinutes: number, deadline: string | null,
 *   allowMissingCoverage: boolean, help: boolean}} BuildOptions
 * @typedef {"pilot" | "campaign"} BatchPhase
 * @typedef {{id: string, phase: BatchPhase, area: string, targets: string[], maxRanges: number,
 *   timeoutSeconds: number, status: string, attempts: unknown[], startedAt: null,
 *   finishedAt: null, durationMs: null, command: string, summaryFile: string,
 *   reportJson: null, logFile: null, replacedBy: null, notes: string}} ManifestBatch
 * @typedef {{schemaVersion: number, auditDate: string, repo: string, commitSha: string,
 *   shortSha: string, worktree: string, outDir: string, timing: object, environment: object,
 *   runnerConfig: object, inventoryCounts: {eligibleFiles: number, totalBatches: number,
 *   pilotBatches: number, windowLines: number, timeoutSec: number},
 *   batches: ManifestBatch[]}} Manifest
 */

/** Usage text printed by `--help`. */
export const USAGE = `Usage: node tools/audit/build-manifest.mjs --out <dir> [options]

Builds a mutation audit manifest from a worktree.

Required:
  --out <dir>                 Output directory for the audit run.

Options:
  --worktree <dir>            Worktree to audit (default: current directory).
  --coverage-json <path>      V8 coverage report (default: <worktree>/coverage/coverage-final.json).
  --crap-json <path>          CRAP report (default: <out>/evidence/suites/crap.json, optional).
  --window-lines <n>          Split eligible files longer than n lines (default: ${DEFAULT_WINDOW_LINES}).
  --timeout-sec <n>           Per-batch timeout in seconds (default: ${DEFAULT_TIMEOUT_SEC}).
  --pilot-max <n>             Pilot batches chosen from distinct areas (default: ${DEFAULT_PILOT_MAX}).
  --budget-hours <n>          Total time budget in hours (default: ${DEFAULT_BUDGET_HOURS}).
  --reserve-minutes <n>       Minutes reserved for consolidation (default: ${DEFAULT_RESERVE_MINUTES}).
  --deadline <ISO>            Explicit deadline in ISO-8601 format.
  --allow-missing-coverage    Continue when the V8 coverage report is missing.
  --help                      Show this help.
`;

/**
 * @param {string[]} argv Command-line arguments.
 * @param {number} index Index of the current flag.
 * @param {string} flag Flag name for the error message.
 * @returns {string} The value that follows the flag.
 */
function readValue(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

/**
 * @param {string} raw Raw value.
 * @param {string} flag Flag name for the error message.
 * @returns {number} A positive integer.
 */
function readPositiveInt(raw, flag) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${flag} expects a positive integer, got ${raw}`);
  }
  return value;
}

/**
 * @param {string} raw Raw value.
 * @param {string} flag Flag name for the error message.
 * @returns {number} A non-negative number.
 */
function readNonNegativeNumber(raw, flag) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${flag} expects a number >= 0, got ${raw}`);
  }
  return value;
}

/**
 * @param {string} raw Raw value.
 * @param {string} flag Flag name for the error message.
 * @returns {number} A non-negative integer.
 */
function readNonNegativeInt(raw, flag) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${flag} expects an integer >= 0, got ${raw}`);
  }
  return value;
}

/**
 * Parses the command line.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {BuildOptions} Parsed options.
 */
export function parseArgs(argv) {
  /** @type {BuildOptions} */
  const options = {
    worktree: process.cwd(),
    out: null,
    coverageJson: null,
    crapJson: null,
    windowLines: DEFAULT_WINDOW_LINES,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    pilotMax: DEFAULT_PILOT_MAX,
    budgetHours: DEFAULT_BUDGET_HOURS,
    reserveMinutes: DEFAULT_RESERVE_MINUTES,
    deadline: null,
    allowMissingCoverage: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--allow-missing-coverage") {
      options.allowMissingCoverage = true;
    } else if (argument === "--worktree") {
      options.worktree = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--out") {
      options.out = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--coverage-json") {
      options.coverageJson = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--crap-json") {
      options.crapJson = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--window-lines") {
      options.windowLines = readPositiveInt(readValue(argv, index, argument), argument);
      index += 1;
    } else if (argument === "--timeout-sec") {
      options.timeoutSec = readPositiveInt(readValue(argv, index, argument), argument);
      index += 1;
    } else if (argument === "--pilot-max") {
      options.pilotMax = readNonNegativeInt(readValue(argv, index, argument), argument);
      index += 1;
    } else if (argument === "--budget-hours") {
      options.budgetHours = readNonNegativeNumber(readValue(argv, index, argument), argument);
      index += 1;
    } else if (argument === "--reserve-minutes") {
      options.reserveMinutes = readNonNegativeNumber(readValue(argv, index, argument), argument);
      index += 1;
    } else if (argument === "--deadline") {
      options.deadline = readValue(argv, index, argument);
      index += 1;
    } else {
      throw new Error(`Unknown flag: ${argument}`);
    }
  }

  if (!options.help && options.out === null) {
    throw new Error("--out <dir> is required");
  }
  return options;
}

/**
 * Splits a file longer than `windowSize` into non-overlapping `file:start-end` windows.
 *
 * @param {string} relativePath Workspace-relative POSIX path.
 * @param {number} totalLines Total line count of the file.
 * @param {number} windowSize Largest window size in lines.
 * @returns {string[]} Window targets.
 */
export function windowsFor(relativePath, totalLines, windowSize) {
  if (!Number.isInteger(windowSize) || windowSize <= 0) {
    throw new Error(`window size must be a positive integer, got ${windowSize}`);
  }
  /** @type {string[]} */
  const windows = [];
  for (let start = 1; start <= totalLines; start += windowSize) {
    const end = Math.min(start + windowSize - 1, totalLines);
    windows.push(`${relativePath}:${start}-${end}`);
  }
  return windows;
}

/**
 * A coverage summary for a file absent from the V8 report.
 *
 * @returns {FileCoverage} Zeroed coverage with `present: false`.
 */
function emptyCoverage() {
  return {
    present: false,
    stmtCov: 0,
    stmtTotal: 0,
    stmtPct: "0.0",
    brCov: 0,
    brTotal: 0,
    brPct: "0.0",
    fnCov: 0,
    fnTotal: 0,
    fnPct: "0.0",
    lineCov: 0,
    lineTotal: 0,
    linePct: "0.0",
  };
}

/**
 * @param {number} covered Covered count.
 * @param {number} total Total count.
 * @returns {string} Percentage with one decimal.
 */
function pct(covered, total) {
  return total === 0 ? "100.0" : ((covered / total) * 100).toFixed(1);
}

/**
 * Summarizes one file's entry from a V8 `coverage-final.json` report.
 *
 * @param {unknown} data Coverage entry, or `undefined` when absent.
 * @returns {FileCoverage} Summary with statement, branch, function, and line percentages.
 */
export function summarizeFileCov(data) {
  if (!isRecord(data)) {
    return emptyCoverage();
  }

  const statements = isRecord(data.s) ? data.s : {};
  let stmtTotal = 0;
  let stmtCov = 0;
  for (const value of Object.values(statements)) {
    if (typeof value !== "number") {
      continue;
    }
    stmtTotal += 1;
    if (value > 0) {
      stmtCov += 1;
    }
  }

  let brTotal = 0;
  let brCov = 0;
  if (isRecord(data.b)) {
    for (const counts of Object.values(data.b)) {
      if (!Array.isArray(counts)) {
        continue;
      }
      for (const count of counts) {
        if (typeof count !== "number") {
          continue;
        }
        brTotal += 1;
        if (count > 0) {
          brCov += 1;
        }
      }
    }
  }

  const functions = isRecord(data.f) ? data.f : {};
  let fnTotal = 0;
  let fnCov = 0;
  for (const value of Object.values(functions)) {
    if (typeof value !== "number") {
      continue;
    }
    fnTotal += 1;
    if (value > 0) {
      fnCov += 1;
    }
  }

  /** @type {Map<number, boolean>} */
  const lineHits = new Map();
  if (isRecord(data.statementMap)) {
    for (const [id, location] of Object.entries(data.statementMap)) {
      if (!isRecord(location) || !isRecord(location.start)) {
        continue;
      }
      const line = location.start.line;
      if (typeof line !== "number") {
        continue;
      }
      const hitValue = statements[id];
      const hit = typeof hitValue === "number" && hitValue > 0;
      lineHits.set(line, (lineHits.get(line) ?? false) || hit);
    }
  }
  let lineCov = 0;
  for (const hit of lineHits.values()) {
    if (hit) {
      lineCov += 1;
    }
  }
  const lineTotal = lineHits.size;

  return {
    present: true,
    stmtCov,
    stmtTotal,
    stmtPct: pct(stmtCov, stmtTotal),
    brCov,
    brTotal,
    brPct: pct(brCov, brTotal),
    fnCov,
    fnTotal,
    fnPct: pct(fnCov, fnTotal),
    lineCov,
    lineTotal,
    linePct: pct(lineCov, lineTotal),
  };
}

/**
 * Lists tracked files under `src/`, `shared/`, `worker/`, and `tools/`.
 *
 * @param {string} worktree Worktree root.
 * @returns {string[]} Workspace-relative POSIX paths.
 */
export function collectTrackedFiles(worktree) {
  const output = execFileSync(
    "git",
    ["-C", worktree, "ls-files", "src/", "shared/", "worker/", "tools/"],
    { encoding: "utf8", env: cleanGitEnv() },
  );
  return output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(toPosix);
}

/**
 * @param {string} worktree Worktree root.
 * @returns {string} Current HEAD commit SHA.
 */
function headSha(worktree) {
  return execFileSync("git", ["-C", worktree, "rev-parse", "HEAD"], {
    encoding: "utf8",
    env: cleanGitEnv(),
  }).trim();
}

/**
 * @param {string} worktree Worktree root.
 * @param {string} relativePath Workspace-relative POSIX path.
 * @returns {number} Actual line count, ignoring a single trailing newline.
 */
function realLineCount(worktree, relativePath) {
  const text = fs.readFileSync(path.join(worktree, relativePath), "utf8");
  const lines = text.split(/\r?\n/u);
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines.length;
}

/**
 * Loads the V8 coverage report keyed by workspace-relative POSIX path.
 *
 * @param {string} coveragePath Path to `coverage-final.json`.
 * @param {string} worktree Worktree root.
 * @returns {Map<string, unknown>} Coverage entries by relative path.
 */
function loadCoverageMap(coveragePath, worktree) {
  /** @type {Map<string, unknown>} */
  const byRelative = new Map();
  const raw = parseJson(fs.readFileSync(coveragePath, "utf8"));
  if (!isRecord(raw)) {
    throw new Error(`Coverage report is not a JSON object: ${coveragePath}`);
  }
  for (const [key, data] of Object.entries(raw)) {
    const relative = path.isAbsolute(key) ? toPosix(path.relative(worktree, key)) : toPosix(key);
    byRelative.set(relative, data);
  }
  return byRelative;
}

/**
 * Loads the maximum CRAP score per file from a CRAP JSON report when it exists.
 *
 * @param {string} crapPath Path to `crap.json`.
 * @returns {{loaded: boolean, byPath: Map<string, number>}} Loaded flag and highest CRAP per
 *   workspace-relative POSIX path.
 */
function loadCrapMap(crapPath) {
  /** @type {Map<string, number>} */
  const byPath = new Map();
  if (!fs.existsSync(crapPath)) {
    return { loaded: false, byPath };
  }
  const raw = parseJson(fs.readFileSync(crapPath, "utf8"));
  if (!isRecord(raw) || !Array.isArray(raw.scores)) {
    return { loaded: false, byPath };
  }
  for (const score of raw.scores) {
    if (!isRecord(score) || typeof score.path !== "string" || typeof score.crap !== "number") {
      continue;
    }
    const relative = toPosix(score.path);
    byPath.set(relative, Math.max(byPath.get(relative) ?? 0, score.crap));
  }
  return { loaded: true, byPath };
}

/**
 * @param {string} value Text to slugify.
 * @returns {string} Lowercase identifier using letters, digits, and hyphens.
 */
function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

/**
 * @param {string} base Base identifier.
 * @param {Set<string>} used Identifiers already taken; updated in place.
 * @returns {string} A unique identifier.
 */
function uniqueId(base, used) {
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Resolves the timing block relative to now and the option budget/deadline.
 *
 * @param {BuildOptions} options Parsed options.
 * @param {number} nowMs Current time in milliseconds.
 * @returns {{timezone: string, startedAt: string, deadlineAt: string,
 *   stopStartingNewBatchesAt: string, totalBudgetHours: number,
 *   consolidationReserveMinutes: number}} Timing metadata.
 */
function buildTiming(options, nowMs) {
  let deadlineMs;
  if (options.deadline !== null) {
    deadlineMs = Date.parse(options.deadline);
    if (Number.isNaN(deadlineMs)) {
      throw new Error(`Invalid --deadline ISO value: ${options.deadline}`);
    }
  } else {
    deadlineMs = nowMs + options.budgetHours * 3600000;
  }
  const stopMs = deadlineMs - options.reserveMinutes * 60000;

  return {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    startedAt: new Date(nowMs).toISOString(),
    deadlineAt: new Date(deadlineMs).toISOString(),
    stopStartingNewBatchesAt: new Date(stopMs).toISOString(),
    totalBudgetHours: options.budgetHours,
    consolidationReserveMinutes: options.reserveMinutes,
  };
}

/**
 * Builds the manifest, inventory, and per-file coverage summary and writes them under `--out`.
 *
 * @param {BuildOptions} options Parsed options.
 * @returns {Manifest} The manifest written to `manifest.json`.
 */
export function buildManifest(options) {
  if (options.out === null) {
    throw new Error("--out <dir> is required");
  }
  const worktree = path.resolve(options.worktree);
  const outDir = path.resolve(options.out);
  const coveragePath = options.coverageJson
    ? path.resolve(options.coverageJson)
    : path.join(worktree, "coverage", "coverage-final.json");
  const crapPath = options.crapJson
    ? path.resolve(options.crapJson)
    : path.join(outDir, "evidence", "suites", "crap.json");

  /** @type {Map<string, unknown>} */
  let coverageMap = new Map();
  if (fs.existsSync(coveragePath)) {
    coverageMap = loadCoverageMap(coveragePath, worktree);
  } else if (!options.allowMissingCoverage) {
    throw new Error(
      `Coverage report not found: ${coveragePath}. Run npm run test:coverage or pass --allow-missing-coverage.`,
    );
  }
  const crap = loadCrapMap(crapPath);
  const tracked = collectTrackedFiles(worktree);

  /** @type {CoverageFile[]} */
  const eligible = [];
  /** @type {CsvValue[][]} */
  const inventoryRows = [];

  for (const relative of tracked) {
    const classification = classifyTrackedFile(relative);
    if (classification.kind === "source" && isEligibleSource(relative)) {
      const lines = realLineCount(worktree, relative);
      const cov = summarizeFileCov(coverageMap.get(relative));
      const maxCrap = crap.loaded ? (crap.byPath.get(relative) ?? 0) : null;
      const area = areaOf(relative);
      eligible.push({ path: relative, area, lines, cov, maxCrap });
      inventoryRows.push([
        relative,
        classification.kind,
        area,
        classification.suite,
        cov.present ? "vitest-v8" : "uncovered",
        classification.mutationStatus,
        lines,
        cov.stmtPct,
        cov.brPct,
        cov.fnPct,
        cov.linePct,
        maxCrap === null ? "" : maxCrap.toFixed(1),
      ]);
    } else {
      inventoryRows.push([
        relative,
        classification.kind,
        areaOf(relative),
        classification.suite,
        classification.coverageStatus,
        classification.mutationStatus,
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
    }
  }

  for (const boundary of EXTERNAL_BOUNDARIES) {
    inventoryRows.push(boundary);
  }

  const commitSha = headSha(worktree);
  const nowMs = Date.now();
  const timing = buildTiming(options, nowMs);

  /** @type {ManifestBatch[]} */
  const units = [];
  /** @type {Set<string>} */
  const usedIds = new Set();
  for (const file of eligible) {
    const baseSlug = slugify(file.path);
    if (file.lines > options.windowLines) {
      const windows = windowsFor(file.path, file.lines, options.windowLines);
      windows.forEach((target, at) => {
        const id = uniqueId(`${baseSlug}-w${at + 1}`, usedIds);
        units.push(makeBatch(id, "campaign", file.area, target, options.timeoutSec, ""));
      });
    } else {
      const id = uniqueId(baseSlug, usedIds);
      units.push(makeBatch(id, "campaign", file.area, file.path, options.timeoutSec, ""));
    }
  }

  // Pilot selection: the smallest-line file of each distinct area, up to `pilotMax` areas, with
  // only its first batch promoted so the number of pilot batches never exceeds `pilotMax`.
  /** @type {Map<string, CoverageFile>} */
  const byArea = new Map();
  for (const file of eligible) {
    const current = byArea.get(file.area);
    if (current === undefined || file.lines < current.lines) {
      byArea.set(file.area, file);
    }
  }
  const pilotFiles = [...byArea.values()]
    .sort((a, b) => a.area.localeCompare(b.area))
    .slice(0, options.pilotMax)
    .map((file) => file.path);
  /** @type {Set<string>} */
  const promoted = new Set();
  for (const batch of units) {
    const targetFile = batch.targets[0].split(":")[0];
    if (pilotFiles.includes(targetFile) && !promoted.has(targetFile)) {
      batch.phase = "pilot";
      promoted.add(targetFile);
    }
  }
  // Put calibration pilots first while keeping path order stable inside each phase.
  units.sort((a, b) => Number(a.phase !== "pilot") - Number(b.phase !== "pilot"));

  const coveredFiles = new Set(
    units.flatMap((batch) => batch.targets.map((target) => target.split(":")[0])),
  );
  const missing = eligible.filter((file) => !coveredFiles.has(file.path)).map((file) => file.path);
  if (missing.length > 0) {
    throw new Error(`Missing eligible files from manifest: ${missing.join(", ")}`);
  }

  /** @type {Manifest} */
  const manifest = {
    schemaVersion: 2,
    auditDate: new Date(nowMs).toISOString().slice(0, 10),
    repo: path.basename(worktree),
    commitSha,
    shortSha: commitSha.slice(0, 7),
    worktree,
    outDir,
    timing,
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      cpus: os.cpus().length,
      totalMemGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    },
    runnerConfig: {
      wrapper:
        "node tools/checks/mutation-sample.mjs --mutate <target> --max-ranges <N> --summary-file <path>",
      strykerConfig: "stryker.config.mjs",
      coverageAnalysis: "perTest",
      ignoreStatic: true,
      concurrency: 2,
      timeoutMS: 30000,
      tempDirName: ".stryker-tmp",
      reportFile: REPORT_FILE,
    },
    inventoryCounts: {
      eligibleFiles: eligible.length,
      totalBatches: units.length,
      pilotBatches: units.filter((batch) => batch.phase === "pilot").length,
      windowLines: options.windowLines,
      timeoutSec: options.timeoutSec,
    },
    batches: units,
  };

  atomicWriteText(path.join(outDir, "inventory.csv"), formatCsv(INVENTORY_HEADERS, inventoryRows));
  atomicWriteJson(path.join(outDir, "evidence", "suites", "coverage-by-file.json"), eligible);
  atomicWriteJson(path.join(outDir, "manifest.json"), manifest);
  return manifest;
}

/**
 * Creates one pending batch entry.
 *
 * @param {string} id Unique batch id.
 * @param {BatchPhase} phase Pilot or campaign phase.
 * @param {string} area Area label.
 * @param {string} target One `--mutate` target.
 * @param {number} timeoutSeconds Per-batch timeout.
 * @param {string} notes Optional note.
 * @returns {ManifestBatch} A pending batch.
 */
function makeBatch(id, phase, area, target, timeoutSeconds, notes) {
  const summaryFile = `evidence/mutation/${id}-summary.md`;
  return {
    id,
    phase,
    area,
    targets: [target],
    maxRanges: 1,
    timeoutSeconds,
    status: "pending",
    attempts: [],
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    command: `node tools/checks/mutation-sample.mjs --mutate ${target} --max-ranges 1 --summary-file ${summaryFile}`,
    summaryFile,
    reportJson: null,
    logFile: null,
    replacedBy: null,
    notes,
  };
}

/**
 * Runs the CLI when this file is the entry point.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {void}
 */
export function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  const manifest = buildManifest(options);
  process.stdout.write(
    `SHA: ${manifest.commitSha}\nEligible files: ${manifest.inventoryCounts.eligibleFiles}\nBatches: ${manifest.inventoryCounts.totalBatches} (pilot: ${manifest.inventoryCounts.pilotBatches})\n`,
  );
}

if (isEntryPoint(process.argv[1], fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`build-manifest: ${message}\n`);
    process.exitCode = 1;
  }
}
