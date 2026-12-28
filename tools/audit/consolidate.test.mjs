// Tests for the reusable mutation audit consolidator.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { wilsonInterval95 } from "../checks/wilson.mjs";
import { consolidate, parseArgs } from "./consolidate.mjs";
import {
  INVENTORY_HEADERS,
  MUTANTS_HEADERS,
  SUMMARY_HEADERS,
  formatCsv,
  parseCsv,
  parseJson,
} from "./shared.mjs";

/**
 * @typedef {{totalRawMutants: number, totalUniqueMutants: number, duplicatesRemoved: number,
 *   batchStatusCounts: Record<string, number>, replacedBatches: number,
 *   totalCompletedMinutes: number,
 *   globalMutation: {Killed: number, Survived: number, NoCoverage: number, RuntimeError: number,
 *     Ignored: number, detected: number, denom: number, scorePct: number | null,
 *     wilsonLowPct: number | null, wilsonHighPct: number | null},
 *   fileRows: Array<{path: string, mutStatus: string, mutation: {denom: number}}>,
 *   areaSummary: Array<{area: string}>,
 *   crapTop10: Array<{path: string}>,
 *   runtimeErrors: Array<{status: string}>,
 *   perBatchStats: Array<{id: string}>}} Metrics
 */

/**
 * @param {string} absolute Path to write.
 * @param {unknown} value JSON value.
 * @returns {void}
 */
function writeJson(absolute, value) {
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/**
 * @param {string} absolute Path to write.
 * @param {string} text File content.
 * @returns {void}
 */
function writeText(absolute, text) {
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, text, "utf8");
}

/**
 * @param {number} line Start line.
 * @param {number} column Start column.
 * @param {string} mutator Mutator name.
 * @param {string} status Status.
 * @param {string} replacement Replacement text.
 * @returns {object} A Stryker-like mutant entry.
 */
function mutant(line, column, mutator, status, replacement) {
  return {
    status,
    mutatorName: mutator,
    replacement,
    location: {
      start: { line, column },
      end: { line, column: column + 3 },
    },
    killedBy: ["test"],
    coveredBy: ["test"],
    statusReason: "reason  with   spaces",
    static: false,
  };
}

/**
 * @param {import("node:test").TestContext} t Test context.
 * @returns {{outDir: string, worktree: string, manifestPath: string}} Fixture setup.
 */
function setup(t) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-consolidate-"));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  const worktree = path.join(outDir, "worktree");
  const manifestPath = path.join(outDir, "manifest.json");

  const batches = [
    {
      id: "a-full",
      phase: "campaign",
      area: "src/root",
      targets: ["src/a.ts"],
      maxRanges: 1,
      timeoutSeconds: 60,
      status: "completed",
      attempts: [{ durationMs: 1000 }],
      durationMs: 1000,
      reportJson: "evidence/mutation/a-full.json",
      replacedBy: null,
    },
    {
      id: "a-window",
      phase: "campaign",
      area: "src/root",
      targets: ["src/a.ts:1-10"],
      maxRanges: 1,
      timeoutSeconds: 60,
      status: "completed",
      attempts: [{ durationMs: 500 }],
      durationMs: 500,
      reportJson: "evidence/mutation/a-window.json",
      replacedBy: null,
    },
    {
      id: "a-replaced",
      phase: "campaign",
      area: "src/root",
      targets: ["src/a.ts"],
      maxRanges: 1,
      timeoutSeconds: 60,
      status: "completed",
      attempts: [],
      durationMs: 0,
      reportJson: "evidence/mutation/a-replaced.json",
      replacedBy: "a-full",
    },
    {
      id: "b-batch",
      phase: "campaign",
      area: "src/root",
      targets: ["src/b.ts"],
      maxRanges: 1,
      timeoutSeconds: 60,
      status: "completed",
      attempts: [],
      durationMs: 250,
      reportJson: "evidence/mutation/b-batch.json",
      replacedBy: null,
    },
    {
      id: "c-batch",
      phase: "campaign",
      area: "src/root",
      targets: ["src/c.ts"],
      maxRanges: 1,
      timeoutSeconds: 60,
      status: "pending",
      attempts: [],
      durationMs: null,
      reportJson: null,
      replacedBy: null,
    },
  ];

  writeJson(manifestPath, {
    schemaVersion: 2,
    commitSha: "abc123",
    shortSha: "abc123",
    worktree,
    timing: { stopStartingNewBatchesAt: "2096-01-01T00:00:00.000Z" },
    batches,
  });

  writeJson(path.join(outDir, "evidence/suites/coverage-by-file.json"), [
    {
      path: "src/a.ts",
      area: "src/root",
      lines: 10,
      cov: {
        present: true,
        stmtCov: 9,
        stmtTotal: 10,
        stmtPct: "90.0",
        brCov: 3,
        brTotal: 4,
        brPct: "75.0",
        fnCov: 2,
        fnTotal: 2,
        fnPct: "100.0",
        lineCov: 9,
        lineTotal: 10,
        linePct: "90.0",
      },
      maxCrap: 4.5,
    },
    {
      path: "src/b.ts",
      area: "src/root",
      lines: 5,
      cov: {
        present: true,
        stmtCov: 5,
        stmtTotal: 5,
        stmtPct: "100.0",
        brCov: 2,
        brTotal: 2,
        brPct: "100.0",
        fnCov: 1,
        fnTotal: 1,
        fnPct: "100.0",
        lineCov: 5,
        lineTotal: 5,
        linePct: "100.0",
      },
      maxCrap: 1.0,
    },
    {
      path: "src/c.ts",
      area: "src/root",
      lines: 7,
      cov: {
        present: true,
        stmtCov: 7,
        stmtTotal: 7,
        stmtPct: "100.0",
        brCov: 2,
        brTotal: 2,
        brPct: "100.0",
        fnCov: 1,
        fnTotal: 1,
        fnPct: "100.0",
        lineCov: 7,
        lineTotal: 7,
        linePct: "100.0",
      },
      maxCrap: null,
    },
  ]);

  writeJson(path.join(outDir, "evidence/suites/crap.json"), {
    scores: [
      { path: "src/a.ts", name: "fn", cc: 5, coverage: 0.9, crap: 12.5 },
      { path: "src/b.ts", name: "other", cc: 2, coverage: 1, crap: 2 },
    ],
  });

  writeJson(path.join(outDir, "evidence/mutation/a-full.json"), {
    files: {
      [path.join(worktree, "src/a.ts")]: {
        mutants: [
          mutant(1, 0, "BooleanLiteral", "Killed", "true"),
          mutant(2, 0, "StringLiteral", "Killed", '"x"'),
          mutant(3, 0, "ConditionalExpression", "Survived", "false"),
          mutant(4, 0, "BooleanLiteral", "RuntimeError", "true"),
        ],
      },
    },
  });
  writeJson(path.join(outDir, "evidence/mutation/a-window.json"), {
    files: {
      "src/a.ts": {
        mutants: [
          // Duplicate of the first mutant in a-full, across an overlapping window.
          mutant(1, 0, "BooleanLiteral", "Killed", "true"),
          mutant(5, 0, "ConditionalExpression", "NoCoverage", "true"),
          mutant(6, 0, "StringLiteral", "Ignored", '"ignored"'),
        ],
      },
    },
  });
  writeJson(path.join(outDir, "evidence/mutation/a-replaced.json"), {
    files: {
      "src/a.ts": {
        mutants: [mutant(9, 0, "BooleanLiteral", "Killed", "true")],
      },
    },
  });
  writeJson(path.join(outDir, "evidence/mutation/b-batch.json"), {
    files: {
      "src/b.ts": {
        mutants: [mutant(1, 0, "StringLiteral", "Ignored", '"ignored"')],
      },
    },
  });

  const inventoryRows = [
    [
      "src/a.ts",
      "source",
      "src/root",
      "vitest:app",
      "vitest-v8",
      "not-mutated",
      "10",
      "90.0",
      "75.0",
      "100.0",
      "90.0",
      "4.5",
    ],
    [
      "src/a.test.ts",
      "test-file",
      "src/root",
      "vitest:app",
      "excluded",
      "not-mutated",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    [
      "src/b.ts",
      "source",
      "src/root",
      "vitest:app",
      "vitest-v8",
      "not-mutated",
      "5",
      "100.0",
      "100.0",
      "100.0",
      "100.0",
      "1.0",
    ],
    [
      "src/c.ts",
      "source",
      "src/root",
      "vitest:app",
      "vitest-v8",
      "not-mutated",
      "7",
      "100.0",
      "100.0",
      "100.0",
      "100.0",
      "2.0",
    ],
  ];
  writeText(path.join(outDir, "inventory.csv"), formatCsv(INVENTORY_HEADERS, inventoryRows));

  return { outDir, worktree, manifestPath };
}

test("parseArgs accepts --out or --manifest and rejects neither", () => {
  const viaOut = parseArgs(["--out", "audit-out"]);
  assert.equal(viaOut.out, "audit-out");
  assert.equal(viaOut.manifest, null);
  assert.equal(viaOut.worktree, null);
  assert.equal(viaOut.help, false);

  const viaManifest = parseArgs(["--manifest", "audit-out/manifest.json", "--worktree", "tree"]);
  assert.equal(viaManifest.manifest, "audit-out/manifest.json");
  assert.equal(viaManifest.worktree, "tree");

  assert.equal(parseArgs(["--help"]).help, true);
  assert.throws(() => parseArgs([]), /--out <dir> or --manifest <path> is required/u);
  assert.throws(() => parseArgs(["--out", "x", "--nope"]), /Unknown flag: --nope/u);
  assert.throws(() => parseArgs(["--out"]), /Missing value for --out/u);
});

test("consolidate deduplicates, excludes replaced and non-denominator mutants, and writes artifacts", (t) => {
  const { outDir, manifestPath } = setup(t);
  const options = parseArgs(["--manifest", manifestPath]);
  const result = consolidate(options);

  assert.equal(result.summaryPath, path.join(outDir, "summary.csv"));
  assert.equal(result.mutantsPath, path.join(outDir, "mutants.csv"));
  assert.equal(
    result.metricsPath,
    path.join(outDir, "evidence", "execution", "consolidated-metrics.json"),
  );

  const summaryRows = parseCsv(fs.readFileSync(result.summaryPath, "utf8"));
  assert.deepEqual(summaryRows[0], SUMMARY_HEADERS);
  assert.equal(summaryRows.length - 1, 3);
  const byFile = new Map(summaryRows.slice(1).map((row) => [row[0], row]));

  const interval = wilsonInterval95(2, 4);
  const expectedLow = (interval.low * 100).toFixed(1);
  const expectedHigh = (interval.high * 100).toFixed(1);

  const rowA = byFile.get("src/a.ts");
  assert.ok(rowA);
  assert.equal(rowA[8], "complete");
  assert.equal(rowA[9], "2");
  assert.equal(rowA[10], "0");
  assert.equal(rowA[11], "1");
  assert.equal(rowA[12], "1");
  assert.equal(rowA[13], "1");
  assert.equal(rowA[14], "1");
  assert.equal(rowA[15], "0");
  assert.equal(rowA[16], "2");
  assert.equal(rowA[17], "4");
  assert.equal(rowA[18], "50.0");
  assert.equal(rowA[19], expectedLow);
  assert.equal(rowA[20], expectedHigh);

  const rowB = byFile.get("src/b.ts");
  assert.ok(rowB);
  assert.equal(rowB[8], "complete-no-active-mutants");
  assert.equal(rowB[9], "0");
  assert.equal(rowB[13], "1");
  assert.equal(rowB[17], "0");
  assert.equal(rowB[18], "");

  const rowC = byFile.get("src/c.ts");
  assert.ok(rowC);
  assert.equal(rowC[7], "");
  assert.equal(rowC[8], "pending");
  assert.equal(rowC[17], "0");
  assert.equal(rowC[18], "");

  const mutantRows = parseCsv(fs.readFileSync(result.mutantsPath, "utf8"));
  assert.deepEqual(mutantRows[0], MUTANTS_HEADERS);
  assert.equal(mutantRows.length - 1, 7);
  const fileIndex = MUTANTS_HEADERS.indexOf("file");
  const lineIndex = MUTANTS_HEADERS.indexOf("start_line");
  const replacementIndex = MUTANTS_HEADERS.indexOf("replacement");
  const aLineOne = mutantRows
    .slice(1)
    .filter((row) => row[fileIndex] === "src/a.ts" && row[lineIndex] === "1");
  assert.equal(aLineOne.length, 1);
  assert.equal(
    mutantRows.slice(1).some((row) => row[fileIndex] === "src/a.ts" && row[lineIndex] === "9"),
    false,
    "mutants from replaced batches must be ignored",
  );
  assert.ok(
    mutantRows
      .slice(1)
      .some((row) => row[fileIndex] === "src/a.ts" && row[replacementIndex] === "false"),
  );

  const inventoryRows = parseCsv(fs.readFileSync(path.join(outDir, "inventory.csv"), "utf8"));
  const statusIndex = INVENTORY_HEADERS.indexOf("mutation_status");
  const inventoryByFile = new Map(inventoryRows.slice(1).map((row) => [row[0], row]));
  assert.equal(inventoryByFile.get("src/a.ts")?.[statusIndex], "stryker-complete");
  assert.equal(inventoryByFile.get("src/b.ts")?.[statusIndex], "stryker-no-active-mutants");
  assert.equal(inventoryByFile.get("src/c.ts")?.[statusIndex], "stryker-pending");
  assert.equal(inventoryByFile.get("src/a.test.ts")?.[statusIndex], "not-mutated");

  const metrics = /** @type {Metrics} */ (parseJson(fs.readFileSync(result.metricsPath, "utf8")));
  assert.equal(metrics.totalRawMutants, 8);
  assert.equal(metrics.totalUniqueMutants, 7);
  assert.equal(metrics.duplicatesRemoved, 1);
  assert.equal(metrics.batchStatusCounts.completed, 3);
  assert.equal(metrics.batchStatusCounts.pending, 1);
  assert.equal(metrics.replacedBatches, 1);
  assert.equal(metrics.totalCompletedMinutes, 0.03);
  assert.equal(metrics.globalMutation.detected, 2);
  assert.equal(metrics.globalMutation.denom, 4);
  assert.equal(metrics.globalMutation.scorePct, 50);
  assert.equal(metrics.globalMutation.wilsonLowPct, Number(expectedLow));
  assert.equal(metrics.globalMutation.wilsonHighPct, Number(expectedHigh));
  assert.equal(metrics.globalMutation.RuntimeError, 1);
  assert.equal(metrics.globalMutation.Ignored, 2);
  assert.equal(metrics.fileRows.length, 3);
  assert.equal(metrics.areaSummary.length, 1);
  assert.equal(metrics.areaSummary[0].area, "src/root");
  assert.equal(metrics.crapTop10.length, 2);
  assert.equal(metrics.crapTop10[0].path, "src/a.ts");
  assert.equal(metrics.runtimeErrors.length, 1);
  assert.equal(metrics.perBatchStats.length, 3);
});

test("consolidate accepts --out and reads the manifest beside it", (t) => {
  const { outDir } = setup(t);
  const result = consolidate(parseArgs(["--out", outDir]));
  const summaryRows = parseCsv(fs.readFileSync(result.summaryPath, "utf8"));
  assert.equal(summaryRows.length - 1, 3);
});
