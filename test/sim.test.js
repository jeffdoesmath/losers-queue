// The simulator and rating code.

import { test } from "node:test";
import assert from "node:assert/strict";
import { elo, update } from "../src/elo.js";
import { simulate } from "../src/sim.js";
import { random } from "../src/matchmaking.js";
import { winRateAfterStreak } from "../src/stats.js";

test("elo is symmetric and an update moves points from one player to the other", () => {
  assert.equal(elo(0), 0.5);
  assert.ok(Math.abs(elo(200) + elo(-200) - 1) < 1e-15);
  const [a, b] = update(1600, 1400, 1, 32);
  assert.ok(Math.abs(a + b - 3000) < 1e-9);
  assert.ok(a > 1600 && b < 1400);
});

test("the same seed gives the same run", () => {
  const o = { players: 200, warmup: 20, rounds: 30, seed: 7 };
  const x = simulate(o), y = simulate(o);
  assert.deepEqual(x.map((h) => [...h.won]), y.map((h) => [...h.won]));
});

test("when everyone is equally good, a streak says nothing about the next game", () => {
  // With no skill differences every game is a coin flip, whatever the matchmaker does.
  const hist = simulate({ players: 4000, warmup: 0, rounds: 200, skillSd: 0, matchmaker: random(), seed: 3 });
  for (const kind of /** @type {const} */ ([0, 1])) {
    for (const { rate, games } of winRateAfterStreak(hist, kind, 4)) {
      const se = Math.sqrt(0.25 / games);
      assert.ok(Math.abs(rate - 0.5) < 4 * se, `rate ${rate} after ${games} games`);
    }
  }
});

test("spearman: 1 for the same order, -1 reversed, ties averaged", async () => {
  const { spearman, ranks } = await import("../src/stats.js");
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  assert.equal(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.deepEqual([...ranks([5, 1, 5, 2])], [2.5, 0, 2.5, 1]);
});

test("normalCdf matches known values", async () => {
  const { normalCdf } = await import("../src/stats.js");
  for (const [z, p] of [[0, 0.5], [1.959964, 0.975], [-2.326348, 0.01], [1, 0.841345]]) assert.ok(Math.abs(normalCdf(z) - p) < 1e-6, `${z}`);
});
