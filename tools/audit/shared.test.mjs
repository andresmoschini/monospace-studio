// Tests for the shared helpers used by the reusable mutation audit scripts.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { isEligible } from "../checks/mutation-sample.mjs";
import { wilsonInterval95 } from "../checks/wilson.mjs";
import {
  INVENTORY_HEADERS,
  MUTANTS_HEADERS,
  SUMMARY_HEADERS,
  addMutantStatus,
  areaOf,
  atomicWriteJson,
  atomicWriteText,
  classifyTrackedFile,
  computeMutationScore,
  countMutantsFromReport,
  csvEscape,
  emptyMutantCounts,
  formatCsv,
  isEligibleSource,
  mutationStatusToInventory,
  parseCsv,
  parseJson,
  toPosix,
} from "./shared.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("csvEscape quotes commas, quotes, and newlines", () => {
  assert.equal(csvEscape("plain"), "plain");
  assert.equal(csvEscape("a,b"), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape("line\nbreak"), '"line\nbreak"');
  assert.equal(csvEscape(null), "");
  assert.equal(csvEscape(undefined), "");
});

test("formatCsv produces headers, rows, and a trailing newline", () => {
  const csv = formatCsv(
    ["a", "b"],
    [
      [1, "x,y"],
      [2, "z"],
    ],
  );
  assert.equal(csv, 'a,b\n1,"x,y"\n2,z\n');
});

test("parseCsv round-trips quoted cells", () => {
  const rows = parseCsv('a,b\n1,"x,y"\n2,"say ""hi"""\n');
  assert.deepEqual(rows, [
    ["a", "b"],
    ["1", "x,y"],
    ["2", 'say "hi"'],
  ]);
});

test("toPosix normalizes Windows separators", () => {
  assert.equal(toPosix("src\\canvas\\measure.ts"), "src/canvas/measure.ts");
  assert.equal(toPosix("src/App.tsx"), "src/App.tsx");
});

test("parseJson returns unknown-typed values", () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.equal(parseJson("null"), null);
});

test("areaOf classifies the repository areas", () => {
  assert.equal(areaOf("shared/generate-contract.ts"), "shared");
  assert.equal(areaOf("worker/handler.ts"), "worker");
  assert.equal(areaOf("tools/gate.mjs"), "tools");
  assert.equal(areaOf("src/App.tsx"), "src/app");
  assert.equal(areaOf("src/canvas/measure.ts"), "src/canvas");
  assert.equal(areaOf("src/config.ts"), "src/root");
});

test("isEligibleSource matches mutation-sample isEligible", () => {
  const samples = [
    "src/App.tsx",
    "src/canvas/measure.ts",
    "src/config.ts",
    "shared/generate-contract.ts",
    "worker/handler.ts",
    "worker/entry.mts",
    "worker/legacy.cts",
    "src/App.test.tsx",
    "src/canvas/measure.spec.ts",
    "src/test/support/fake-session.ts",
    "src/vite-env.d.ts",
    "src/index.css",
    "src/styles/base.css",
    "tools/gate.mjs",
    "tools/audit/shared.mjs",
    "package.json",
    "README.md",
  ];
  for (const sample of samples) {
    assert.equal(
      isEligibleSource(sample),
      isEligible(sample),
      `eligibility disagrees for ${sample}`,
    );
  }
});

test("classifyTrackedFile covers the inventory categories", () => {
  assert.deepEqual(classifyTrackedFile("src/App.test.tsx"), {
    kind: "test-file",
    suite: "vitest:app",
    coverageStatus: "excluded",
    mutationStatus: "not-mutated",
  });
  assert.equal(classifyTrackedFile("tools/audit/shared.test.mjs").suite, "node-test");
  assert.equal(classifyTrackedFile("worker/config.test.ts").suite, "vitest:worker");
  assert.equal(classifyTrackedFile("src/test/support/fake.ts").kind, "test-support");
  assert.equal(classifyTrackedFile("src/index.css").kind, "style");
  assert.equal(classifyTrackedFile("src/vite-env.d.ts").mutationStatus, "types-only");
  assert.equal(classifyTrackedFile("tools/crap-baseline.json").kind, "baseline-config");
  assert.equal(classifyTrackedFile("tools/gate.mjs").coverageStatus, "node-coverage");
  assert.deepEqual(classifyTrackedFile("shared/generate-contract.ts"), {
    kind: "source",
    suite: "vitest:app+worker (indirect)",
    coverageStatus: "vitest-v8",
    mutationStatus: "not-mutated",
  });
  assert.equal(classifyTrackedFile("worker/config.ts").suite, "vitest:worker");
  assert.equal(classifyTrackedFile("src/shortcuts.ts").suite, "vitest:app");
});

test("mutationStatusToInventory maps statuses to inventory tokens", () => {
  assert.equal(mutationStatusToInventory("complete"), "stryker-complete");
  assert.equal(
    mutationStatusToInventory("complete-no-active-mutants"),
    "stryker-no-active-mutants",
  );
  assert.equal(mutationStatusToInventory("timeout"), "stryker-timeout");
  assert.equal(mutationStatusToInventory("error"), "stryker-error");
  assert.equal(mutationStatusToInventory("pending"), "stryker-pending");
});

test("addMutantStatus counts known statuses and folds unknown ones into Other", () => {
  const counts = emptyMutantCounts();
  for (const status of ["Killed", "Killed", "Survived", "NoCoverage", "Ignored", "Mystery"]) {
    addMutantStatus(counts, status);
  }
  assert.equal(counts.Killed, 2);
  assert.equal(counts.Survived, 1);
  assert.equal(counts.NoCoverage, 1);
  assert.equal(counts.Ignored, 1);
  assert.equal(counts.Other, 1);
  assert.equal(counts.Timeout, 0);
});

test("countMutantsFromReport counts a Stryker report and tolerates a missing file", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "audit-shared-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const reportPath = path.join(directory, "mutation.json");
  fs.writeFileSync(
    reportPath,
    JSON.stringify({
      files: {
        "src/a.ts": {
          mutants: [
            { status: "Killed" },
            { status: "Survived" },
            { status: "NoCoverage" },
            { status: "RuntimeError" },
          ],
        },
        "src/b.ts": { mutants: [{ status: "Timeout" }, { status: "Ignored" }] },
      },
    }),
    "utf8",
  );

  const result = countMutantsFromReport(reportPath);
  assert.equal(result.files, 2);
  assert.equal(result.total, 6);
  assert.equal(result.counts.Killed, 1);
  assert.equal(result.counts.Survived, 1);
  assert.equal(result.counts.NoCoverage, 1);
  assert.equal(result.counts.RuntimeError, 1);
  assert.equal(result.counts.Timeout, 1);
  assert.equal(result.counts.Ignored, 1);

  const missing = countMutantsFromReport(path.join(directory, "absent.json"));
  assert.equal(missing.total, 0);
  assert.equal(missing.files, 0);
  assert.deepEqual(missing.counts, emptyMutantCounts());
});

test("computeMutationScore excludes non-denominator statuses and reuses Wilson", () => {
  const counts = emptyMutantCounts();
  counts.Killed = 90;
  counts.Timeout = 5;
  counts.Survived = 5;
  counts.NoCoverage = 0;
  counts.Ignored = 40;
  counts.RuntimeError = 3;
  counts.CompileError = 2;

  const score = computeMutationScore(counts);
  const interval = wilsonInterval95(95, 100);
  assert.equal(score.detected, 95);
  assert.equal(score.denominator, 100);
  assert.equal(score.scorePct, 95);
  assert.equal(score.wilsonLowPct, Number((interval.low * 100).toFixed(1)));
  assert.equal(score.wilsonHighPct, Number((interval.high * 100).toFixed(1)));
});

test("computeMutationScore returns null percentages when no active mutants exist", () => {
  const counts = emptyMutantCounts();
  counts.Ignored = 5;
  const score = computeMutationScore(counts);
  assert.equal(score.detected, 0);
  assert.equal(score.denominator, 0);
  assert.equal(score.scorePct, null);
  assert.equal(score.wilsonLowPct, null);
  assert.equal(score.wilsonHighPct, null);
});

test("atomic writes create directories and replace content", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "audit-atomic-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const textPath = path.join(directory, "nested", "file.txt");
  atomicWriteText(textPath, "first\n");
  assert.equal(fs.readFileSync(textPath, "utf8"), "first\n");
  atomicWriteText(textPath, "second\n");
  assert.equal(fs.readFileSync(textPath, "utf8"), "second\n");

  const jsonPath = path.join(directory, "nested", "data.json");
  atomicWriteJson(jsonPath, { ok: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(jsonPath, "utf8")), { ok: true });
  assert.deepEqual(fs.readdirSync(path.dirname(textPath)).sort(), ["data.json", "file.txt"]);
});

test("CSV headers stay aligned with the published 2026-12-27 snapshot", () => {
  const summary = fs.readFileSync(
    path.join(ROOT, "docs/test-audits/2026-12-27/summary.csv"),
    "utf8",
  );
  const inventory = fs.readFileSync(
    path.join(ROOT, "docs/test-audits/2026-12-27/inventory.csv"),
    "utf8",
  );
  assert.equal(summary.split(/\r?\n/u)[0], SUMMARY_HEADERS.join(","));
  assert.equal(inventory.split(/\r?\n/u)[0], INVENTORY_HEADERS.join(","));
  assert.equal(MUTANTS_HEADERS[0], "file");
  assert.equal(MUTANTS_HEADERS.length, 15);
});
