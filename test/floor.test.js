// Floors and the visible-rank layer.

import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../src/sim.js";
import { ladder } from "../src/ladder.js";

const total = (hist, t) => hist.reduce((a, h) => a + h.rating[t], 0);

test("without a floor the pool's total rating never changes", () => {
  const hist = simulate({ players: 1000, warmup: 0, rounds: 200, calibrated: true, seed: 4 });
  assert.ok(Math.abs(total(hist, 200) - total(hist, 0)) < 1e-6);
});

test("a floor only ever adds points, and no rating goes under it", () => {
  const floor = 1100;
  const hist = simulate({ players: 1000, warmup: 0, rounds: 200, calibrated: true, floor, seed: 4 });
  assert.ok(total(hist, 200) > total(hist, 0));
  for (const h of hist) for (const r of h.rating) assert.ok(r >= floor);
});

test("visible points stay at or above 0 and follow the rating", () => {
  const lad = ladder({ zeroAt: 1000, scale: 2 });
  const hist = simulate({ players: 2000, warmup: 300, rounds: 100, calibrated: true, ladder: lad, seed: 5 });
  let err = 0, n = 0;
  for (const h of hist) {
    for (const p of h.points) assert.ok(p >= 0);
    if (h.rating[100] > 1300) { err += Math.abs(lad.rating(h.points[100]) - h.rating[100]); n++; } // well clear of the floor
  }
  assert.ok(err / n < 60, `points sit ${err / n} rating points from the rating on average`);
});

test("a floor on the points leaves the rating underneath alone", () => {
  const o = { players: 1000, warmup: 0, rounds: 100, calibrated: true, seed: 6 };
  const plain = simulate(o);
  const withLadder = simulate({ ...o, ladder: ladder({ zeroAt: 1300, scale: 2 }) });
  assert.deepEqual(plain.map((h) => [...h.rating]), withLadder.map((h) => [...h.rating]));
});

test("the fixed-points ladder follows For Honor's rules", async () => {
  const { pointsLadder, FOR_HONOR_DUEL } = await import("../src/points.js");
  const sys = pointsLadder(FOR_HONOR_DUEL);
  const a = { rating: 0 }, b = { rating: 0 };
  sys.update(a, b, 1);
  assert.equal(a.rating, 20); // a win in Bronze
  assert.equal(b.rating, 0);  // nothing below 0
  for (let i = 0; i < 3; i++) sys.update(a, b, 1);
  assert.equal(a.rating, 20 * 4 + 25); // the 4th win in a row gets the streak bonus
  const plat = { rating: 1510 }, x = { rating: 1510 };
  sys.update(x, plat, 1);
  assert.equal(plat.rating, 1500); // Platinum V: a 20-point loss stops at the rank's floor
  sys.update(x, plat, 1);
  assert.equal(plat.rating, 1480); // already on the floor: drops into Gold I
});

test("the points drift formula matches a long run of coin flips", async () => {
  const { pointsLadder, drift, FOR_HONOR_DUEL } = await import("../src/points.js");
  const { mulberry32 } = await import("../src/rng.js");
  const rand = mulberry32(9);
  for (const [loss, w] of [[5, 0.3], [20, 0.5], [25, 0.6]]) {
    // one rank so wide that no floor is ever reached
    const sys = pointsLadder({ ...FOR_HONOR_DUEL, lossByRank: [loss], rankSize: 1e9 });
    const p = { rating: 5e8 }, other = { rating: 5e8 };
    const games = 400000;
    for (let i = 0; i < games; i++) { sys.update(p, other, rand() < w ? 1 : 0); other.rating = 5e8; }
    const measured = (p.rating - 5e8) / games;
    assert.ok(Math.abs(measured - drift(FOR_HONOR_DUEL, loss, w)) < 0.15, `loss ${loss}, w ${w}: ${measured} vs ${drift(FOR_HONOR_DUEL, loss, w)}`);
  }
});
