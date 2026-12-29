// Mutation sampling, scoped to the lines a pull request changed.
//
// A full mutation run over this tree would take many minutes; a pull request changes a few dozen
// lines. This script takes the changed ranges from `git diff --unified=0`, or one explicit
// `file:start-end` block such as a function inside `App.tsx`, samples a bounded number of them
// deterministically, hands them to Stryker, and reports the mutation score with a Wilson 95%
// interval and a `GO` / `NO-GO` / `INCONCLUSIVE` verdict.
//
// It is advisory: a `NO-GO` is information for the reviewer, not a blocked merge, while the floors
// are calibrated. The verdict comes from `tools/checks/wilson.mjs`, not from a bare percentage.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { cleanGitEnv } from "../lib/process.mjs";
import { toPosix, workspaceRoot } from "./ast-metrics.mjs";
import { toolEntryPoint } from "../lib/npm-tool.mjs";
import { classifyMutationScore } from "./wilson.mjs";

/** Prefixes whose changed lines are worth mutating. */
const ELIGIBLE_PREFIXES = ["src/", "shared/", "worker/"];

/** Extensions a mutated file must have. */
const ELIGIBLE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);

/** Where Stryker writes the JSON report, relative to the root (matches `stryker.config.mjs`). */
export const REPORT_FILE = "reports/mutation/mutation.json";

/** How many changed ranges a run samples unless told otherwise. */
export const DEFAULT_MAX_RANGES = 30;

/** Largest line window a diff-derived range is split into before sampling. */
export const CHUNK_LINES = 20;

/** Total sampled lines a diff-mode run takes unless `--max-lines` says otherwise. */
export const DEFAULT_MAX_LINES = 60;

/**
 * @typedef {{path: string, start?: number, end?: number}} Range A block, or a whole file when
 *   `start` and `end` are absent.
 * @typedef {{path: string, start: number, end: number}} LineRange A block with a line range.
 * @typedef {{mutatorName: string, status: string, location?: {start: {line: number}}}} Mutant
 * @typedef {Mutant & {file: string}} Survivor A mutant the tests did not notice, with its file.
 * @typedef {{files: Record<string, {mutants: Mutant[]}>}} MutationReport
 * @typedef {{ranges: Range[], maxRanges: number, maxLines: number | undefined, seed: string,
 *   base: string | undefined, head: string, summaryFile: string | undefined}} Options
 * @typedef {{killed: number, total: number, survivors: Survivor[], verdict: string,
 *   low: number, high: number, score: number}} Summary
 */

/**
 * Whether a changed file is one worth mutating.
 *
 * @param {string} relativePath Workspace-relative POSIX path.
 * @returns {boolean} Whether the file is product source.
 */
export function isEligible(relativePath) {
  if (!ELIGIBLE_PREFIXES.some((prefix) => relativePath.startsWith(prefix))) {
    return false;
  }
  if (relativePath.startsWith("src/test/")) {
    return false;
  }
  if (/\.(test|spec)\./u.test(relativePath)) {
    return false;
  }
  // A declaration file holds only types, the same exclusion `ast-metrics.mjs` makes.
  if (/\.d\.ts$/u.test(relativePath)) {
    return false;
  }
  return ELIGIBLE_EXTENSIONS.has(path.extname(relativePath));
}

/**
 * Parses one `file:start-end` or `file` specification.
 *
 * A bare path means the whole file, which Stryker accepts natively and the plan uses to mutate a
 * module without naming a block.
 *
 * @param {string} spec The argument as written.
 * @returns {Range} The range it names.
 * @throws {Error} When the specification is malformed.
 */
export function parseMutateSpec(spec) {
  const trimmed = spec.trim();
  const match = /^(?<file>.+):(?<start>\d+)-(?<end>\d+)$/u.exec(trimmed);
  if (match?.groups === undefined) {
    const file = toPosix(trimmed);
    if (file === "" || file.includes(":")) {
      throw new Error(`expected \`file:start-end\` or \`file\`, got \`${spec}\``);
    }
    return { path: file };
  }
  const start = Number(match.groups.start);
  const end = Number(match.groups.end);
  if (start < 1 || end < start) {
    throw new Error(`invalid line range in \`${spec}\``);
  }
  return { path: toPosix(match.groups.file), start, end };
}

/**
 * Splits line ranges larger than `chunkLines` into bounded windows.
 *
 * A newly created file or a large refactor can change hundreds of lines in one merged diff
 * range; chunking turns it into windows that sampling can choose between, instead of one giant
 * range that bypasses both `--max-ranges` and `--max-lines`. Whole-file ranges carry no line
 * bounds and are kept as they are.
 *
 * @param {Range[]} ranges Ranges to split.
 * @param {number} [chunkLines] Largest window size; defaults to `CHUNK_LINES`.
 * @returns {Range[]} The ranges in the same order, with large line ranges split.
 */
export function chunkRanges(ranges, chunkLines = CHUNK_LINES) {
  /** @type {Range[]} */
  const chunked = [];
  for (const range of ranges) {
    if (
      range.start === undefined ||
      range.end === undefined ||
      range.end - range.start + 1 <= chunkLines
    ) {
      chunked.push({ ...range });
      continue;
    }
    for (let start = range.start; start <= range.end; start += chunkLines) {
      chunked.push({
        path: range.path,
        start,
        end: Math.min(start + chunkLines - 1, range.end),
      });
    }
  }
  return chunked;
}

/**
 * Extracts the added-line ranges from a `git diff --unified=0` text.
 *
 * Merges overlapping and adjacent ranges per file, so two nearby hunks become one mutant scope,
 * then splits each merged range into windows no larger than `CHUNK_LINES`.
 *
 * @param {string} diffText The diff.
 * @returns {Range[]} Eligible added-line ranges, chunked and sorted.
 */
export function parseDiff(diffText) {
  /** @type {Map<string, LineRange[]>} */
  const byFile = new Map();
  let current = "";

  for (const line of diffText.split(/\r?\n/u)) {
    // Only a real file header counts: an added line whose text starts with `++` also renders as
    // `+++ ...`, and mistaking it for a header would drop the rest of the hunk.
    if (line.startsWith("+++ b/") || line === "+++ /dev/null") {
      const name = line.slice(4).trim();
      current = name === "/dev/null" ? "" : toPosix(name.replace(/^b\//u, ""));
      if (current !== "" && isEligible(current) && !byFile.has(current)) {
        byFile.set(current, []);
      }
      continue;
    }
    if (current === "" || !line.startsWith("@@")) {
      continue;
    }
    const match = /^@@ -\d+(?:,\d+)? \+(?<start>\d+)(?:,(?<count>\d+))? @@/u.exec(line);
    if (match?.groups === undefined) {
      continue;
    }
    const start = Number(match.groups.start);
    const count = Number(match.groups.count ?? "1");
    if (count === 0) {
      continue;
    }
    byFile.get(current)?.push({ path: current, start, end: start + count - 1 });
  }

  /** @type {LineRange[]} */
  const merged = [];
  for (const ranges of byFile.values()) {
    ranges.sort((left, right) => left.start - right.start);
    /** @type {LineRange | null} */
    let open = null;
    for (const range of ranges) {
      if (open !== null && range.start <= open.end + 1) {
        open.end = Math.max(open.end, range.end);
      } else {
        if (open !== null) {
          merged.push(open);
        }
        open = { ...range };
      }
    }
    if (open !== null) {
      merged.push(open);
    }
  }

  return chunkRanges(merged).sort(compareRanges);
}

/**
 * A 32-bit seed from a string, so the same `--seed` always samples the same ranges.
 *
 * @param {string} text Seed material.
 * @returns {number} The derived seed.
 */
export function hashSeed(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * A deterministic pseudo-random generator (mulberry32).
 *
 * @param {number} seed Its seed.
 * @returns {() => number} Numbers in `[0, 1)`.
 */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Orders ranges by path, then by start line; a whole file comes first.
 *
 * @param {Range} left One range.
 * @param {Range} right Another range.
 * @returns {number} Negative when `left` comes first.
 */
function compareRanges(left, right) {
  return left.path.localeCompare(right.path) || (left.start ?? 0) - (right.start ?? 0);
}

/**
 * Whether `ranges` would exceed `maxLines` if taken as a whole.
 *
 * A whole-file range carries no line count and counts as taking the entire budget on its own, so
 * a mix of more than one range that includes a whole file always requires selection.
 *
 * @param {Range[]} ranges Ranges to check.
 * @param {number | undefined} maxLines Total line budget, or `undefined` for unbounded.
 * @returns {boolean} Whether the ranges exceed the line budget.
 */
function exceedsLineBudget(ranges, maxLines) {
  if (maxLines === undefined) {
    return false;
  }
  let lines = 0;
  for (const range of ranges) {
    if (range.start === undefined || range.end === undefined) {
      return ranges.length > 1;
    }
    lines += range.end - range.start + 1;
    if (lines > maxLines) {
      return true;
    }
  }
  return false;
}

/**
 * Samples at most `maxRanges` ranges within an optional `maxLines` budget, deterministically for
 * a given seed.
 *
 * Shuffling happens before applying either cap so a line-budgeted diff samples across every
 * changed file instead of starving later paths in alphabetical order; the chosen ranges are
 * sorted by path and line only afterward for display.
 *
 * @param {Range[]} ranges Available ranges.
 * @param {number} maxRanges Upper bound on range count.
 * @param {string} seed Seed material.
 * @param {number} [maxLines] Optional total line budget.
 * @returns {Range[]} The sample, in range order.
 */
export function sampleRanges(ranges, maxRanges, seed, maxLines = undefined) {
  const sorted = [...ranges].sort(compareRanges);
  if (sorted.length <= maxRanges && !exceedsLineBudget(sorted, maxLines)) {
    return sorted;
  }

  const random = mulberry32(hashSeed(seed));
  const shuffled = [...sorted];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }

  return limitRanges(shuffled, maxLines).slice(0, maxRanges).sort(compareRanges);
}

/**
 * Keeps ranges within a total line budget.
 *
 * Walks `ranges` in order, taking every range that still fits the remaining budget instead of
 * stopping at the first oversized entry. When no range fits on its own, trims the first bounded
 * range so the sample never exceeds the cap. A whole-file range carries no line bounds and counts
 * as one indivisible window. `undefined` means no cap, so the input is returned unchanged.
 *
 * @param {Range[]} ranges Candidate ranges, in selection order.
 * @param {number | undefined} maxLines Total line budget, or `undefined` for unbounded.
 * @returns {Range[]} The ranges that fit the budget.
 */
export function limitRanges(ranges, maxLines) {
  if (maxLines === undefined) {
    return ranges;
  }

  /** @type {Range[]} */
  const selected = [];
  let lines = 0;

  for (const range of ranges) {
    if (range.start === undefined || range.end === undefined) {
      if (selected.length === 0) {
        selected.push(range);
        break;
      }
      continue;
    }
    const remaining = maxLines - lines;
    if (remaining <= 0) {
      break;
    }
    const size = range.end - range.start + 1;
    if (size <= remaining) {
      selected.push(range);
      lines += size;
    }
  }

  if (selected.length === 0 && ranges.length > 0) {
    const first = ranges[0];
    if (first.start !== undefined && first.end !== undefined) {
      selected.push({ ...first, end: first.start + maxLines - 1 });
    }
  }

  return selected;
}

/** Statuses that carry a result about the tests, as `mutation-testing-metrics` counts them. */
const VALID_STATUSES = new Set(["Killed", "Timeout", "Survived", "NoCoverage"]);

/**
 * Counts the mutants Stryker reported and classifies the sample.
 *
 * Only the four valid statuses count toward the score, which is the same set
 * `mutation-testing-metrics` uses: a `CompileError`, `Ignored`, `RuntimeError` or `Pending` mutant
 * says nothing about whether the tests would notice a change. A timeout counts as killed: the
 * mutation made the suite hang instead of pass.
 *
 * @param {MutationReport} report Stryker's JSON report.
 * @param {{goFloor?: number, noGoCeiling?: number}} [floors] Decision boundaries.
 * @returns {Summary} Killed, total, survivors and the verdict.
 */
export function summarize(report, floors = {}) {
  /** @type {Survivor[]} */
  const survivors = [];
  let killed = 0;
  let total = 0;

  for (const [filePath, file] of Object.entries(report.files)) {
    for (const mutant of file.mutants) {
      if (!VALID_STATUSES.has(mutant.status)) {
        continue;
      }
      total += 1;
      if (mutant.status === "Killed" || mutant.status === "Timeout") {
        killed += 1;
      } else {
        // The file path is the report's key, so it has to travel with the survivor.
        survivors.push({ ...mutant, file: toPosix(filePath) });
      }
    }
  }

  const result = classifyMutationScore(killed, total, floors);
  return {
    killed,
    total,
    survivors,
    verdict: result.verdict,
    low: result.low,
    high: result.high,
    score: result.score,
  };
}

/**
 * Reads the report Stryker wrote.
 *
 * @param {string} root Workspace root.
 * @returns {MutationReport} The parsed report.
 */
export function readReport(root) {
  const file = path.join(root, REPORT_FILE);
  if (!fs.existsSync(file)) {
    throw new Error(`${REPORT_FILE} is missing; did Stryker fail to run?`);
  }
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  return /** @type {MutationReport} */ (parsed);
}

/**
 * The Stryker arguments for a sample.
 *
 * Stryker registers `--mutate` without an accumulator, so a repeated flag keeps only its last
 * value and silently drops every earlier range. One comma-joined argument is the form Stryker
 * splits itself.
 *
 * @param {Range[]} ranges The sample.
 * @returns {string[]} Arguments for the Stryker entry point.
 */
export function buildStrykerArgs(ranges) {
  const list = ranges
    .map((range) =>
      range.start === undefined || range.end === undefined
        ? range.path
        : `${range.path}:${String(range.start)}-${String(range.end)}`,
    )
    .join(",");
  return ["run", "--mutate", list];
}

/**
 * The added-line ranges between a base ref and a head ref.
 *
 * Both refs are explicit because a pull request checkout puts GitHub's synthetic merge commit on
 * `HEAD`, which can carry changes the base branch received after `base.sha`.
 *
 * @param {string} root Workspace root.
 * @param {string} base Ref to diff against.
 * @param {string} [head] Ref to diff to.
 * @returns {Range[]} Changed ranges.
 */
export function changedRanges(root, base, head = "HEAD") {
  const result = spawnSync("git", ["diff", "--unified=0", `${base}...${head}`], {
    cwd: root,
    encoding: "utf8",
    env: cleanGitEnv(),
  });
  if (result.status !== 0) {
    const detail = (result.stderr ?? result.error?.message ?? "").trim();
    throw new Error(`git diff against \`${base}\` failed: ${detail}`);
  }
  return parseDiff(result.stdout);
}

/** Flags this script takes with one value. */
const VALUE_FLAGS = new Set([
  "--mutate",
  "--base",
  "--head",
  "--seed",
  "--max-ranges",
  "--max-lines",
  "--summary-file",
]);

/**
 * Parses the flags this script accepts.
 *
 * A misspelt flag, a repeated single-value flag, or a flag whose value is missing or is itself a
 * flag is an error: a CI job that passes `--base --head` should fail, not sample the whole tree.
 * `--mutate` may repeat, once per range.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {Options} The options.
 * @throws {Error} When a flag or its value is not valid.
 */
export function parseArgs(argv) {
  /** @type {Range[]} */
  const ranges = [];
  /** @type {Map<string, string>} */
  const values = new Map();

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!VALUE_FLAGS.has(arg)) {
      throw new Error(
        `unknown argument \`${arg}\`; expected --mutate, --base, --head, --seed, ` +
          "--max-ranges, --max-lines or --summary-file",
      );
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${arg} needs a value`);
    }
    if (arg === "--mutate") {
      ranges.push(parseMutateSpec(value));
    } else {
      if (values.has(arg)) {
        throw new Error(`${arg} was passed more than once`);
      }
      values.set(arg, value);
    }
    index += 1;
  }

  const rawMaxRanges = values.get("--max-ranges") ?? String(DEFAULT_MAX_RANGES);
  const maxRanges = Number(rawMaxRanges);
  if (!Number.isInteger(maxRanges) || maxRanges < 1) {
    throw new Error(`--max-ranges needs a positive whole number, got \`${rawMaxRanges}\``);
  }

  const rawMaxLines = values.get("--max-lines");
  let maxLines;
  if (rawMaxLines === undefined) {
    // Diff mode caps sampled lines by default; explicit --mutate calls keep their own scope.
    maxLines = ranges.length === 0 ? DEFAULT_MAX_LINES : undefined;
  } else {
    maxLines = Number(rawMaxLines);
    if (!Number.isInteger(maxLines) || maxLines < 1) {
      throw new Error(`--max-lines needs a positive whole number, got \`${rawMaxLines}\``);
    }
  }

  return {
    ranges,
    maxRanges,
    maxLines,
    seed: values.get("--seed") ?? "mutation-sample",
    base: values.get("--base"),
    head: values.get("--head") ?? "HEAD",
    summaryFile: values.get("--summary-file"),
  };
}

/**
 * The note a run writes when the diff has nothing to mutate.
 *
 * @returns {string} Markdown.
 */
export function formatEmptySummary() {
  return "## Mutation sampling\n\n- No eligible changed ranges; nothing to mutate.\n";
}

/**
 * Appends Markdown to a step summary file.
 *
 * GitHub appends `$GITHUB_STEP_SUMMARY`, so this appends too, and creates the file when it does
 * not exist yet.
 *
 * @param {string} file Destination.
 * @param {string} markdown Content to add.
 */
export function appendSummary(file, markdown) {
  fs.appendFileSync(file, markdown, "utf8");
}

/**
 * Formats the sample as Markdown for a step summary.
 *
 * @param {Range[]} ranges The sample.
 * @param {Summary} summary Its result.
 * @returns {string} Markdown.
 */
export function formatSummary(ranges, summary) {
  const percent = (/** @type {number} */ value) => `${(value * 100).toFixed(1)}%`;
  const lines = [
    "## Mutation sampling",
    "",
    `- Ranges sampled: ${String(ranges.length)}`,
    `- Mutants: ${String(summary.killed)} killed of ${String(summary.total)}`,
    `- Score: ${percent(summary.score)}`,
    `- Wilson 95%: ${percent(summary.low)} – ${percent(summary.high)}`,
    `- Verdict: **${summary.verdict}**`,
    "",
    "| File | Lines |",
    "| ---- | ----- |",
    ...ranges.map(
      (range) =>
        `| \`${range.path}\` | ` +
        `${
          range.start === undefined || range.end === undefined
            ? "all"
            : `${String(range.start)}–${String(range.end)}`
        } |`,
    ),
  ];

  if (summary.survivors.length > 0) {
    lines.push("", "### Survivors", "");
    for (const mutant of summary.survivors) {
      const line = mutant.location?.start.line ?? 0;
      lines.push(
        `- \`${mutant.file}:${String(line)}\` — \`${mutant.mutatorName}\` (\`${mutant.status}\`)`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

/** Runs the sampler as a program. */
function main() {
  const root = workspaceRoot();

  try {
    const options = parseArgs(process.argv.slice(2));
    const changed =
      options.ranges.length > 0
        ? options.ranges
        : changedRanges(root, options.base ?? "origin/main", options.head);
    const ranges = sampleRanges(changed, options.maxRanges, options.seed, options.maxLines);

    if (ranges.length === 0) {
      console.log("mutation-sample: no eligible changed ranges; nothing to mutate.");
      if (options.summaryFile !== undefined) {
        appendSummary(options.summaryFile, formatEmptySummary());
      }
      process.exitCode = 0;
      return;
    }

    const entry = toolEntryPoint(root, "@stryker-mutator/core", "stryker");
    const args = buildStrykerArgs(ranges);

    // Remove the previous report, so a run that writes nothing cannot be read as this run's result.
    const reportPath = path.join(root, REPORT_FILE);
    fs.rmSync(reportPath, { force: true });

    const result = spawnSync(process.execPath, [entry, ...args], { cwd: root, stdio: "inherit" });
    if (result.status !== 0) {
      throw new Error(`Stryker exited with status ${String(result.status ?? "null")}`);
    }

    const summary = summarize(readReport(root));
    const markdown = formatSummary(ranges, summary);
    console.log(`\n${markdown}`);
    if (options.summaryFile !== undefined) {
      appendSummary(options.summaryFile, markdown);
    }
    process.exitCode = 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`mutation-sample: ${message}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
