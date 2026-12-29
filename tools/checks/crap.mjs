// CRAP: the cost of a function's complexity where its tests do not reach.
//
// `CRAP = CC^2 * (1 - coverage)^3 + CC`. The score is what makes "100% green" mean something: a
// function of complexity 40 with 95% coverage still scores about 40.2, because the last five percent
// is where the branches nobody exercises live. The gate's `architecture` step owns complexity; this
// check crosses it with the V8 coverage report `vitest run --coverage` writes.
//
// The script is deliberately outside `tools/gate.mjs`. Measured on this tree, enabling V8 coverage
// in the gate's `test` step adds 3.7 s to 8.2 s (mean about 5.6 s over three paired runs), past the
// 5 s budget the wave set for the pre-commit loop. So coverage runs in `npm run check:crap` and in
// `.github/workflows/crap.yml`, while the local gate stays fast.
//
// The ceiling is a ratchet like `tools/architecture-baseline.json`: a function over `CRAP 30` must
// be recorded, and coming two points under the recorded value fails as a stale entry.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { cleanGitEnv } from "../lib/process.mjs";
import { scanRepository, toPosix, workspaceRoot } from "./ast-metrics.mjs";

/** Where the baseline lives, relative to the workspace root. */
export const BASELINE_FILE = "tools/crap-baseline.json";

/** The coverage report V8 writes through `@vitest/coverage-v8`, relative to the root. */
export const COVERAGE_FILE = "coverage/coverage-final.json";

/** Scores above this need a baseline entry. */
export const CEILING = 30;

/**
 * @typedef {import("./ast-metrics.mjs").FileMetrics} FileMetrics
 * @typedef {import("./ast-metrics.mjs").FunctionMetric} FunctionMetric
 * @typedef {{start: {line: number, column?: number}}} Location
 * @typedef {{statementMap: Record<string, Location>, s: Record<string, number>}} RawFileCoverage
 * @typedef {{line: number, column: number, count: number}} StatementCoverage
 * @typedef {{path: string, name: string, cc: number, coverage: number, crap: number}} FunctionScore
 * @typedef {{ceiling: number, functions: Record<string, number>}} Baseline
 * @typedef {{ok: boolean, errors: string[], scores: FunctionScore[]}} Evaluation
 */

/**
 * The CRAP score of one function.
 *
 * @param {number} cc Its cyclomatic complexity.
 * @param {number} coverage Its statement coverage, from 0 to 1.
 * @returns {number} The score, rounded to one decimal for comparison stability.
 */
export function crapScore(cc, coverage) {
  const uncovered = Math.max(0, Math.min(1, 1 - coverage));
  return Math.round((cc * cc * uncovered ** 3 + cc) * 10) / 10;
}

/**
 * Reads the coverage report, normalizing each file key to a root-relative POSIX path.
 *
 * @param {string} root Workspace root.
 * @returns {Map<string, StatementCoverage[]>} Statements by file.
 */
export function readCoverage(root) {
  const file = path.join(root, COVERAGE_FILE);
  if (!fs.existsSync(file)) {
    throw new Error(`${COVERAGE_FILE} is missing; run \`npm run test:coverage\` first`);
  }
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const raw = /** @type {Record<string, RawFileCoverage>} */ (parsed);
  /** @type {Map<string, StatementCoverage[]>} */
  const byPath = new Map();

  for (const [absolute, data] of Object.entries(raw)) {
    const relative = toPosix(path.relative(root, absolute));
    byPath.set(
      relative,
      Object.entries(data.statementMap).map(([id, location]) => ({
        line: location.start.line,
        column: location.start.column ?? 0,
        count: data.s[id] ?? 0,
      })),
    );
  }

  return byPath;
}

/**
 * Orders two positions in a file.
 *
 * @param {number} aLine Line of the first position.
 * @param {number} aColumn Column of the first position.
 * @param {number} bLine Line of the second position.
 * @param {number} bColumn Column of the second position.
 * @returns {number} Negative when the first position comes first.
 */
function comparePositions(aLine, aColumn, bLine, bColumn) {
  return aLine === bLine ? aColumn - bColumn : aLine - bLine;
}

/**
 * A function's statement coverage: statements inside its `(line, column)` span, minus the spans of
 * the functions nested in it, which are scored on their own.
 *
 * The span is what makes the mapping work on one line: a curried arrow or a callback passed as an
 * argument shares its lines with the enclosing function, so a line-only range cannot tell which of
 * the two a statement belongs to. A statement before the nested function's start column or after
 * its end column stays with the enclosing function.
 *
 * @param {StatementCoverage[]} statements The file's statements.
 * @param {FunctionMetric} fn The function to score.
 * @param {FunctionMetric[]} functions Every function in the file.
 * @returns {number} Coverage from 0 to 1; a function with no statements counts as fully covered.
 */
export function functionCoverage(statements, fn, functions) {
  const nested = functions.filter(
    (other) =>
      other !== fn &&
      comparePositions(other.startLine, other.startColumn, fn.startLine, fn.startColumn) >= 0 &&
      comparePositions(other.endLine, other.endColumn, fn.endLine, fn.endColumn) <= 0 &&
      (other.startLine !== fn.startLine ||
        other.startColumn !== fn.startColumn ||
        other.endLine !== fn.endLine ||
        other.endColumn !== fn.endColumn ||
        other.name !== fn.name),
  );

  let total = 0;
  let covered = 0;
  for (const statement of statements) {
    const afterStart =
      comparePositions(statement.line, statement.column, fn.startLine, fn.startColumn) >= 0;
    const beforeEnd =
      comparePositions(statement.line, statement.column, fn.endLine, fn.endColumn) <= 0;
    if (!afterStart || !beforeEnd) {
      continue;
    }
    const insideNested = nested.some(
      (inner) =>
        comparePositions(statement.line, statement.column, inner.startLine, inner.startColumn) >=
          0 &&
        comparePositions(statement.line, statement.column, inner.endLine, inner.endColumn) <= 0,
    );
    if (insideNested) {
      continue;
    }
    total += 1;
    if (statement.count > 0) {
      covered += 1;
    }
  }

  return total === 0 ? 1 : covered / total;
}

/**
 * Scores every measured function.
 *
 * @param {FileMetrics[]} metrics Measured files.
 * @param {Map<string, StatementCoverage[]>} coverage Statements by file.
 * @returns {FunctionScore[]} One score per function, in traversal order.
 */
export function scoreFunctions(metrics, coverage) {
  /** @type {FunctionScore[]} */
  const scores = [];

  for (const file of metrics) {
    const statements = coverage.get(file.path);
    for (const fn of file.functions) {
      // A file the report does not mention was not run at all. Scoring it 100% would hide a
      // function that no test loads, so an absent file is 0% rather than an empty, covered one.
      const coverageRatio =
        statements === undefined ? 0 : functionCoverage(statements, fn, file.functions);
      scores.push({
        path: file.path,
        name: fn.name,
        cc: fn.complexity,
        coverage: coverageRatio,
        crap: crapScore(fn.complexity, coverageRatio),
      });
    }
  }

  return scores;
}

/**
 * Reads the baseline.
 *
 * @param {string} root Workspace root.
 * @returns {Baseline} The parsed baseline.
 */
export function readBaseline(root) {
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(path.join(root, BASELINE_FILE), "utf8"));
  return /** @type {Baseline} */ (parsed);
}

/**
 * The baseline this tree's measured scores imply.
 *
 * @param {FunctionScore[]} scores Measured functions.
 * @param {number} [ceiling] Score above which an entry is recorded.
 * @returns {Baseline} Baseline with the ceiling of each over-budget score.
 */
export function baselineFor(scores, ceiling = CEILING) {
  /** @type {Record<string, number>} */
  const functions = {};
  for (const score of scores) {
    if (score.crap > ceiling) {
      functions[`${score.path}::${score.name}`] = Math.ceil(score.crap);
    }
  }
  // Sorted, so regenerating the baseline on another platform rewrites the same file.
  /** @type {Record<string, number>} */
  const sorted = {};
  for (const key of Object.keys(functions).sort()) {
    sorted[key] = functions[key];
  }
  return { ceiling, functions: sorted };
}

/**
 * Applies the ratchet: new over-budget scores fail, and so does a recorded score that the code has
 * outgrown in the other direction (two points of hysteresis, so platform noise cannot churn it).
 *
 * @param {FunctionScore[]} scores Measured functions.
 * @param {Baseline} baseline Recorded scores.
 * @returns {string[]} One message per regression or stale entry.
 */
export function ratchet(scores, baseline) {
  /** @type {Map<string, FunctionScore>} */
  const byKey = new Map(scores.map((score) => [`${score.path}::${score.name}`, score]));
  /** @type {string[]} */
  const errors = [];

  for (const score of scores) {
    if (score.crap <= baseline.ceiling) {
      continue;
    }
    const key = `${score.path}::${score.name}`;
    const allowed = baseline.functions[key];
    if (allowed === undefined) {
      errors.push(`CRAP: \`${key}\` is ${String(Math.ceil(score.crap))} and has no baseline entry`);
    } else if (Math.ceil(score.crap) > allowed) {
      errors.push(
        `CRAP: \`${key}\` rose from ${String(allowed)} to ${String(Math.ceil(score.crap))}`,
      );
    }
  }

  for (const [key, allowed] of Object.entries(baseline.functions)) {
    const score = byKey.get(key);
    if (score === undefined) {
      errors.push(`CRAP: baseline names \`${key}\`, which no longer exists`);
    } else if (score.crap <= baseline.ceiling) {
      errors.push(`CRAP: \`${key}\` is now ${String(score.crap)}, under the ceiling — remove it`);
    } else if (Math.ceil(score.crap) <= allowed - 2) {
      errors.push(
        `CRAP: \`${key}\` is now ${String(Math.ceil(score.crap))}, well under its ` +
          `${String(allowed)} baseline — lower it`,
      );
    }
  }

  return errors;
}

/**
 * Measures the tree and answers whether its CRAP scores still fit the baseline.
 *
 * @param {string} root Workspace root.
 * @param {Baseline} [baseline] Recorded scores; read from disk when omitted.
 * @returns {Evaluation} The verdict and the scores behind it.
 */
export function evaluate(root, baseline = readBaseline(root)) {
  const metrics = scanRepository(root);
  const scores = scoreFunctions(metrics, readCoverage(root));
  const errors = ratchet(scores, baseline);
  return { ok: errors.length === 0, errors, scores };
}

/**
 * Lists the files changed against a ref, for a diff-scoped report.
 *
 * @param {string} root Workspace root.
 * @param {string} base Ref to compare against.
 * @returns {Set<string>} Changed paths, root-relative and POSIX.
 */
export function changedFiles(root, base) {
  const result = spawnSync("git", ["diff", "--name-only", `${base}...HEAD`], {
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
 * Formats a score row for the report.
 *
 * @param {FunctionScore} score One measured function.
 * @returns {string} A fixed-width row.
 */
function formatRow(score) {
  const percent = (score.coverage * 100).toFixed(1).padStart(5);
  return (
    `${percent}%  ${score.crap.toFixed(1).padStart(6)}  ${String(score.cc).padStart(3)}  ` +
    `${score.path}::${score.name}`
  );
}

/** Flags this script takes without a value. */
const BOOLEAN_FLAGS = new Set(["--report", "--json"]);

/** Flags this script takes with one value. */
const VALUE_FLAGS = new Set(["--base", "--file"]);

/**
 * Parses the flags this script accepts.
 *
 * A misspelt flag, a flag that is repeated with another value, or a value that is missing or that
 * is itself a flag is an error rather than a silently ignored argument: a CI job that passes
 * `--base --head` should fail loudly, not report on the whole tree.
 *
 * @param {string[]} argv Arguments after the script name.
 * @returns {{report: boolean, json: boolean, base: string | undefined,
 *   file: string | undefined}} The options.
 * @throws {Error} When a flag or its value is not valid.
 */
export function parseArgs(argv) {
  let report = false;
  let json = false;
  /** @type {string | undefined} */
  let base;
  /** @type {string | undefined} */
  let file;

  /**
   * Stores one option value, refusing a repeat.
   *
   * @param {"--base" | "--file"} flag The flag just read.
   * @param {string} value Its value.
   */
  const setValue = (flag, value) => {
    if (flag === "--base") {
      if (base !== undefined) {
        throw new Error(`${flag} was passed more than once`);
      }
      base = value;
    } else {
      if (file !== undefined) {
        throw new Error(`${flag} was passed more than once`);
      }
      file = value;
    }
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (BOOLEAN_FLAGS.has(arg)) {
      if (arg === "--report") {
        report = true;
      } else {
        json = true;
      }
      continue;
    }
    if (!VALUE_FLAGS.has(arg)) {
      throw new Error(`unknown argument \`${arg}\`; expected --report, --json, --base or --file`);
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${arg} needs a value`);
    }
    setValue(/** @type {"--base" | "--file"} */ (arg), value);
    index += 1;
  }

  if ((base !== undefined || file !== undefined) && !report) {
    throw new Error("--base and --file only shape --report; pass --report too");
  }
  if (json && report) {
    throw new Error("--json cannot be combined with --report");
  }

  return { report, json, base, file };
}

/** Runs the check as a program. */
function main() {
  const root = workspaceRoot();

  try {
    const options = parseArgs(process.argv.slice(2));
    const baseline = readBaseline(root);
    const evaluation = evaluate(root, baseline);

    if (options.json) {
      console.log(JSON.stringify(evaluation, null, 2));
      for (const error of evaluation.errors) {
        console.error(`  x ${error}`);
      }
      process.exitCode = evaluation.ok ? 0 : 1;
      return;
    }

    if (options.report) {
      const changed = options.base === undefined ? undefined : changedFiles(root, options.base);
      const shown = evaluation.scores
        .filter((score) => options.file === undefined || score.path === options.file)
        .filter((score) => changed === undefined || changed.has(score.path))
        .filter((score) => score.crap > baseline.ceiling || score.coverage < 1)
        .sort((left, right) => right.crap - left.crap);

      console.log("coverage     CRAP   CC  function");
      for (const score of shown) {
        console.log(formatRow(score));
      }
      console.log(
        `\n${String(shown.length)} function(s) over the CRAP ${String(baseline.ceiling)} ` +
          "ceiling or under full coverage",
      );
    }

    for (const error of evaluation.errors) {
      console.error(`  x ${error}`);
    }

    if (evaluation.ok) {
      console.log(
        `CRAP: no regressions and no stale baseline entries (ceiling ${String(baseline.ceiling)})`,
      );
      process.exitCode = 0;
    } else {
      console.error(`CRAP: ${String(evaluation.errors.length)} problem(s)`);
      process.exitCode = 1;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`CRAP: ${message}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
