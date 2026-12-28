// Consolidates the completed batches of a mutation audit into the published snapshot artifacts.
//
// It deduplicates mutants across all completed, non-replaced batches by
// `(file, start_line:start_col-end_line:end_col, mutator, replacement)`, computes the mutation
// score with its Wilson 95% interval through `tools/checks/wilson.mjs`, updates `inventory.csv`,
// and writes `mutants.csv`, `summary.csv` (the exact schema of `docs/test-audits/2026-12-27/`),
// and `evidence/execution/consolidated-metrics.json`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isEntryPoint } from "../lib/entry-point.mjs";
import { readManifest } from "./run-queue.mjs";
import {
  MUTANTS_HEADERS,
  SUMMARY_HEADERS,
  addMutantStatus,
  areaOf,
  atomicWriteJson,
  atomicWriteText,
  computeMutationScore,
  emptyMutantCounts,
  formatCsv,
  isRecord,
  mutationStatusToInventory,
  parseCsv,
  parseJson,
  toPosix,
} from "./shared.mjs";

/**
 * @typedef {import("./shared.mjs").FileCoverage} FileCoverage
 * @typedef {import("./shared.mjs").MutantCounts} MutantCounts
 * @typedef {import("./shared.mjs").CsvValue} CsvValue
 * @typedef {{path: string, area: string, lines: number, cov: FileCoverage,
 *   maxCrap: number | null}} CoverageFile
 * @typedef {{file: string, area: string, startLine: number, startCol: number,
 *   endLine: number, endCol: number, mutatorName: string, status: string,
 *   statusReason: string, replacement: string, batchId: string, evidenceRef: string,
 *   killedByCount: number, coveredByCount: number, staticFlag: boolean}} MutantRow
 * @typedef {MutantCounts & {detected: number, denom: number, scorePct: number | null,
 *   wilsonLowPct: number | null, wilsonHighPct: number | null}} ScoreObject
 * @typedef {{path: string, area: string, lines: number, cov: FileCoverage,
 *   maxCrap: number | null, mutStatus: string, mutation: ScoreObject}} FileRow
 * @typedef {{out: string | null, manifest: string | null, worktree: string | null,
 *   help: boolean}} ConsolidateOptions
 * @typedef {{path: string, name: string, cc: number, coverage: number,
 *   crap: number}} CrapScore
 */

/** Usage text printed by `--help`. */
export const USAGE = `Usage: node tools/audit/consolidate.mjs (--out <dir> | --manifest <path>) [options]

Consolidates completed mutation audit batches.

Required (one of):
  --out <dir>                 Audit directory; reads <dir>/manifest.json.
  --manifest <path>           Manifest path; derives the audit directory from it.

Options:
  --worktree <dir>            Override manifest.worktree for relative paths.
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
 * Parses the command line.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {ConsolidateOptions} Parsed options.
 */
export function parseArgs(argv) {
  /** @type {ConsolidateOptions} */
  const options = { out: null, manifest: null, worktree: null, help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--out") {
      options.out = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--manifest") {
      options.manifest = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--worktree") {
      options.worktree = readValue(argv, index, argument);
      index += 1;
    } else {
      throw new Error(`Unknown flag: ${argument}`);
    }
  }

  if (!options.help && options.out === null && options.manifest === null) {
    throw new Error("--out <dir> or --manifest <path> is required");
  }
  return options;
}

/**
 * @param {number} covered Covered count.
 * @param {number} total Total count.
 * @returns {number} Percentage with one decimal, or 0 when the total is zero.
 */
function pct(covered, total) {
  return total > 0 ? Number(((covered / total) * 100).toFixed(1)) : 0;
}

/**
 * Expands a mutant counter with the computed score and Wilson bounds.
 *
 * @param {MutantCounts} counts Mutant counts.
 * @returns {ScoreObject} Counts plus score fields.
 */
function scoreObject(counts) {
  const score = computeMutationScore(counts);
  return {
    ...counts,
    detected: score.detected,
    denom: score.denominator,
    scorePct: score.scorePct,
    wilsonLowPct: score.wilsonLowPct,
    wilsonHighPct: score.wilsonHighPct,
  };
}

/**
 * Reads the per-file coverage list written by `build-manifest.mjs`.
 *
 * @param {string} outDir Audit directory.
 * @returns {CoverageFile[]} Per-file coverage entries.
 */
function readCoverageFiles(outDir) {
  const coveragePath = path.join(outDir, "evidence", "suites", "coverage-by-file.json");
  if (!fs.existsSync(coveragePath)) {
    throw new Error(`Missing coverage-by-file.json: ${coveragePath}`);
  }
  const raw = parseJson(fs.readFileSync(coveragePath, "utf8"));
  if (!Array.isArray(raw)) {
    throw new Error("coverage-by-file.json must be an array");
  }
  const entries = /** @type {unknown} */ (raw);
  return /** @type {CoverageFile[]} */ (entries);
}

/**
 * Reads the optional CRAP report's top scores.
 *
 * @param {string} outDir Audit directory.
 * @returns {CrapScore[]} Up to ten highest CRAP scores.
 */
function readCrapTop10(outDir) {
  const crapPath = path.join(outDir, "evidence", "suites", "crap.json");
  if (!fs.existsSync(crapPath)) {
    return [];
  }
  const raw = parseJson(fs.readFileSync(crapPath, "utf8"));
  if (!isRecord(raw) || !Array.isArray(raw.scores)) {
    return [];
  }
  /** @type {CrapScore[]} */
  const scores = [];
  for (const score of raw.scores) {
    if (!isRecord(score)) {
      continue;
    }
    scores.push({
      path: typeof score.path === "string" ? score.path : "",
      name: typeof score.name === "string" ? score.name : "",
      cc: typeof score.cc === "number" ? score.cc : 0,
      coverage: typeof score.coverage === "number" ? score.coverage : 0,
      crap: typeof score.crap === "number" ? score.crap : 0,
    });
  }
  return scores.sort((a, b) => b.crap - a.crap).slice(0, 10);
}

/**
 * Consolidates the audit run and writes all artifacts under the manifest directory.
 *
 * @param {ConsolidateOptions} options Parsed options.
 * @returns {{summaryPath: string, mutantsPath: string, metricsPath: string}} Written paths.
 */
export function consolidate(options) {
  if (options.manifest === null && options.out === null) {
    throw new Error("--out <dir> or --manifest <path> is required");
  }
  const manifestPath =
    options.manifest !== null
      ? path.resolve(options.manifest)
      : path.join(path.resolve(options.out ?? "."), "manifest.json");
  const outDir = path.dirname(manifestPath);
  const manifest = readManifest(manifestPath);
  const worktree = path.resolve(options.worktree ?? manifest.worktree);
  const coverageFiles = readCoverageFiles(outDir);

  /** @type {Map<string, MutantRow>} */
  const uniqueMutants = new Map();
  let totalRawMutants = 0;
  let duplicatesRemoved = 0;
  let totalCompletedMs = 0;
  let totalAllAttemptsMs = 0;
  let replacedBatches = 0;
  /** @type {Record<string, number>} */
  const batchStatusCounts = {};
  /** @type {Array<{id: string, area: string, durationMs: number | null,
   *   rawMutants: number, duplicatesSkipped: number, counts: MutantCounts}>} */
  const perBatchStats = [];

  for (const batch of manifest.batches) {
    if (Array.isArray(batch.attempts)) {
      for (const attempt of batch.attempts) {
        if (typeof attempt.durationMs === "number") {
          totalAllAttemptsMs += attempt.durationMs;
        }
      }
    }
    if (batch.replacedBy) {
      replacedBatches += 1;
      continue;
    }
    batchStatusCounts[batch.status] = (batchStatusCounts[batch.status] ?? 0) + 1;
    if (batch.status === "completed" && typeof batch.durationMs === "number") {
      totalCompletedMs += batch.durationMs;
    }

    if (batch.status !== "completed" || !batch.reportJson) {
      continue;
    }
    const reportPath = path.join(outDir, batch.reportJson);
    if (!fs.existsSync(reportPath)) {
      continue;
    }

    const batchCounts = emptyMutantCounts();
    let batchRaw = 0;
    let batchDuplicates = 0;
    const report = parseJson(fs.readFileSync(reportPath, "utf8"));
    if (isRecord(report) && isRecord(report.files)) {
      for (const [fileKey, fileObject] of Object.entries(report.files)) {
        if (!isRecord(fileObject) || !Array.isArray(fileObject.mutants)) {
          continue;
        }
        const relative = path.isAbsolute(fileKey)
          ? toPosix(path.relative(worktree, fileKey))
          : toPosix(fileKey);
        for (const mutant of fileObject.mutants) {
          if (!isRecord(mutant)) {
            continue;
          }
          totalRawMutants += 1;
          batchRaw += 1;
          const status = typeof mutant.status === "string" ? mutant.status : "Other";
          addMutantStatus(batchCounts, status);

          const location = isRecord(mutant.location) ? mutant.location : {};
          const start = isRecord(location.start) ? location.start : {};
          const end = isRecord(location.end) ? location.end : {};
          const startLine = typeof start.line === "number" ? start.line : 0;
          const startCol = typeof start.column === "number" ? start.column : 0;
          const endLine = typeof end.line === "number" ? end.line : 0;
          const endCol = typeof end.column === "number" ? end.column : 0;
          const mutatorName = typeof mutant.mutatorName === "string" ? mutant.mutatorName : "";
          const replacement = typeof mutant.replacement === "string" ? mutant.replacement : "";
          const key = `${relative}|${startLine}:${startCol}-${endLine}:${endCol}|${mutatorName}|${replacement}`;

          /** @type {MutantRow} */
          const row = {
            file: relative,
            area: areaOf(relative),
            startLine,
            startCol,
            endLine,
            endCol,
            mutatorName,
            status,
            statusReason:
              typeof mutant.statusReason === "string"
                ? mutant.statusReason.replace(/\s+/gu, " ").trim().slice(0, 240)
                : "",
            replacement: replacement.replace(/\s+/gu, " ").trim().slice(0, 160),
            batchId: batch.id,
            evidenceRef: batch.reportJson,
            killedByCount: Array.isArray(mutant.killedBy) ? mutant.killedBy.length : 0,
            coveredByCount: Array.isArray(mutant.coveredBy) ? mutant.coveredBy.length : 0,
            staticFlag: mutant.static === true,
          };

          if (uniqueMutants.has(key)) {
            duplicatesRemoved += 1;
            batchDuplicates += 1;
          } else {
            uniqueMutants.set(key, row);
          }
        }
      }
    }

    perBatchStats.push({
      id: batch.id,
      area: batch.area,
      durationMs: typeof batch.durationMs === "number" ? batch.durationMs : null,
      rawMutants: batchRaw,
      duplicatesSkipped: batchDuplicates,
      counts: batchCounts,
    });
  }

  const sortedMutants = [...uniqueMutants.values()].sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.startLine - b.startLine ||
      a.startCol - b.startCol ||
      a.mutatorName.localeCompare(b.mutatorName) ||
      a.replacement.localeCompare(b.replacement),
  );

  const globalCounts = emptyMutantCounts();
  /** @type {Map<string, MutantCounts>} */
  const byArea = new Map();
  /** @type {Map<string, MutantCounts>} */
  const byFile = new Map();
  for (const mutant of sortedMutants) {
    addMutantStatus(globalCounts, mutant.status);
    const areaCounts = byArea.get(mutant.area) ?? emptyMutantCounts();
    addMutantStatus(areaCounts, mutant.status);
    byArea.set(mutant.area, areaCounts);
    const fileCounts = byFile.get(mutant.file) ?? emptyMutantCounts();
    addMutantStatus(fileCounts, mutant.status);
    byFile.set(mutant.file, fileCounts);
  }

  /** @type {FileRow[]} */
  const fileRows = coverageFiles.map((file) => {
    const counts = byFile.get(file.path) ?? emptyMutantCounts();
    const mutation = scoreObject(counts);
    const batchesForFile = manifest.batches.filter(
      (batch) =>
        !batch.replacedBy && batch.targets.some((target) => target.split(":")[0] === file.path),
    );
    const statuses = new Set(batchesForFile.map((batch) => batch.status));
    let mutStatus = "pending";
    if (statuses.size > 0 && [...statuses].every((status) => status === "completed")) {
      mutStatus = mutation.denom > 0 ? "complete" : "complete-no-active-mutants";
    } else if (statuses.has("timeout")) {
      mutStatus = "timeout";
    } else if (statuses.has("error")) {
      mutStatus = "error";
    } else if (statuses.has("running")) {
      mutStatus = "running";
    }
    return {
      path: file.path,
      area: file.area,
      lines: file.lines,
      cov: file.cov,
      maxCrap: file.maxCrap,
      mutStatus,
      mutation,
    };
  });

  const areaNames = [...new Set(fileRows.map((file) => file.area))].sort();
  const areaSummary = areaNames.map((area) => {
    const files = fileRows.filter((file) => file.area === area);
    let stmtCov = 0;
    let stmtTotal = 0;
    let brCov = 0;
    let brTotal = 0;
    let fnCov = 0;
    let fnTotal = 0;
    let lineCov = 0;
    let lineTotal = 0;
    for (const file of files) {
      stmtCov += file.cov.stmtCov;
      stmtTotal += file.cov.stmtTotal;
      brCov += file.cov.brCov;
      brTotal += file.cov.brTotal;
      fnCov += file.cov.fnCov;
      fnTotal += file.cov.fnTotal;
      lineCov += file.cov.lineCov;
      lineTotal += file.cov.lineTotal;
    }
    return {
      area,
      totalFiles: files.length,
      complete: files.filter((file) => file.mutStatus === "complete").length,
      noActive: files.filter((file) => file.mutStatus === "complete-no-active-mutants").length,
      timedOut: files.filter((file) => file.mutStatus === "timeout").length,
      pending: files.filter((file) => file.mutStatus === "pending").length,
      errored: files.filter((file) => file.mutStatus === "error").length,
      coverage: {
        stmtPct: pct(stmtCov, stmtTotal),
        stmtCov,
        stmtTotal,
        branchPct: pct(brCov, brTotal),
        brCov,
        brTotal,
        fnPct: pct(fnCov, fnTotal),
        fnCov,
        fnTotal,
        linePct: pct(lineCov, lineTotal),
        lineCov,
        lineTotal,
      },
      mutation: scoreObject(byArea.get(area) ?? emptyMutantCounts()),
    };
  });

  const summaryRows = [...fileRows]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file) => {
      const mutation = file.mutation;
      return [
        file.path,
        file.area,
        file.lines,
        file.cov.stmtPct,
        file.cov.brPct,
        file.cov.fnPct,
        file.cov.linePct,
        file.maxCrap === null ? "" : Number(file.maxCrap).toFixed(1),
        file.mutStatus,
        mutation.Killed,
        mutation.Timeout,
        mutation.Survived,
        mutation.NoCoverage,
        mutation.Ignored,
        mutation.RuntimeError,
        mutation.CompileError,
        mutation.detected,
        mutation.denom,
        mutation.scorePct !== null ? mutation.scorePct.toFixed(1) : "",
        mutation.wilsonLowPct !== null ? mutation.wilsonLowPct.toFixed(1) : "",
        mutation.wilsonHighPct !== null ? mutation.wilsonHighPct.toFixed(1) : "",
      ];
    });

  const mutantsRows = sortedMutants.map((mutant) => [
    mutant.file,
    mutant.area,
    mutant.startLine,
    mutant.startCol,
    mutant.endLine,
    mutant.endCol,
    mutant.mutatorName,
    mutant.status,
    mutant.staticFlag,
    mutant.killedByCount,
    mutant.coveredByCount,
    mutant.replacement,
    mutant.statusReason,
    mutant.batchId,
    mutant.evidenceRef,
  ]);

  const mutantsPath = path.join(outDir, "mutants.csv");
  const summaryPath = path.join(outDir, "summary.csv");
  const metricsPath = path.join(outDir, "evidence", "execution", "consolidated-metrics.json");

  atomicWriteText(mutantsPath, formatCsv(MUTANTS_HEADERS, mutantsRows));
  atomicWriteText(summaryPath, formatCsv(SUMMARY_HEADERS, summaryRows));

  const inventoryPath = path.join(outDir, "inventory.csv");
  if (fs.existsSync(inventoryPath)) {
    const rows = parseCsv(fs.readFileSync(inventoryPath, "utf8"));
    const header = rows[0];
    if (header) {
      const fileIndex = header.indexOf("file");
      const statusIndex = header.indexOf("mutation_status");
      if (fileIndex >= 0 && statusIndex >= 0) {
        /** @type {Map<string, string>} */
        const statusByFile = new Map(
          fileRows.map((file) => [file.path, mutationStatusToInventory(file.mutStatus)]),
        );
        const updated = rows.slice(1).map((row) => {
          const token = statusByFile.get(row[fileIndex]);
          if (token === undefined) {
            return row;
          }
          const next = [...row];
          next[statusIndex] = token;
          return next;
        });
        atomicWriteText(inventoryPath, formatCsv(header, updated));
      }
    }
  }

  const worstFiles = fileRows
    .filter((file) => file.mutation.denom > 0)
    .sort((a, b) => (a.mutation.scorePct ?? 100) - (b.mutation.scorePct ?? 100))
    .slice(0, 15);

  atomicWriteJson(metricsPath, {
    generatedAt: new Date().toISOString(),
    commitSha: manifest.commitSha,
    shortSha: manifest.shortSha ?? manifest.commitSha.slice(0, 7),
    batchStatusCounts,
    replacedBatches,
    totalCompletedMinutes: Number((totalCompletedMs / 60000).toFixed(2)),
    totalAllAttemptsMinutes: Number((totalAllAttemptsMs / 60000).toFixed(2)),
    totalRawMutants,
    totalUniqueMutants: sortedMutants.length,
    duplicatesRemoved,
    globalMutation: scoreObject(globalCounts),
    areaSummary,
    fileRows,
    worstFiles,
    crapTop10: readCrapTop10(outDir),
    runtimeErrors: sortedMutants.filter((mutant) => mutant.status === "RuntimeError"),
    compileErrors: sortedMutants.filter((mutant) => mutant.status === "CompileError"),
    timeouts: sortedMutants.filter((mutant) => mutant.status === "Timeout"),
    perBatchStats,
  });

  return { summaryPath, mutantsPath, metricsPath };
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
  const result = consolidate(options);
  process.stdout.write(
    `Summary: ${result.summaryPath}\nMutants: ${result.mutantsPath}\nMetrics: ${result.metricsPath}\n`,
  );
}

if (isEntryPoint(process.argv[1], fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`consolidate: ${message}\n`);
    process.exitCode = 1;
  }
}
