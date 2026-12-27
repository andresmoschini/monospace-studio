// Wilson score intervals, used to turn a small mutation sample into a verdict.
//
// A mutation run over a diff samples a handful of mutants, not a thousand. A bare percentage from
// that sample lies: 9 of 10 killed is 90% by division and anything from 55% to 99% at 95%
// confidence. The Wilson interval says so honestly, and the classifier refuses to call a result
// `GO` or `NO-GO` when the interval straddles the floors.
//
// The interval is the one for a binomial proportion at 95% confidence, `z = 1.959964`, and needs
// no dependency to compute.

/** The two-sided 95% normal quantile. */
export const Z_95 = 1.959964;

/**
 * @typedef {"GO" | "NO-GO" | "INCONCLUSIVE"} Verdict
 * @typedef {{low: number, high: number, score: number, killed: number, total: number,
 *   verdict: Verdict}} MutationResult
 * @typedef {{goFloor?: number, noGoCeiling?: number}} Floors
 */

/**
 * The Wilson score interval at 95% confidence.
 *
 * An empty sample gets the whole range, because it supports no claim at all.
 *
 * @param {number} killed Mutants killed.
 * @param {number} total Mutants with a result.
 * @returns {{low: number, high: number, score: number}} Bounds and the raw proportion.
 */
export function wilsonInterval95(killed, total) {
  if (total <= 0) {
    return { low: 0, high: 1, score: 0 };
  }

  const n = total;
  const p = killed / n;
  const z2 = Z_95 * Z_95;
  const denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const margin = (Z_95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;

  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
    score: p,
  };
}

/**
 * Classifies a mutation sample by its interval rather than by its point estimate.
 *
 * `GO` needs the whole interval at or above the floor; `NO-GO` needs the whole interval below the
 * ceiling; anything between is `INCONCLUSIVE`, which is a real answer and not a failure.
 *
 * @param {number} killed Mutants killed.
 * @param {number} total Mutants with a result.
 * @param {Floors} [floors] Decision boundaries.
 * @returns {MutationResult} The interval, the score and the verdict.
 */
export function classifyMutationScore(killed, total, floors = {}) {
  const goFloor = floors.goFloor ?? 0.75;
  const noGoCeiling = floors.noGoCeiling ?? 0.8;
  const interval = wilsonInterval95(killed, total);

  /** @type {Verdict} */
  let verdict = "INCONCLUSIVE";
  if (total > 0 && interval.low >= goFloor) {
    verdict = "GO";
  } else if (total === 0 || interval.high < noGoCeiling) {
    verdict = "NO-GO";
  }

  return { ...interval, killed, total, verdict };
}
