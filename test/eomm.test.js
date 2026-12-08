// The engagement-optimised matchmaker and the churn model.

import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../src/sim.js";
import { fair, eomm, allPairings } from "../src/matchmaking.js";
import { streakChurn, quitsPerGame } from "../src/churn.js";

test("there are 105 ways to pair 8 players, and the first is fair's", () => {
  const all = allPairings(8);
  assert.equal(all.length, 105); // 7 * 5 * 3 * 1
  assert.deepEqual(all[0], [0, 1, 2, 3, 4, 5, 6, 7]);
  const seen = new Set();
  for (const m of all) {
    assert.deepEqual([...m].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
    const key = [];
    for (let k = 0; k < m.length; k += 2) key.push(`${Math.min(m[k], m[k + 1])}-${Math.max(m[k], m[k + 1])}`);
    seen.add(key.sort().join(" "));
  }
  assert.equal(seen.size, 105);
});

test("with a churn model that ignores results, EOMM is the fair matchmaker", () => {
  const o = { players: 1000, warmup: 50, rounds: 100, calibrated: true, seed: 3 };
  const a = simulate({ ...o, matchmaker: fair() });
  const b = simulate({ ...o, matchmaker: eomm({ churn: () => 0.05 }) });
  assert.deepEqual(a.map((h) => [...h.won]), b.map((h) => [...h.won]));
});

test("expected quits are rebuilt from the results", () => {
  const churn = streakChurn({ base: 0.02, perLoss: 0.01 });
  // runs: -1, -2, +1, -1
  const q = quitsPerGame([{ won: Uint8Array.from([0, 0, 1, 0]) }], churn);
  assert.ok(Math.abs(q - (0.03 + 0.04 + 0.02 + 0.03) / 4) < 1e-12);
});

test("EOMM gets fewer expected quits than the fair matchmaker", () => {
  const churn = streakChurn();
  const o = { players: 2000, warmup: 100, rounds: 200, calibrated: true, seed: 3 };
  const fairQuits = quitsPerGame(simulate({ ...o, matchmaker: fair() }), churn);
  const eommQuits = quitsPerGame(simulate({ ...o, matchmaker: eomm({ churn }) }), churn);
  assert.ok(eommQuits < fairQuits, `${eommQuits} vs ${fairQuits}`);
});
