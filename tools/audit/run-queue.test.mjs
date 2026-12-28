// Tests for the reusable mutation audit queue runner.
//
// Every test injects a fake `runBatch`; no test invokes Stryker.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { executeQueue, parseArgs, spawnRunBatch } from "./run-queue.mjs";
import { parseJson } from "./shared.mjs";

/**
 * @typedef {{attempt?: number, startedAt?: string, finishedAt?: string, durationMs?: number,
 *   status?: string, exitCode?: number, logFile?: string, reportJson?: string | null,
 *   errorMsg?: string | null}} TestAttempt
 * @typedef {{id: string, phase: string, area: string, targets: string[], maxRanges: number,
 *   timeoutSeconds: number, status: string, attempts: TestAttempt[],
 *   startedAt: string | null, finishedAt: string | null, durationMs: number | null,
 *   command: string, summaryFile: string, reportJson: string | null, logFile: string | null,
 *   replacedBy: string | null, notes: string}} TestBatch
 * @typedef {{status: string, exitCode: number, durationMs: number, logFile: string,
 *   reportJson: string | null, errorMsg: string | null}} TestOutcome
 * @typedef {{batches: TestBatch[]}} TestManifest
 * @typedef {{id: string, attemptNum: number, timeoutMs: number}} CallRecord
 * @typedef {{calls: CallRecord[], outcomes: Map<string, TestOutcome>}} TestRecord
 */

/**
 * @param {string} id Batch id.
 * @param {Partial<TestBatch>} [overrides] Fields to override.
 * @returns {TestBatch} A pending batch.
 */
function makeBatch(id, overrides = {}) {
  return {
    id,
    phase: "campaign",
    area: "src/root",
    targets: ["src/x.ts"],
    maxRanges: 1,
    timeoutSeconds: 60,
    status: "pending",
    attempts: [],
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    command: "",
    summaryFile: `evidence/mutation/${id}-summary.md`,
    reportJson: null,
    logFile: null,
    replacedBy: null,
    notes: "",
    ...overrides,
  };
}

/**
 * @param {import("node:test").TestContext} t Test context.
 * @param {TestBatch[]} batches Initial batches.
 * @returns {{outDir: string, worktree: string, sha: string, manifestPath: string}} Temp setup.
 */
function setup(t, batches) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-queue-"));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  const worktree = path.join(outDir, "worktree");
  const sha = "abc123def456";
  const manifest = {
    schemaVersion: 2,
    commitSha: sha,
    shortSha: sha.slice(0, 7),
    worktree,
    timing: { stopStartingNewBatchesAt: "2096-01-01T00:00:00.000Z" },
    batches,
  };
  const manifestPath = path.join(outDir, "manifest.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { outDir, worktree, sha, manifestPath };
}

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
 * @param {string} text Content.
 * @returns {void}
 */
function writeText(absolute, text) {
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, text, "utf8");
}

/**
 * @param {Map<string, TestOutcome>} [outcomes] Per-batch outcome overrides.
 * @returns {TestRecord} A fresh call record.
 */
function makeRecord(outcomes) {
  const empty = new Map(/** @type {Array<[string, TestOutcome]>} */ ([]));
  return { calls: [], outcomes: outcomes ?? empty };
}

/**
 * @param {TestRecord} record Shared test record.
 * @returns {{readHeadSha: (worktree: string) => string,
 *   runBatch: (worktree: string, batch: TestBatch, outDir: string, attemptNum: number,
 *     timeoutMs: number) => Promise<TestOutcome>}} Injectable dependencies.
 */
function makeDeps(record) {
  return {
    readHeadSha: () => "abc123def456",
    runBatch: (worktree, batch, outDir, attemptNum, timeoutMs) => {
      record.calls.push({ id: batch.id, attemptNum, timeoutMs });
      const outcome = record.outcomes.get(batch.id) ?? {
        status: "completed",
        exitCode: 0,
        durationMs: 25,
        logFile: `evidence/mutation/${batch.id}-attempt${attemptNum}.log`,
        reportJson: `evidence/mutation/${batch.id}.json`,
        errorMsg: null,
      };
      if (outcome.reportJson) {
        writeJson(path.join(outDir, outcome.reportJson), {
          files: {
            [path.join(worktree, "src/x.ts")]: {
              mutants: [{ status: "Killed" }, { status: "Survived" }, { status: "Killed" }],
            },
          },
        });
      }
      if (outcome.status === "completed") {
        writeText(path.join(outDir, batch.summaryFile), "# summary\n");
      }
      return Promise.resolve(outcome);
    },
  };
}

test("parseArgs applies defaults and validates flags", () => {
  const defaults = parseArgs(["--manifest", "audit/manifest.json"]);
  assert.equal(defaults.manifest, "audit/manifest.json");
  assert.equal(defaults.phase, "all");
  assert.equal(defaults.only, null);
  assert.equal(defaults.retryFailed, false);
  assert.equal(defaults.timeoutScale, 1);
  assert.equal(defaults.minRemainingSec, 120);
  assert.equal(defaults.deadline, null);
  assert.equal(defaults.help, false);

  const parsed = parseArgs([
    "--manifest",
    "m.json",
    "--worktree",
    "tree",
    "--phase",
    "pilot",
    "--only",
    "a, b",
    "--retry-failed",
    "--timeout-scale",
    "2",
    "--deadline",
    "2027-01-01T00:00:00.000Z",
    "--min-remaining-sec",
    "0",
  ]);
  assert.equal(parsed.worktree, "tree");
  assert.equal(parsed.phase, "pilot");
  assert.deepEqual([...(parsed.only ?? [])], ["a", "b"]);
  assert.equal(parsed.retryFailed, true);
  assert.equal(parsed.timeoutScale, 2);
  assert.equal(parsed.deadline, "2027-01-01T00:00:00.000Z");
  assert.equal(parsed.minRemainingSec, 0);

  assert.equal(parseArgs(["--help"]).help, true);
  assert.throws(() => parseArgs([]), /--manifest <path> is required/u);
  assert.throws(() => parseArgs(["--manifest", "m.json", "--phase", "nope"]), /--phase expects/u);
  assert.throws(() => parseArgs(["--manifest", "m.json", "--nope"]), /Unknown flag: --nope/u);
  assert.throws(
    () => parseArgs(["--manifest", "m.json", "--timeout-scale", "0"]),
    /positive number/u,
  );
});

test("executeQueue rejects a worktree SHA mismatch before running anything", async (t) => {
  const { manifestPath } = setup(t, [makeBatch("only")]);
  /** @type {string[]} */
  const calls = [];
  const deps = {
    readHeadSha: () => "different-sha",
    runBatch: () => {
      calls.push("called");
      return Promise.resolve({
        status: "completed",
        exitCode: 0,
        durationMs: 1,
        logFile: "x",
        reportJson: null,
        errorMsg: null,
      });
    },
  };
  await assert.rejects(executeQueue({ manifestPath }, deps), /does not match manifest SHA/u);
  assert.equal(calls.length, 0);
});

test("executeQueue skips completed with evidence, requeues missing evidence, and filters", async (t) => {
  const { outDir, manifestPath, worktree } = setup(t, [
    makeBatch("p1", { phase: "pilot" }),
    makeBatch("c1", {
      status: "completed",
      reportJson: "evidence/mutation/c1.json",
      durationMs: 100,
    }),
    makeBatch("c2", {
      status: "completed",
      reportJson: "evidence/mutation/c2.json",
      durationMs: 100,
    }),
    makeBatch("x1", { status: "excluded" }),
    makeBatch("e1", { status: "error" }),
    makeBatch("t1", { status: "timeout" }),
  ]);
  writeJson(path.join(outDir, "evidence/mutation/c1.json"), {
    files: { [path.join(worktree, "src/x.ts")]: { mutants: [{ status: "Killed" }] } },
  });
  writeText(path.join(outDir, "evidence/mutation/c1-summary.md"), "# summary\n");

  const record = makeRecord();
  const deps = makeDeps(record);
  const result = await executeQueue({ manifestPath, phase: "campaign" }, deps);

  assert.equal(result.ranCount, 1);
  assert.equal(result.stopReason, "completed-queue");
  assert.deepEqual(
    record.calls.map((call) => call.id),
    ["c2"],
  );
  assert.equal(record.calls[0].attemptNum, 1);
  assert.equal(record.calls[0].timeoutMs, 60000);

  const manifest = /** @type {TestManifest} */ (parseJson(fs.readFileSync(manifestPath, "utf8")));
  const byId = new Map(manifest.batches.map((batch) => [batch.id, batch]));
  assert.equal(byId.get("p1")?.status, "pending");
  assert.equal(byId.get("c1")?.status, "completed");
  assert.equal(byId.get("c1")?.attempts.length, 0);
  assert.equal(byId.get("c2")?.status, "completed");
  assert.equal(byId.get("c2")?.reportJson, "evidence/mutation/c2.json");
  assert.equal(byId.get("c2")?.attempts.length, 1);
  assert.equal(byId.get("c2")?.attempts[0].status, "completed");
  assert.equal(byId.get("x1")?.status, "excluded");
  assert.equal(byId.get("e1")?.status, "error");
  assert.equal(byId.get("t1")?.status, "timeout");

  const summary = fs.readFileSync(path.join(outDir, "evidence/execution/queue-summary.md"), "utf8");
  assert.match(summary, /Stop reason: completed-queue/u);
  assert.match(summary, /\| c2 \|/u);
  const status =
    /** @type {{stopReason: string, byStatus: Record<string, number>,
     *   aggMutantsRaw: {Killed: number, Survived: number}}} */ (
      parseJson(fs.readFileSync(path.join(outDir, "evidence/execution/queue-status.json"), "utf8"))
    );
  assert.equal(status.stopReason, "completed-queue");
  assert.equal(status.byStatus.completed, 2);
  assert.equal(status.aggMutantsRaw.Killed, 3);
  assert.equal(status.aggMutantsRaw.Survived, 1);
});

test("executeQueue skips replaced batches and excludes them from summaries", async (t) => {
  const { outDir, manifestPath, worktree } = setup(t, [
    makeBatch("replaced", {
      status: "timeout",
      replacedBy: "replacement",
      reportJson: "evidence/mutation/replaced.json",
    }),
    makeBatch("replacement", {
      status: "completed",
      reportJson: "evidence/mutation/replacement.json",
      durationMs: 10,
    }),
  ]);
  writeJson(path.join(outDir, "evidence/mutation/replaced.json"), {
    files: { [path.join(worktree, "src/x.ts")]: { mutants: [{ status: "Killed" }] } },
  });
  writeJson(path.join(outDir, "evidence/mutation/replacement.json"), {
    files: { [path.join(worktree, "src/x.ts")]: { mutants: [{ status: "Survived" }] } },
  });
  writeText(path.join(outDir, "evidence/mutation/replacement-summary.md"), "# summary\n");

  const record = makeRecord();
  const result = await executeQueue({ manifestPath, retryFailed: true }, makeDeps(record));
  assert.equal(result.ranCount, 0);
  assert.equal(record.calls.length, 0);

  const status =
    /** @type {{byStatus: Record<string, number>,
     *   aggMutantsRaw: {Killed: number, Survived: number}}} */ (
      parseJson(fs.readFileSync(path.join(outDir, "evidence/execution/queue-status.json"), "utf8"))
    );
  assert.equal(status.byStatus.completed, 1);
  assert.equal(status.byStatus.timeout, undefined);
  assert.equal(status.aggMutantsRaw.Killed, 0);
  assert.equal(status.aggMutantsRaw.Survived, 1);
  const summary = fs.readFileSync(path.join(outDir, "evidence/execution/queue-summary.md"), "utf8");
  assert.doesNotMatch(summary, /\| replaced \|/u);
  assert.match(summary, /\| replacement \|/u);
});

test("executeQueue runs only the requested phase and batch ids", async (t) => {
  const pilotSetup = setup(t, [
    makeBatch("p1", { phase: "pilot" }),
    makeBatch("c1", { phase: "campaign" }),
  ]);
  const pilotRecord = makeRecord();
  const pilotResult = await executeQueue(
    { manifestPath: pilotSetup.manifestPath, phase: "pilot" },
    makeDeps(pilotRecord),
  );
  assert.equal(pilotResult.ranCount, 1);
  assert.deepEqual(
    pilotRecord.calls.map((call) => call.id),
    ["p1"],
  );

  const onlySetup = setup(t, [
    makeBatch("p1", { phase: "pilot" }),
    makeBatch("c1", { phase: "campaign" }),
  ]);
  const onlyRecord = makeRecord();
  const onlyResult = await executeQueue(
    { manifestPath: onlySetup.manifestPath, only: new Set(["c1"]) },
    makeDeps(onlyRecord),
  );
  assert.equal(onlyResult.ranCount, 1);
  assert.deepEqual(
    onlyRecord.calls.map((call) => call.id),
    ["c1"],
  );
});

test("executeQueue retries failed batches only with retryFailed and scales timeouts", async (t) => {
  const strictSetup = setup(t, [
    makeBatch("p1", { status: "pending" }),
    makeBatch("e1", { status: "error" }),
    makeBatch("t1", { status: "timeout" }),
  ]);
  const strictRecord = makeRecord();
  await executeQueue({ manifestPath: strictSetup.manifestPath }, makeDeps(strictRecord));
  assert.deepEqual(
    strictRecord.calls.map((call) => call.id),
    ["p1"],
  );

  const retrySetup = setup(t, [
    makeBatch("p1", { status: "pending" }),
    makeBatch("e1", { status: "error", attempts: [{ attempt: 1 }] }),
    makeBatch("t1", { status: "timeout", attempts: [{ attempt: 1 }, { attempt: 2 }] }),
  ]);
  const retryRecord = makeRecord();
  await executeQueue(
    { manifestPath: retrySetup.manifestPath, retryFailed: true, timeoutScale: 2 },
    makeDeps(retryRecord),
  );
  assert.deepEqual(
    retryRecord.calls.map((call) => call.id),
    ["p1", "e1", "t1"],
  );
  assert.equal(retryRecord.calls[0].attemptNum, 1);
  assert.equal(retryRecord.calls[0].timeoutMs, 120000);
  assert.equal(retryRecord.calls[1].attemptNum, 2);
  assert.equal(retryRecord.calls[2].attemptNum, 3);
  assert.equal(retryRecord.calls[2].timeoutMs, 120000);
});

test("spawnRunBatch kills a hung batch process tree on timeout", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "audit-spawn-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const worktree = path.join(directory, "worktree");
  const outDir = path.join(directory, "out");
  writeText(
    path.join(worktree, "tools/checks/mutation-sample.mjs"),
    "setInterval(() => {}, 1000);\n",
  );

  const startedMs = Date.now();
  const hangBatch = /** @type {import("./run-queue.mjs").QueueBatch} */ (makeBatch("hang"));
  const outcome = await spawnRunBatch(worktree, hangBatch, outDir, 1, 250);
  const elapsedMs = Date.now() - startedMs;

  assert.equal(outcome.status, "timeout");
  assert.equal(outcome.reportJson, null);
  assert.match(outcome.errorMsg ?? "", /Timed out/u);
  assert.ok(elapsedMs < 5000, `timeout cleanup took ${elapsedMs}ms`);
  assert.equal(fs.existsSync(path.join(outDir, "evidence/mutation/hang.json")), false);
});

test("executeQueue records a non-completed outcome and stops at the deadline", async (t) => {
  const failedSetup = setup(t, [makeBatch("err")]);
  const failedRecord = makeRecord(
    new Map([
      [
        "err",
        {
          status: "error",
          exitCode: 1,
          durationMs: 50,
          logFile: "evidence/mutation/err-attempt1.log",
          reportJson: null,
          errorMsg: "boom",
        },
      ],
    ]),
  );
  const failedResult = await executeQueue(
    { manifestPath: failedSetup.manifestPath },
    makeDeps(failedRecord),
  );
  assert.equal(failedResult.ranCount, 1);
  const failedManifest = /** @type {TestManifest} */ (
    parseJson(fs.readFileSync(failedSetup.manifestPath, "utf8"))
  );
  assert.equal(failedManifest.batches[0].status, "error");
  assert.equal(failedManifest.batches[0].attempts.length, 1);
  assert.equal(failedManifest.batches[0].attempts[0].errorMsg, "boom");

  const deadlineSetup = setup(t, [makeBatch("late")]);
  /** @type {CallRecord[]} */
  const deadlineCalls = [];
  const fixedNow = 1_800_000_000_000;
  const deadlineResult = await executeQueue(
    {
      manifestPath: deadlineSetup.manifestPath,
      deadline: new Date(fixedNow + 60000).toISOString(),
      minRemainingSec: 120,
    },
    {
      readHeadSha: () => "abc123def456",
      now: () => fixedNow,
      runBatch: () => {
        deadlineCalls.push({ id: "late", attemptNum: 1, timeoutMs: 1 });
        return Promise.resolve({
          status: "completed",
          exitCode: 0,
          durationMs: 1,
          logFile: "x",
          reportJson: null,
          errorMsg: null,
        });
      },
    },
  );
  assert.equal(deadlineCalls.length, 0);
  assert.equal(deadlineResult.ranCount, 0);
  assert.match(deadlineResult.stopReason, /^deadline-reached/u);
  const deadlineStatus = /** @type {{stopReason: string}} */ (
    parseJson(
      fs.readFileSync(
        path.join(deadlineSetup.outDir, "evidence/execution/queue-status.json"),
        "utf8",
      ),
    )
  );
  assert.match(deadlineStatus.stopReason, /^deadline-reached/u);
});

test("executeQueue caps the batch timeout to a tight remaining budget", async (t) => {
  const { manifestPath } = setup(t, [makeBatch("tight")]);
  /** @type {CallRecord[]} */
  const calls = [];
  const fixedNow = 1_800_000_000_000;
  await executeQueue(
    {
      manifestPath,
      deadline: new Date(fixedNow + 30000).toISOString(),
      minRemainingSec: 0,
    },
    {
      readHeadSha: () => "abc123def456",
      now: () => fixedNow,
      runBatch: (_worktree, batch, _outDir, attemptNum, timeoutMs) => {
        calls.push({ id: batch.id, attemptNum, timeoutMs });
        return Promise.resolve({
          status: "completed",
          exitCode: 0,
          durationMs: 1,
          logFile: "x",
          reportJson: null,
          errorMsg: null,
        });
      },
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].timeoutMs, 30000);
});
