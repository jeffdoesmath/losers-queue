// Matchmakers. Each one takes the pool (indices into the players array), the players and the RNG, and
// returns pairs [a, b]. The pool always has an even size.

import { normal, shuffle } from "./rng.js";
import { elo } from "./elo.js";
import { nextRun } from "./churn.js";

/**
 * @typedef {{ skill: number, rating: number, run?: number }} Player
 * @typedef {(pool: number[], players: Player[], rand: () => number) => [number, number][]} Matchmaker
 */

/**
 * Fair: sort by rating and pair neighbours, so everyone plays the closest-rated opponent available.
 * Noise on the sort key (`jitter` rating points, a standard deviation) stands in for who happens to be
 * online: the same two players don't meet every round, and opponents are close but not identical. At the
 * default of 50, in a pool spread 300 points wide, half of all games are between players less than about
 * 50 points apart.
 * @param {{ jitter?: number }} [opts]
 * @returns {Matchmaker}
 */
export function fair({ jitter = 50 } = {}) {
  return (pool, players, rand) => {
    const keyed = pool.map((i) => [players[i].rating + jitter * normal(rand), i]);
    keyed.sort((x, y) => x[0] - y[0]);
    const pairs = [];
    for (let j = 0; j + 1 < keyed.length; j += 2) pairs.push([keyed[j][1], keyed[j + 1][1]]);
    return pairs;
  };
}

/**
 * Random: ratings ignored.
 * @returns {Matchmaker}
 */
export function random() {
  return (pool, _players, rand) => {
    const order = shuffle(pool.slice(), rand);
    const pairs = [];
    for (let j = 0; j + 1 < order.length; j += 2) pairs.push([order[j], order[j + 1]]);
    return pairs;
  };
}

/**
 * Every way to split local indices 0..n-1 into pairs, each as a flat array [a0, b0, a1, b1, ...]. The first
 * one is (0, 1), (2, 3), ..., which is what `fair` does.
 * @param {number} n even
 * @returns {number[][]}
 */
export function allPairings(n) {
  const out = [];
  const used = new Array(n).fill(false);
  const cur = [];
  (function go() {
    const i = used.indexOf(false);
    if (i === -1) { out.push(cur.slice()); return; }
    used[i] = true;
    for (let j = i + 1; j < n; j++) {
      if (used[j]) continue;
      used[j] = true; cur.push(i, j);
      go();
      cur.pop(); cur.pop(); used[j] = false;
    }
    used[i] = false;
  })();
  return out;
}

/**
 * Engagement-optimised matchmaking, after EOMM (Chen et al., WWW 2017, https://arxiv.org/abs/1702.06820):
 * choose who plays whom to keep the total chance that players quit as low as possible.
 *
 * Players are sorted by rating with the same noise as `fair` and cut into groups of `group`. Within each
 * group every way of pairing them is scored by expected quits: for A against B, with A winning with chance
 * p = elo(rating A - rating B) (the matchmaker can't see true skill),
 *
 *   p * (churn(A's run after a win) + churn(B's run after a loss)) + (1 - p) * (the same the other way)
 *
 * and the lowest total wins. With a churn model that ignores results every pairing scores the same and this
 * is exactly `fair`. The paper's churn model was fitted to EA's data; the one used here (churn.js) is assumed.
 * @param {{ churn: import("./churn.js").Churn, group?: number, jitter?: number }} opts
 * @returns {Matchmaker}
 */
export function eomm({ churn, group = 8, jitter = 50 }) {
  if (group % 2) throw new Error("group must be even");
  const pairings = new Map();
  const pairingsOf = (n) => { if (!pairings.has(n)) pairings.set(n, allPairings(n)); return pairings.get(n); };
  return (pool, players, rand) => {
    const keyed = pool.map((i) => [players[i].rating + jitter * normal(rand), i]);
    keyed.sort((x, y) => x[0] - y[0]);
    const pairs = [];
    for (let s = 0; s < keyed.length; s += group) {
      const members = keyed.slice(s, s + group).map((k) => k[1]);
      const n = members.length;
      const cost = new Float64Array(n * n);
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = players[members[i]], b = players[members[j]];
          const p = elo(a.rating - b.rating);
          cost[i * n + j] = p * (churn(nextRun(a.run, true)) + churn(nextRun(b.run, false)))
            + (1 - p) * (churn(nextRun(a.run, false)) + churn(nextRun(b.run, true)));
        }
      }
      let best = null, bestCost = Infinity;
      for (const m of pairingsOf(n)) {
        let c = 0;
        for (let k = 0; k < m.length; k += 2) c += cost[m[k] * n + m[k + 1]];
        if (c < bestCost - 1e-12) { bestCost = c; best = m; } // ties keep the earlier pairing, so fair's
      }
      for (let k = 0; k < best.length; k += 2) pairs.push([members[best[k]], members[best[k + 1]]]);
    }
    return pairs;
  };
}
