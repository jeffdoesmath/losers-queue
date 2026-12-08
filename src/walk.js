// Exact numbers for a fair ±1 walk: what your rating would do if every game were a pure coin flip and
// every win and loss moved it by the same amount. No simulation here.
//
// Everything is built from one sequence, the chance of being back at the start after n steps:
//
//   p(n) = C(n, n/2) / 2^n   for even n,   0 for odd n
//
// which is the drunk man's chance of being at the bar after n steps (docs/math.md).

/**
 * p(0..nMax): the chance of being exactly back at the start after n steps.
 * Uses p(2m) = p(2m - 2) * (2m - 1) / (2m), so no big binomials.
 * @param {number} nMax
 * @returns {Float64Array}
 */
export function backAtStart(nMax) {
  const p = new Float64Array(nMax + 1);
  p[0] = 1;
  for (let n = 2; n <= nMax; n += 2) p[n] = (p[n - 2] * (n - 1)) / n;
  return p;
}

/**
 * The chance that a walk of n steps never comes back to the start (steps 1..n all away from it).
 * It equals p(n) for even n (and p(n - 1) for odd n): the chance of not having come back yet is the
 * chance of being back right now.
 * @param {number} n
 */
export function notBackYet(n) {
  const even = n - (n % 2);
  return backAtStart(even)[even];
}

/**
 * How the 2n steps of a walk split between above and below the start.
 * Entry k is the chance that exactly 2k of the 2n steps are spent above (a step counts as above when the
 * walk is above the start at either end of it). It is p(2k) * p(2n - 2k): the discrete arcsine law
 * (Chung-Feller).
 * @param {number} twoN an even number of steps
 * @returns {Float64Array} length n + 1
 */
export function timeAbove(twoN) {
  if (twoN % 2) throw new Error("timeAbove needs an even number of steps");
  const p = backAtStart(twoN);
  const n = twoN / 2;
  const out = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) out[k] = p[2 * k] * p[twoN - 2 * k];
  return out;
}

/**
 * The chance of at least one run of k or more losses in n games, each lost with probability q.
 * @param {number} n
 * @param {number} k
 * @param {number} [q]
 */
export function losingStreakChance(n, k, q = 0.5) {
  // state = length of the current losing run (0..k-1); reaching k is absorbed into `hit`
  let dist = new Float64Array(k);
  dist[0] = 1;
  let hit = 0;
  for (let g = 0; g < n; g++) {
    const next = new Float64Array(k);
    for (let r = 0; r < k; r++) {
      const pr = dist[r];
      if (pr === 0) continue;
      next[0] += pr * (1 - q);
      if (r + 1 >= k) hit += pr * q;
      else next[r + 1] += pr * q;
    }
    dist = next;
  }
  return hit;
}

/**
 * A walk that drifts: it steps up with probability p and down with 1 - p. This is a player whose win rate
 * isn't 50%, because they're improving faster (or slower) than the matchmaker can follow.
 *
 * The chance it ever comes back to the start is 1 - |2p - 1|. At p = 1/2 that is 1, the drunk man on the
 * road. Any drift breaks it: a player who wins 55% of the time has a 10% chance of never being back at
 * the rating they started from, which on a flat road only happens with a third dimension.
 * @param {number} p
 */
export function everBack(p) {
  return 1 - Math.abs(2 * p - 1);
}

/**
 * f(2m) for m = 1..mMax: the chance that a drifting walk is back at the start for the first time at step 2m,
 * C(2m, m) (p(1-p))^m / (2m - 1). The sum over all m is everBack(p).
 * @param {number} p
 * @param {number} mMax
 * @returns {Float64Array} index m holds f(2m); index 0 is 0
 */
export function firstReturn(p, mMax) {
  const f = new Float64Array(mMax + 1);
  const pq = p * (1 - p);
  let term = 1; // C(2m, m) (pq)^m
  for (let m = 1; m <= mMax; m++) {
    term *= ((4 * m - 2) / m) * pq;
    f[m] = term / (2 * m - 1);
  }
  return f;
}
