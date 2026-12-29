// Tests for the reusable mutation audit manifest builder.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";

import { cleanGitEnv } from "../lib/process.mjs";
import { buildManifest, parseArgs, summarizeFileCov, windowsFor } from "./build-manifest.mjs";
import { INVENTORY_HEADERS, parseCsv, parseJson } from "./shared.mjs";

/**
 * @typedef {{path: string, lines: number, maxCrap: number | null,
 *   cov: {present: boolean, stmtPct: string}}} CoverageRow
 * @typedef {{schemaVersion: number, batches: unknown[]}} WrittenManifest
 */

/**
 * Runs `git` with inherited `GIT_*` variables scrubbed so fixture commits never leak into a parent
 * worktree or hook environment.
 *
 * @param {string[]} args Arguments passed to `git`.
 * @returns {string} Standard output.
 */
function runGit(args) {
  return execFileSync("git", args, { encoding: "utf8", env: cleanGitEnv() });
}

/**
 * @param {import("node:test").TestContext} t Test context.
 * @returns {string} A fresh temporary git repository.
 */
function makeRepo(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "audit-manifest-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  runGit(["init", "-q", "-b", "main", directory]);
  runGit(["-C", directory, "config", "user.email", "audit@example.com"]);
  runGit(["-C", directory, "config", "user.name", "Audit Test"]);
  return directory;
}

/**
 * @param {string} repo Repository root.
 * @param {Record<string, string>} files Path to content.
 * @returns {void}
 */
function writeFiles(repo, files) {
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(repo, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf8");
  }
}

/**
 * @param {string} repo Repository root.
 * @param {string} message Commit message.
 * @returns {string} The created commit SHA.
 */
function commitAll(repo, message) {
  runGit(["-C", repo, "add", "."]);
  runGit(["-C", repo, "commit", "-q", "--no-gpg-sign", "-m", message]);
  return runGit(["-C", repo, "rev-parse", "HEAD"]).trim();
}

/**
 * @param {number} covered Covered statements.
 * @param {number} total Total statements.
 * @returns {object} A minimal V8 coverage entry.
 */
function coverageEntry(covered, total) {
  /** @type {Record<string, number>} */
  const s = {};
  /** @type {Record<string, {start: {line: number}}>} */
  const statementMap = {};
  for (let index = 0; index < total; index += 1) {
    s[String(index)] = index < covered ? 1 : 0;
    statementMap[String(index)] = { start: { line: index + 1 } };
  }
  return {
    s,
    b: { 0: [covered > 0 ? 1 : 0, 0] },
    f: { 0: total > 0 ? 1 : 0 },
    statementMap,
  };
}

/**
 * @param {import("node:test").TestContext} t Test context.
 * @param {Record<string, string>} files Files to create.
 * @returns {{repo: string, sha: string}} Fixture repository root and commit SHA.
 */
function makeFixtureRepo(t, files) {
  const repo = makeRepo(t);
  writeFiles(repo, files);
  return {
    repo,
    sha: commitAll(repo, "fixture"),
  };
}

test("windowsFor partitions a file into non-overlapping windows", () => {
  assert.deepEqual(windowsFor("src/App.tsx", 600, 280), [
    "src/App.tsx:1-280",
    "src/App.tsx:281-560",
    "src/App.tsx:561-600",
  ]);
  assert.deepEqual(windowsFor("src/App.tsx", 560, 280), [
    "src/App.tsx:1-280",
    "src/App.tsx:281-560",
  ]);
  assert.deepEqual(windowsFor("src/small.ts", 10, 280), ["src/small.ts:1-10"]);
  assert.throws(() => windowsFor("src/App.tsx", 10, 0), /window size/u);
});

test("parseArgs applies defaults and validates flags", () => {
  const defaults = parseArgs(["--out", "audit-out"]);
  assert.equal(defaults.out, "audit-out");
  assert.equal(defaults.windowLines, 280);
  assert.equal(defaults.timeoutSec, 900);
  assert.equal(defaults.pilotMax, 5);
  assert.equal(defaults.budgetHours, 14);
  assert.equal(defaults.reserveMinutes, 30);
  assert.equal(defaults.allowMissingCoverage, false);
  assert.equal(defaults.help, false);

  const parsed = parseArgs([
    "--out",
    "audit-out",
    "--worktree",
    "some-tree",
    "--window-lines",
    "100",
    "--timeout-sec",
    "60",
    "--pilot-max",
    "0",
    "--budget-hours",
    "2",
    "--reserve-minutes",
    "10",
    "--deadline",
    "2027-01-01T00:00:00.000Z",
    "--allow-missing-coverage",
  ]);
  assert.equal(parsed.worktree, "some-tree");
  assert.equal(parsed.windowLines, 100);
  assert.equal(parsed.timeoutSec, 60);
  assert.equal(parsed.pilotMax, 0);
  assert.equal(parsed.budgetHours, 2);
  assert.equal(parsed.reserveMinutes, 10);
  assert.equal(parsed.deadline, "2027-01-01T00:00:00.000Z");
  assert.equal(parsed.allowMissingCoverage, true);

  assert.equal(parseArgs(["--help"]).help, true);
  assert.throws(() => parseArgs([]), /--out <dir> is required/u);
  assert.throws(() => parseArgs(["--out", "x", "--nope"]), /Unknown flag: --nope/u);
  assert.throws(() => parseArgs(["--out", "x", "--window-lines", "0"]), /positive integer/u);
  assert.throws(
    () => parseArgs(["--out", "x", "--pilot-max", "1.5"]),
    /--pilot-max expects an integer >= 0/u,
  );
  assert.throws(() => parseArgs(["--out", "x", "--budget-hours"]), /Missing value/u);
});

test("summarizeFileCov handles present and absent coverage", () => {
  const absent = summarizeFileCov(undefined);
  assert.equal(absent.present, false);
  assert.equal(absent.stmtPct, "0.0");

  const present = summarizeFileCov(coverageEntry(1, 2));
  assert.equal(present.present, true);
  assert.equal(present.stmtPct, "50.0");
  assert.equal(present.brPct, "50.0");
  assert.equal(present.fnPct, "100.0");
  assert.equal(present.linePct, "50.0");
});

test("buildManifest discovers files, partitions windows, and covers every eligible file", (t) => {
  const appContent = `${Array.from({ length: 600 }, (_, index) => `// line ${index + 1}`).join("\n")}\n`;
  const { repo, sha } = makeFixtureRepo(t, {
    "src/App.tsx": appContent,
    "src/small.ts": "export const small = 1;\n",
    "src/small.test.ts": "export const testOnly = true;\n",
    "src/index.css": "body { margin: 0; }\n",
    "src/vite-env.d.ts": '/// <reference types="vite/client" />\n',
    "src/test/support/fake.ts": "export const fake = true;\n",
    "shared/contract.ts": "export const contract = 1;\n",
    "worker/handler.ts": "export const handler = 1;\n",
    "worker/handler.test.ts": "export const workerTest = true;\n",
    "tools/tool.mjs": "export const tool = 1;\n",
    "tools/tool.test.mjs": "export const toolTest = true;\n",
    "tools/crap-baseline.json": "{}\n",
  });

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-out-"));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));

  const coverage = {
    [path.join(repo, "src/App.tsx")]: coverageEntry(2, 2),
    [path.join(repo, "src/small.ts")]: coverageEntry(1, 2),
    [path.join(repo, "shared/contract.ts")]: coverageEntry(1, 1),
    // worker/handler.ts intentionally absent to exercise missing coverage.
  };
  const coveragePath = path.join(outDir, "coverage-final.json");
  fs.writeFileSync(coveragePath, JSON.stringify(coverage), "utf8");

  const crapPath = path.join(outDir, "evidence", "suites", "crap.json");
  fs.mkdirSync(path.dirname(crapPath), { recursive: true });
  fs.writeFileSync(
    crapPath,
    JSON.stringify({
      scores: [{ path: "src/small.ts", name: "small", cc: 3, coverage: 0.5, crap: 12.34 }],
    }),
    "utf8",
  );

  const options = parseArgs([
    "--out",
    outDir,
    "--worktree",
    repo,
    "--coverage-json",
    coveragePath,
    "--window-lines",
    "280",
    "--timeout-sec",
    "300",
    "--pilot-max",
    "2",
    "--budget-hours",
    "1",
    "--reserve-minutes",
    "5",
  ]);
  const manifest = buildManifest(options);

  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.commitSha, sha);
  assert.equal(manifest.shortSha, sha.slice(0, 7));
  assert.equal(manifest.inventoryCounts.eligibleFiles, 4);
  assert.equal(manifest.inventoryCounts.totalBatches, 6);
  assert.equal(manifest.inventoryCounts.windowLines, 280);
  assert.equal(manifest.inventoryCounts.timeoutSec, 300);

  const appBatches = manifest.batches.filter((batch) => batch.targets[0].startsWith("src/App.tsx"));
  assert.deepEqual(
    appBatches.flatMap((batch) => batch.targets),
    ["src/App.tsx:1-280", "src/App.tsx:281-560", "src/App.tsx:561-600"],
  );

  const covered = new Set(
    manifest.batches.flatMap((batch) => batch.targets.map((target) => target.split(":")[0])),
  );
  for (const file of ["src/App.tsx", "src/small.ts", "shared/contract.ts", "worker/handler.ts"]) {
    assert.ok(covered.has(file), `manifest misses ${file}`);
  }
  for (const batch of manifest.batches) {
    assert.equal(batch.status, "pending");
    assert.ok(batch.phase === "pilot" || batch.phase === "campaign");
    assert.equal(batch.maxRanges, batch.targets.length);
  }

  const pilotBatches = manifest.batches.filter((batch) => batch.phase === "pilot");
  assert.equal(pilotBatches.length, 2);
  assert.equal(new Set(pilotBatches.map((batch) => batch.area)).size, 2);
  const phases = manifest.batches.map((batch) => batch.phase);
  assert.deepEqual(phases, ["pilot", "pilot", "campaign", "campaign", "campaign", "campaign"]);

  const inventoryPath = path.join(outDir, "inventory.csv");
  const inventoryRows = parseCsv(fs.readFileSync(inventoryPath, "utf8"));
  assert.deepEqual(inventoryRows[0], INVENTORY_HEADERS);
  const byFile = new Map(inventoryRows.slice(1).map((row) => [row[0], row]));
  assert.equal(inventoryRows.length - 1, 12 + 3);
  assert.equal(byFile.get("worker/handler.ts")?.[4], "uncovered");
  assert.equal(byFile.get("src/small.ts")?.[4], "vitest-v8");
  assert.equal(byFile.get("src/small.ts")?.[11], "12.3");
  assert.equal(byFile.get("src/App.tsx")?.[11], "0.0");
  assert.equal(byFile.get("src/index.css")?.[1], "style");
  assert.equal(byFile.get("tools/tool.mjs")?.[4], "node-coverage");
  assert.equal(byFile.get("src/test/support/fake.ts")?.[1], "test-support");
  assert.equal(byFile.get("src/vite-env.d.ts")?.[5], "types-only");
  assert.equal(byFile.get("node_modules/monospace-wasm")?.[5], "out-of-scope");

  const coverageByFile = /** @type {CoverageRow[]} */ (
    parseJson(
      fs.readFileSync(path.join(outDir, "evidence", "suites", "coverage-by-file.json"), "utf8"),
    )
  );
  assert.equal(coverageByFile.length, 4);
  const handlerEntry = coverageByFile.find((entry) => entry.path === "worker/handler.ts");
  assert.ok(handlerEntry);
  assert.equal(handlerEntry.cov.present, false);
  const appEntry = coverageByFile.find((entry) => entry.path === "src/App.tsx");
  assert.ok(appEntry);
  assert.equal(appEntry.lines, 600);
  assert.equal(appEntry.cov.stmtPct, "100.0");
  assert.equal(appEntry.maxCrap, 0);

  const manifestPath = path.join(outDir, "manifest.json");
  const written = /** @type {WrittenManifest} */ (parseJson(fs.readFileSync(manifestPath, "utf8")));
  assert.equal(written.schemaVersion, 2);
  assert.equal(written.batches.length, 6);
});

test("buildManifest fails on missing coverage unless allowed", (t) => {
  const { repo } = makeFixtureRepo(t, { "src/only.ts": "export const only = 1;\n" });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-out-"));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  const missingCoverage = path.join(outDir, "does-not-exist.json");

  const strictOptions = parseArgs([
    "--out",
    outDir,
    "--worktree",
    repo,
    "--coverage-json",
    missingCoverage,
  ]);
  assert.throws(() => buildManifest(strictOptions), /Coverage report not found/u);

  const relaxedOptions = parseArgs([
    "--out",
    outDir,
    "--worktree",
    repo,
    "--coverage-json",
    missingCoverage,
    "--allow-missing-coverage",
  ]);
  const manifest = buildManifest(relaxedOptions);
  assert.equal(manifest.inventoryCounts.eligibleFiles, 1);
  const rows = parseCsv(fs.readFileSync(path.join(outDir, "inventory.csv"), "utf8"));
  const sourceRow = rows.find((row) => row[0] === "src/only.ts");
  assert.equal(sourceRow?.[4], "uncovered");
  assert.equal(sourceRow?.[11], "");
  const coverageRows = /** @type {CoverageRow[]} */ (
    parseJson(
      fs.readFileSync(path.join(outDir, "evidence", "suites", "coverage-by-file.json"), "utf8"),
    )
  );
  assert.equal(coverageRows[0].maxCrap, null);
});

test("buildManifest and fixture helpers stay isolated from inherited GIT_DIR and GIT_INDEX_FILE", (t) => {
  const otherRepo = makeRepo(t);
  runGit(["-C", otherRepo, "config", "user.name", "Sentinel User"]);
  runGit(["-C", otherRepo, "config", "user.email", "sentinel@example.com"]);
  const previous = {
    GIT_DIR: process.env.GIT_DIR,
    GIT_INDEX_FILE: process.env.GIT_INDEX_FILE,
    GIT_WORK_TREE: process.env.GIT_WORK_TREE,
  };

  process.env.GIT_DIR = path.join(otherRepo, ".git");
  process.env.GIT_INDEX_FILE = path.join(otherRepo, ".git", "index");
  process.env.GIT_WORK_TREE = otherRepo;

  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  const { repo, sha } = makeFixtureRepo(t, { "src/only.ts": "export const only = 1;\n" });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-out-"));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));

  const manifest = buildManifest(
    parseArgs([
      "--out",
      outDir,
      "--worktree",
      repo,
      "--coverage-json",
      path.join(outDir, "missing.json"),
      "--allow-missing-coverage",
    ]),
  );

  assert.equal(manifest.commitSha, sha);
  assert.equal(manifest.inventoryCounts.eligibleFiles, 1);
  assert.equal(runGit(["-C", otherRepo, "ls-files"]).trim(), "");
  assert.equal(runGit(["-C", otherRepo, "config", "--get", "core.bare"]).trim(), "false");
  assert.equal(runGit(["-C", otherRepo, "config", "--get", "user.name"]).trim(), "Sentinel User");
  assert.equal(
    runGit(["-C", otherRepo, "config", "--get", "user.email"]).trim(),
    "sentinel@example.com",
  );
});
