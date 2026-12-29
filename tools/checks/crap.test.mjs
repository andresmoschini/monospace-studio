// Tests for the CRAP score and its ratchet.
//
// The formula, the span mapping and both halves of the ratchet are each checked against a
// hand-built case, so a failure names the rule rather than a number that moved.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { cleanGitEnv } from "../lib/process.mjs";
import {
  baselineFor,
  changedFiles,
  crapScore,
  functionCoverage,
  parseArgs,
  ratchet,
  readCoverage,
  scoreFunctions,
} from "./crap.mjs";

test("crapScore follows CC^2 * (1 - coverage)^3 + CC", () => {
  assert.equal(crapScore(40, 0.95), 40.2);
  assert.equal(crapScore(3, 0), 12);
  assert.equal(crapScore(10, 1), 10);
});

test("a function with no statements counts as covered", () => {
  const fn = { name: "f", startLine: 1, startColumn: 0, endLine: 3, endColumn: 0, complexity: 1 };
  assert.equal(functionCoverage([], fn, [fn]), 1);
});

test("nested function ranges are excluded from the containing function's coverage", () => {
  const parent = {
    name: "parent",
    startLine: 1,
    startColumn: 0,
    endLine: 10,
    endColumn: 0,
    complexity: 2,
  };
  const inner = {
    name: "inner",
    startLine: 4,
    startColumn: 0,
    endLine: 6,
    endColumn: 0,
    complexity: 1,
  };
  const functions = [parent, inner];
  const statements = [
    { line: 2, column: 0, count: 1 },
    { line: 5, column: 0, count: 0 },
    { line: 7, column: 0, count: 2 },
    { line: 12, column: 0, count: 1 },
  ];

  assert.equal(functionCoverage(statements, parent, functions), 1);
  assert.equal(functionCoverage(statements, inner, functions), 0);
});

test("functions that share a line are split by column, not by line", () => {
  // `const f = () => () => 1` puts the outer and the curried function on one line. A statement
  // inside the inner arrow belongs to the inner function only.
  const outer = {
    name: "f",
    startLine: 1,
    startColumn: 10,
    endLine: 1,
    endColumn: 27,
    complexity: 1,
  };
  const curried = {
    name: "f<anonymous#1>",
    startLine: 1,
    startColumn: 16,
    endLine: 1,
    endColumn: 27,
    complexity: 1,
  };
  const functions = [outer, curried];
  const statements = [
    { line: 1, column: 18, count: 0 },
    { line: 1, column: 28, count: 3 },
  ];

  assert.equal(functionCoverage(statements, curried, functions), 0);
  assert.equal(functionCoverage(statements, outer, functions), 1);
});

test("a statement before a same-line nested function stays with the enclosing one", () => {
  const outer = {
    name: "outer",
    startLine: 1,
    startColumn: 0,
    endLine: 3,
    endColumn: 1,
    complexity: 2,
  };
  const inner = {
    name: "inner",
    startLine: 2,
    startColumn: 10,
    endLine: 2,
    endColumn: 20,
    complexity: 1,
  };
  const functions = [outer, inner];
  const statements = [
    { line: 2, column: 2, count: 1 },
    { line: 2, column: 14, count: 0 },
  ];

  assert.equal(functionCoverage(statements, outer, functions), 1);
  assert.equal(functionCoverage(statements, inner, functions), 0);
});

test("scoreFunctions crosses complexity with coverage per file", () => {
  const metrics = [
    {
      path: "src/a.ts",
      imports: [],
      fanOut: 0,
      hooks: 0,
      functions: [
        { name: "f", startLine: 1, startColumn: 0, endLine: 3, endColumn: 0, complexity: 4 },
      ],
    },
  ];
  const coverage = new Map([
    [
      "src/a.ts",
      [
        { line: 1, column: 0, count: 1 },
        { line: 2, column: 0, count: 0 },
      ],
    ],
  ]);

  const [score] = scoreFunctions(metrics, coverage);
  assert.ok(score);
  assert.equal(score.cc, 4);
  assert.equal(score.coverage, 0.5);
  assert.equal(score.crap, 6);
});

test("a file absent from the coverage map scores zero coverage", () => {
  const metrics = [
    {
      path: "src/never-imported.ts",
      imports: [],
      fanOut: 0,
      hooks: 0,
      functions: [
        { name: "f", startLine: 1, startColumn: 0, endLine: 3, endColumn: 0, complexity: 3 },
      ],
    },
  ];

  const [score] = scoreFunctions(metrics, new Map());
  assert.ok(score);
  assert.equal(score.coverage, 0);
  assert.equal(score.crap, 12);
});

test("baselineFor records the ceiling of every score over the budget", () => {
  const baseline = baselineFor([
    { path: "src/a.ts", name: "f", cc: 40, coverage: 0, crap: 1640 },
    { path: "src/a.ts", name: "g", cc: 2, coverage: 1, crap: 2 },
  ]);

  assert.deepEqual(baseline, { ceiling: 30, functions: { "src/a.ts::f": 1640 } });
});

test("baselineFor sorts its keys so a regeneration rewrites the same file", () => {
  const baseline = baselineFor([
    { path: "src/z.ts", name: "z", cc: 40, coverage: 0, crap: 1640 },
    { path: "src/a.ts", name: "a", cc: 40, coverage: 0, crap: 1640 },
  ]);

  assert.deepEqual(Object.keys(baseline.functions), ["src/a.ts::a", "src/z.ts::z"]);
});

test("parseArgs reads the flags and their values", () => {
  assert.deepEqual(parseArgs(["--report", "--base", "main", "--file", "src/a.ts"]), {
    report: true,
    json: false,
    base: "main",
    file: "src/a.ts",
  });
  assert.deepEqual(parseArgs(["--json"]), {
    report: false,
    json: true,
    base: undefined,
    file: undefined,
  });
  assert.deepEqual(parseArgs([]), {
    report: false,
    json: false,
    base: undefined,
    file: undefined,
  });
});

test("parseArgs rejects an unknown flag, a missing value and a value that is a flag", () => {
  assert.throws(() => parseArgs(["--nope"]), /unknown argument `--nope`/u);
  assert.throws(() => parseArgs(["--report", "--base"]), /--base needs a value/u);
  assert.throws(() => parseArgs(["--report", "--base", "--json"]), /--base needs a value/u);
  assert.throws(() => parseArgs(["--report", "--file", "a", "--file", "b"]), /more than once/u);
});

test("parseArgs rejects --base and --file without --report", () => {
  assert.throws(() => parseArgs(["--base", "main"]), /pass --report too/u);
  assert.throws(() => parseArgs(["--json", "--file", "src/a.ts"]), /pass --report too/u);
});

test("parseArgs rejects --json combined with --report", () => {
  assert.throws(() => parseArgs(["--report", "--json"]), /--json cannot be combined/u);
  assert.throws(
    () => parseArgs(["--report", "--file", "src/a.ts", "--json"]),
    /--json cannot be combined/u,
  );
});

test("changedFiles reports a failed git diff instead of throwing a TypeError", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crap-"));

  try {
    // Not a git repository, so `git diff` exits non-zero and says why.
    assert.throws(() => changedFiles(root, "main"), /git diff against `main` failed/u);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("changedFiles ignores inherited GIT_DIR and GIT_WORK_TREE when targeting another directory", () => {
  const nonGitDir = fs.mkdtempSync(path.join(os.tmpdir(), "crap-non-git-"));
  const otherRepo = fs.mkdtempSync(path.join(os.tmpdir(), "crap-other-repo-"));
  const env = cleanGitEnv();

  const previousGitDir = process.env.GIT_DIR;
  const previousWorkTree = process.env.GIT_WORK_TREE;

  try {
    assert.equal(spawnSync("git", ["init", "-q", "-b", "main", otherRepo], { env }).status, 0);
    assert.equal(
      spawnSync("git", ["-C", otherRepo, "config", "user.email", "crap@example.com"], { env })
        .status,
      0,
    );
    assert.equal(
      spawnSync("git", ["-C", otherRepo, "config", "user.name", "CRAP Test"], { env }).status,
      0,
    );
    assert.equal(
      spawnSync(
        "git",
        ["-C", otherRepo, "commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "init"],
        { env },
      ).status,
      0,
    );

    process.env.GIT_DIR = path.join(otherRepo, ".git");
    process.env.GIT_WORK_TREE = otherRepo;

    assert.throws(() => changedFiles(nonGitDir, "main"), /git diff against `main` failed/u);
  } finally {
    if (previousGitDir === undefined) {
      delete process.env.GIT_DIR;
    } else {
      process.env.GIT_DIR = previousGitDir;
    }
    if (previousWorkTree === undefined) {
      delete process.env.GIT_WORK_TREE;
    } else {
      process.env.GIT_WORK_TREE = previousWorkTree;
    }
    fs.rmSync(nonGitDir, { recursive: true, force: true });
    fs.rmSync(otherRepo, { recursive: true, force: true });
  }
});

/**
 * Builds a score for one function.
 *
 * @param {string} name Function name.
 * @param {number} crap Its score.
 * @returns {import("./crap.mjs").FunctionScore} The score.
 */
function score(name, crap) {
  return { path: "src/a.ts", name, cc: 20, coverage: 1, crap };
}

test("the CRAP ratchet fails on a regression, a missing entry and stale entries", () => {
  const baseline = { ceiling: 30, functions: { "src/a.ts::recorded": 50 } };

  assert.ok(
    ratchet([score("unrecorded", 60)], baseline).some((error) =>
      error.includes("has no baseline entry"),
    ),
  );
  assert.ok(
    ratchet([score("recorded", 60)], baseline).some((error) =>
      error.includes("rose from 50 to 60"),
    ),
  );
  assert.ok(ratchet([], baseline).some((error) => error.includes("no longer exists")));
  assert.ok(
    ratchet([score("recorded", 25)], baseline).some((error) =>
      error.includes("under the ceiling — remove it"),
    ),
  );
  assert.ok(
    ratchet([score("recorded", 40)], baseline).some((error) =>
      error.includes("well under its 50 baseline"),
    ),
  );

  // One point under the recorded value is inside the hysteresis window, so it passes.
  assert.deepEqual(ratchet([score("recorded", 49)], baseline), []);
  assert.deepEqual(ratchet([score("recorded", 50)], baseline), []);
});

test("readCoverage normalizes absolute report keys to root-relative paths", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crap-"));
  const absolute = path.join(root, "src", "a.ts");
  const report = {
    [absolute]: {
      statementMap: { 0: { start: { line: 2, column: 4 } }, 1: { start: { line: 5 } } },
      s: { 0: 3, 1: 0 },
    },
  };
  fs.mkdirSync(path.join(root, "coverage"), { recursive: true });
  fs.writeFileSync(path.join(root, "coverage", "coverage-final.json"), JSON.stringify(report));

  try {
    const coverage = readCoverage(root);
    assert.deepEqual(coverage.get("src/a.ts"), [
      { line: 2, column: 4, count: 3 },
      { line: 5, column: 0, count: 0 },
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("readCoverage reports a missing report with the command that writes it", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crap-"));

  try {
    assert.throws(() => readCoverage(root), /run `npm run test:coverage` first/u);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
