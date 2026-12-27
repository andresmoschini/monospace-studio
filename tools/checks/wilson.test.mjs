// Tests for the Wilson interval and the verdict it feeds.
//
// The bounds are checked against hand-computed values, and the three verdicts against samples
// chosen to sit on either side of each floor.

import assert from "node:assert/strict";
import test from "node:test";

import { classifyMutationScore, wilsonInterval95 } from "./wilson.mjs";

/**
 * Rounds a number for a readable comparison.
 *
 * @param {number} value Value to round.
 * @returns {number} The value to three decimals.
 */
function round(value) {
  return Math.round(value * 1000) / 1000;
}

test("wilsonInterval95 computes the known 95% bounds", () => {
  const exact = wilsonInterval95(95, 100);
  assert.equal(round(exact.low), 0.888);
  assert.equal(round(exact.high), 0.978);
  assert.equal(round(exact.score), 0.95);

  // Ten of ten is not proof: the lower bound is about 0.72, under the GO floor.
  const small = wilsonInterval95(10, 10);
  assert.equal(round(small.low), 0.722);
  assert.equal(round(small.high), 1);
});

test("an empty sample spans the whole range", () => {
  assert.deepEqual(wilsonInterval95(0, 0), { low: 0, high: 1, score: 0 });
});

test("classifyMutationScore uses the interval, not the point estimate", () => {
  const go = classifyMutationScore(95, 100);
  assert.equal(go.verdict, "GO");

  const noGo = classifyMutationScore(1, 10);
  assert.equal(noGo.verdict, "NO-GO");

  // 10/10 is a 100% score whose lower bound (0.722) is under the 0.75 floor.
  const inconclusive = classifyMutationScore(10, 10);
  assert.equal(inconclusive.verdict, "INCONCLUSIVE");

  // A PR that only edits types or comments produces no mutant, and no sample condemns it.
  assert.equal(classifyMutationScore(0, 0).verdict, "INCONCLUSIVE");
});

test("classifyMutationScore honors custom floors", () => {
  assert.equal(classifyMutationScore(10, 10, { goFloor: 0.7 }).verdict, "GO");
  assert.equal(classifyMutationScore(8, 10, { noGoCeiling: 0.95 }).verdict, "NO-GO");
});
