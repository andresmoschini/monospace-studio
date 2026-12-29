// Runs the batches of a mutation audit manifest with resume, timeouts, and injected execution.
//
// Guarantees kept from the original night run: the worktree HEAD must match the manifest SHA,
// completed batches are skipped only when both their report and summary exist, state is written
// atomically after every batch, and a batch that exceeds its timeout takes its whole process tree
// down with it. The core loop is `executeQueue(options, deps)` so tests can inject a fake
// `runBatch` and never invoke Stryker.

import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { isEntryPoint } from "../lib/entry-point.mjs";
import { cleanGitEnv } from "../lib/process.mjs";
import {
  REPORT_FILE,
  atomicWriteJson,
  atomicWriteText,
  countMutantsFromReport,
  emptyMutantCounts,
  parseJson,
  isRecord,
} from "./shared.mjs";

/**
 * @typedef {import("./shared.mjs").MutantCounts} MutantCounts
 * @typedef {{attempt: number, startedAt: string, finishedAt: string, durationMs: number,
 *   status: string, exitCode: number, logFile: string, reportJson: string | null,
 *   errorMsg: string | null}} BatchAttempt
 * @typedef {{id: string, phase: string, area: string, targets: string[], maxRanges: number,
 *   timeoutSeconds: number, status: string, attempts: BatchAttempt[], startedAt: string | null,
 *   finishedAt: string | null, durationMs: number | null, command: string,
 *   summaryFile: string, reportJson: string | null, logFile: string | null,
 *   replacedBy: string | null, notes: string, mutantCounts?: MutantCounts}} QueueBatch
 * @typedef {{commitSha: string, shortSha?: string, worktree: string,
 *   timing: {stopStartingNewBatchesAt: string}, batches: QueueBatch[]}} Manifest
 * @typedef {{status: string, exitCode: number, durationMs: number, logFile: string,
 *   reportJson: string | null, errorMsg: string | null}} BatchOutcome
 * @typedef {(worktree: string, batch: QueueBatch, outDir: string, attemptNum: number,
 *   timeoutMs: number) => Promise<BatchOutcome>} RunBatch
 * @typedef {{runBatch: RunBatch, readHeadSha?: (worktree: string) => string,
 *   now?: () => number}} QueueDeps
 * @typedef {{manifestPath: string, worktree?: string | null, phase?: string,
 *   only?: Set<string> | null, retryFailed?: boolean, timeoutScale?: number,
 *   deadline?: string | null, minRemainingSec?: number}} ExecuteOptions
 * @typedef {{manifest: string | null, worktree: string | null, phase: string,
 *   only: Set<string> | null, retryFailed: boolean, timeoutScale: number,
 *   deadline: string | null, minRemainingSec: number, help: boolean}} CliOptions
 */

/** Usage text printed by `--help`. */
export const USAGE = `Usage: node tools/audit/run-queue.mjs --manifest <path> [options]

Runs pending batches from a mutation audit manifest.

Required:
  --manifest <path>           Path to manifest.json.

Options:
  --worktree <dir>            Override manifest.worktree (when the worktree moved).
  --phase <all|pilot|campaign> Run only one phase (default: all).
  --only <id1,id2,...>        Run only the named batch ids.
  --retry-failed              Also retry pending, error, and timeout batches.
  --timeout-scale <n>         Multiplier for each batch timeout (default: 1).
  --deadline <ISO>            Stop starting new batches at this time (default: manifest timing).
  --min-remaining-sec <n>     Stop when less than n seconds remain (default: 120).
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
 * @returns {number} A positive number.
 */
function readPositiveNumber(raw, flag) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${flag} expects a positive number, got ${raw}`);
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
 * Parses the command line.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {CliOptions} Parsed options.
 */
export function parseArgs(argv) {
  /** @type {CliOptions} */
  const options = {
    manifest: null,
    worktree: null,
    phase: "all",
    only: null,
    retryFailed: false,
    timeoutScale: 1,
    deadline: null,
    minRemainingSec: 120,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--retry-failed") {
      options.retryFailed = true;
    } else if (argument === "--manifest") {
      options.manifest = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--worktree") {
      options.worktree = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--phase") {
      options.phase = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--only") {
      options.only = new Set(
        readValue(argv, index, argument)
          .split(",")
          .map((id) => id.trim())
          .filter((id) => id.length > 0),
      );
      index += 1;
    } else if (argument === "--timeout-scale") {
      options.timeoutScale = readPositiveNumber(readValue(argv, index, argument), argument);
      index += 1;
    } else if (argument === "--deadline") {
      options.deadline = readValue(argv, index, argument);
      index += 1;
    } else if (argument === "--min-remaining-sec") {
      options.minRemainingSec = readNonNegativeNumber(readValue(argv, index, argument), argument);
      index += 1;
    } else {
      throw new Error(`Unknown flag: ${argument}`);
    }
  }

  if (!["all", "pilot", "campaign"].includes(options.phase)) {
    throw new Error(`--phase expects all, pilot, or campaign, got ${options.phase}`);
  }
  if (!options.help && options.manifest === null) {
    throw new Error("--manifest <path> is required");
  }
  return options;
}

/**
 * Reads and validates a manifest file.
 *
 * @param {string} manifestPath Path to `manifest.json`.
 * @returns {Manifest} The manifest.
 */
export function readManifest(manifestPath) {
  const raw = parseJson(fs.readFileSync(manifestPath, "utf8"));
  if (!isRecord(raw)) {
    throw new Error("Manifest must be a JSON object");
  }
  if (typeof raw.commitSha !== "string") {
    throw new Error("Manifest is missing commitSha");
  }
  if (typeof raw.worktree !== "string") {
    throw new Error("Manifest is missing worktree");
  }
  if (!isRecord(raw.timing) || typeof raw.timing.stopStartingNewBatchesAt !== "string") {
    throw new Error("Manifest is missing timing.stopStartingNewBatchesAt");
  }
  if (!Array.isArray(raw.batches)) {
    throw new Error("Manifest is missing batches");
  }
  return /** @type {Manifest} */ (raw);
}

/**
 * @param {string} worktree Worktree root.
 * @returns {string} Current HEAD commit SHA.
 */
function gitHeadSha(worktree) {
  return execFileSync("git", ["-C", worktree, "rev-parse", "HEAD"], {
    encoding: "utf8",
    env: cleanGitEnv(),
  }).trim();
}

/**
 * Kills a process and its children.
 *
 * @param {number | undefined} pid Process id.
 * @returns {void}
 */
function killTree(pid) {
  if (pid === undefined) {
    return;
  }
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        process.kill(pid, "SIGKILL");
      }
    }
  } catch {
    // The process may already have exited.
  }
}

/**
 * @param {string} key Mutant counter key.
 * @returns {key is keyof MutantCounts} Whether it is a counter key.
 */
function isCountKey(key) {
  return [
    "Killed",
    "Timeout",
    "Survived",
    "NoCoverage",
    "CompileError",
    "RuntimeError",
    "Ignored",
    "Pending",
    "Other",
  ].includes(key);
}

/**
 * Writes `queue-summary.md` and `queue-status.json` under `<out>/evidence/execution/`.
 *
 * @param {Manifest} manifest The manifest.
 * @param {string} manifestPath Path to `manifest.json`.
 * @param {string} stopReason Why the loop stopped.
 * @returns {void}
 */
function writeQueueSummary(manifest, manifestPath, stopReason) {
  const outDir = path.dirname(manifestPath);
  const executionDir = path.join(outDir, "evidence", "execution");

  /** @type {Record<string, number>} */
  const byStatus = {};
  let totalDurationMs = 0;
  const aggregate = emptyMutantCounts();
  /** @type {string[]} */
  const rows = [];

  for (const batch of manifest.batches) {
    if (batch.replacedBy) {
      continue;
    }
    byStatus[batch.status] = (byStatus[batch.status] ?? 0) + 1;
    if (typeof batch.durationMs === "number") {
      totalDurationMs += batch.durationMs;
    }
    if (batch.status === "completed" && batch.reportJson) {
      const reportPath = path.join(outDir, batch.reportJson);
      const { counts } = countMutantsFromReport(reportPath);
      for (const key of Object.keys(aggregate)) {
        if (isCountKey(key)) {
          aggregate[key] += counts[key];
        }
      }
      const denominator = counts.Killed + counts.Timeout + counts.Survived + counts.NoCoverage;
      const detected = counts.Killed + counts.Timeout;
      const score = denominator > 0 ? `${((detected / denominator) * 100).toFixed(1)}%` : "n/a";
      const duration = typeof batch.durationMs === "number" ? batch.durationMs : 0;
      rows.push(
        `| ${batch.id} | ${batch.area} | ${batch.status} | ${(duration / 1000).toFixed(1)}s | ${detected}/${denominator} (${score}) | ${counts.Survived} | ${counts.NoCoverage} | ${counts.Timeout} | ${counts.Ignored} |`,
      );
    } else {
      const duration =
        typeof batch.durationMs === "number" ? `${(batch.durationMs / 1000).toFixed(1)}s` : "-";
      rows.push(
        `| ${batch.id} | ${batch.area} | ${batch.status} | ${duration} | - | - | - | - | - |`,
      );
    }
  }

  const denominator =
    aggregate.Killed + aggregate.Timeout + aggregate.Survived + aggregate.NoCoverage;
  const detected = aggregate.Killed + aggregate.Timeout;
  const score = denominator > 0 ? `${((detected / denominator) * 100).toFixed(1)}%` : "n/a";
  const lines = [
    `# Queue execution summary (${manifest.shortSha ?? manifest.commitSha.slice(0, 7)})`,
    "",
    `- Updated at: ${new Date().toISOString()}`,
    `- Stop reason: ${stopReason}`,
    `- SHA: \`${manifest.commitSha}\``,
    `- Deadline (stop starting new): \`${manifest.timing.stopStartingNewBatchesAt}\``,
    `- Total elapsed batch time: ${(totalDurationMs / 60000).toFixed(2)} min`,
    `- Status counts: ${JSON.stringify(byStatus)}`,
    `- Raw aggregate across completed batches (before cross-batch deduplication): killed=${aggregate.Killed}, timeout=${aggregate.Timeout}, survived=${aggregate.Survived}, noCoverage=${aggregate.NoCoverage}, denom=${denominator}, score=${score}, ignored=${aggregate.Ignored}, compileError=${aggregate.CompileError}, runtimeError=${aggregate.RuntimeError}`,
    "",
    "| Batch | Area | Status | Duration | Killed+Timeout/Denom | Survived | NoCov | Timeout | Ignored |",
    "| ----- | ---- | ------ | -------- | -------------------- | -------- | ----- | ------- | ------- |",
    ...rows,
    "",
  ];

  atomicWriteText(path.join(executionDir, "queue-summary.md"), lines.join("\n"));
  atomicWriteJson(path.join(executionDir, "queue-status.json"), {
    updatedAt: new Date().toISOString(),
    stopReason,
    commitSha: manifest.commitSha,
    byStatus,
    totalDurationMs,
    aggMutantsRaw: aggregate,
  });
}

/**
 * Executes one batch for real by spawning `tools/checks/mutation-sample.mjs`.
 *
 * @param {string} worktree Worktree root.
 * @param {QueueBatch} batch Batch to run.
 * @param {string} outDir Audit output directory (the manifest's directory).
 * @param {number} attemptNum Attempt number.
 * @param {number} timeoutMs Effective timeout in milliseconds.
 * @returns {Promise<BatchOutcome>} The attempt outcome.
 */
export function spawnRunBatch(worktree, batch, outDir, attemptNum, timeoutMs) {
  return new Promise((resolve) => {
    const mutationDir = path.join(outDir, "evidence", "mutation");
    fs.mkdirSync(mutationDir, { recursive: true });

    const logRelative = `evidence/mutation/${batch.id}-attempt${attemptNum}.log`;
    const logAbsolute = path.join(outDir, logRelative);
    const summaryAbsolute = path.join(outDir, batch.summaryFile);
    const sourceReport = path.join(worktree, REPORT_FILE);
    const destinationReportRelative = `evidence/mutation/${batch.id}.json`;
    const destinationReportAbsolute = path.join(outDir, destinationReportRelative);

    if (fs.existsSync(sourceReport)) {
      fs.rmSync(sourceReport, { force: true });
    }
    if (fs.existsSync(summaryAbsolute)) {
      fs.rmSync(summaryAbsolute, { force: true });
    }

    const scriptAbsolute = path.join(worktree, "tools", "checks", "mutation-sample.mjs");
    const args = [
      scriptAbsolute,
      ...batch.targets.flatMap((target) => ["--mutate", target]),
      "--max-ranges",
      String(batch.maxRanges),
      "--summary-file",
      summaryAbsolute,
    ];

    const logStream = fs.createWriteStream(logAbsolute, { flags: "w" });
    logStream.write(
      `# Batch ${batch.id} attempt ${attemptNum}\n# Started: ${new Date().toISOString()}\n# Worktree: ${worktree}\n# Command: ${process.execPath} ${args.join(" ")}\n\n`,
    );

    const startedMs = Date.now();
    let timedOut = false;
    let settled = false;

    const child = spawn(process.execPath, args, {
      cwd: worktree,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    child.stdout.on("data", (/** @type {Buffer} */ chunk) => {
      logStream.write(chunk);
    });
    child.stderr.on("data", (/** @type {Buffer} */ chunk) => {
      logStream.write(chunk);
    });

    const timer = setTimeout(() => {
      timedOut = true;
      logStream.write(
        `\n# TIMEOUT after ${Math.round(timeoutMs / 1000)}s - killing tree PID ${String(child.pid)}\n`,
      );
      killTree(child.pid);
    }, timeoutMs);

    /**
     * @param {number} exitCode Exit code, or -1 on spawn error.
     * @param {string | null} [errorMsg] Error message, if any.
     * @returns {void}
     */
    const finish = (exitCode, errorMsg = null) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - startedMs;
      logStream.write(
        `\n# Finished: ${new Date().toISOString()} durationMs=${durationMs} exitCode=${exitCode} timedOut=${timedOut}\n`,
      );
      logStream.end(() => {
        if (!timedOut && exitCode === 0 && fs.existsSync(sourceReport)) {
          fs.copyFileSync(sourceReport, destinationReportAbsolute);
          resolve({
            status: "completed",
            exitCode,
            durationMs,
            logFile: logRelative,
            reportJson: destinationReportRelative,
            errorMsg: null,
          });
        } else if (timedOut) {
          resolve({
            status: "timeout",
            exitCode,
            durationMs,
            logFile: logRelative,
            reportJson: null,
            errorMsg: `Timed out after ${Math.round(timeoutMs / 1000)}s`,
          });
        } else {
          resolve({
            status: "error",
            exitCode,
            durationMs,
            logFile: logRelative,
            reportJson: null,
            errorMsg:
              errorMsg ??
              `Exited with code ${exitCode} (report exists: ${String(fs.existsSync(sourceReport))})`,
          });
        }
      });
    };

    child.on("error", (error) => finish(-1, error.message));
    child.on("close", (code) => finish(code ?? -1));
  });
}

/**
 * Runs the queue: verifies the worktree SHA, skips completed batches with evidence, enqueues
 * eligible batches, and persists manifest and summary state.
 *
 * @param {ExecuteOptions} options Execution options.
 * @param {QueueDeps} deps Injected executor and optional clock/SHA reader.
 * @returns {Promise<{ranCount: number, stopReason: string, manifest: Manifest}>} Run summary.
 */
export async function executeQueue(options, deps) {
  const manifestPath = path.resolve(options.manifestPath);
  const outDir = path.dirname(manifestPath);
  const manifest = readManifest(manifestPath);
  const worktree = path.resolve(options.worktree ?? manifest.worktree);
  const readHead = deps.readHeadSha ?? gitHeadSha;
  const now = deps.now ?? (() => Date.now());
  const phase = options.phase ?? "all";
  const only = options.only ?? null;
  const retryFailed = options.retryFailed ?? false;
  const timeoutScale = options.timeoutScale ?? 1;
  const minRemainingSec = options.minRemainingSec ?? 120;
  const deadlineIso = options.deadline ?? manifest.timing.stopStartingNewBatchesAt;
  const deadlineMs = Date.parse(deadlineIso);
  if (Number.isNaN(deadlineMs)) {
    throw new Error(`Invalid deadline ISO: ${deadlineIso}`);
  }

  const headSha = readHead(worktree);
  if (headSha !== manifest.commitSha) {
    throw new Error(
      `Worktree HEAD (${headSha}) does not match manifest SHA (${manifest.commitSha})`,
    );
  }

  /** @type {Set<string>} */
  const retryStatuses = new Set(retryFailed ? ["pending", "error", "timeout"] : ["pending"]);
  let stopReason = "completed-queue";
  let ranCount = 0;

  for (const batch of manifest.batches) {
    if (phase !== "all" && batch.phase !== phase) {
      continue;
    }
    if (only !== null && !only.has(batch.id)) {
      continue;
    }
    if (batch.replacedBy) {
      continue;
    }

    if (batch.status === "completed") {
      const reportPath = batch.reportJson ? path.join(outDir, batch.reportJson) : null;
      const summaryPath = batch.summaryFile ? path.join(outDir, batch.summaryFile) : null;
      if (reportPath && fs.existsSync(reportPath) && summaryPath && fs.existsSync(summaryPath)) {
        continue;
      }
      batch.status = "pending";
      atomicWriteJson(manifestPath, manifest);
    }

    if (batch.status === "excluded") {
      continue;
    }
    if (!retryStatuses.has(batch.status)) {
      continue;
    }

    const remainingMs = deadlineMs - now();
    if (remainingMs < minRemainingSec * 1000) {
      stopReason = `deadline-reached (remaining=${Math.round(remainingMs / 1000)}s)`;
      break;
    }

    const attempts = Array.isArray(batch.attempts) ? batch.attempts : [];
    const attemptNum = attempts.length + 1;
    const baseTimeoutMs = Math.round((batch.timeoutSeconds || 900) * 1000 * timeoutScale);
    const budgetForBatch = remainingMs > 60000 ? remainingMs - 60000 : Math.max(1000, remainingMs);
    const effectiveTimeoutMs = Math.min(baseTimeoutMs, budgetForBatch);

    const startedAt = new Date(now()).toISOString();
    batch.status = "running";
    batch.startedAt = startedAt;
    atomicWriteJson(manifestPath, manifest);

    const outcome = await deps.runBatch(worktree, batch, outDir, attemptNum, effectiveTimeoutMs);
    ranCount += 1;

    const finishedAt = new Date(now()).toISOString();
    batch.attempts = attempts;
    batch.attempts.push({
      attempt: attemptNum,
      startedAt,
      finishedAt,
      durationMs: outcome.durationMs,
      status: outcome.status,
      exitCode: outcome.exitCode,
      logFile: outcome.logFile,
      reportJson: outcome.reportJson,
      errorMsg: outcome.errorMsg,
    });
    batch.status = outcome.status;
    batch.finishedAt = finishedAt;
    batch.durationMs = outcome.durationMs;
    batch.logFile = outcome.logFile;
    if (outcome.reportJson) {
      batch.reportJson = outcome.reportJson;
      const { counts } = countMutantsFromReport(path.join(outDir, outcome.reportJson));
      batch.mutantCounts = counts;
    }

    atomicWriteJson(manifestPath, manifest);
    writeQueueSummary(manifest, manifestPath, "in-progress");
  }

  writeQueueSummary(manifest, manifestPath, stopReason);
  return { ranCount, stopReason, manifest };
}

/**
 * Runs the CLI when this file is the entry point.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {Promise<void>} Resolves when the queue finishes.
 */
export async function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (options.manifest === null) {
    throw new Error("--manifest <path> is required");
  }
  const result = await executeQueue(
    {
      manifestPath: path.resolve(options.manifest),
      worktree: options.worktree,
      phase: options.phase,
      only: options.only,
      retryFailed: options.retryFailed,
      timeoutScale: options.timeoutScale,
      deadline: options.deadline,
      minRemainingSec: options.minRemainingSec,
    },
    { runBatch: spawnRunBatch },
  );
  process.stdout.write(`[QUEUE EXIT] ran=${result.ranCount} reason=${result.stopReason}\n`);
}

if (isEntryPoint(process.argv[1], fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`run-queue: ${message}\n`);
    process.exitCode = 1;
  });
}
