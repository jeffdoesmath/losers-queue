// Players joining, leaving and skipping rounds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../src/sim.js";
import { glicko2 } from "../src/ratings.js";

test("joiners arrive on schedule, start as new players, and record only the games they play", () => {
  const rounds = 100;
  const hist = simulate({
    players: 200, warmup: 10, rounds, calibrated: true, seed: 4, system: glicko2(),
    joins: [{ perRound: 0.25, label: "late", rating: 1400 }, { perRound: 3, from: 50, until: 52, label: "wave" }],
  });
  const late = hist.filter((h) => h.cohort === "late"), wave = hist.filter((h) => h.cohort === "wave");
  assert.equal(late.length, 25); // one every 4 rounds
  assert.equal(wave.length, 6); // 3 in each of rounds 50 and 51
  assert.equal(hist.length, 200 + 25 + 6);
  assert.deepEqual(wave.map((h) => h.joined), [50, 50, 50, 51, 51, 51]);
  for (const h of [...late, ...wave]) {
    assert.ok(h.won.length <= rounds - h.joined, "can't play before joining");
    assert.equal(h.rating.length, h.won.length + 1);
  }
  // every late joiner's first game is at their starting rating; the starting pool has no cohort
  for (const h of late) if (h.won.length) assert.equal(h.rating[0], 1400);
  assert.ok(hist.slice(0, 200).every((h) => h.cohort === undefined && h.joined === undefined));
});

test("joiners get the rating system's new-player uncertainty, the starting pool the settled one", () => {
  const sys = glicko2();
  const seen = [];
  const wrapped = { ...sys, init(p, joining) { sys.init(p, joining); seen.push([joining, p.rd]); } };
  simulate({ players: 20, warmup: 0, rounds: 5, calibrated: true, seed: 1, system: wrapped, joins: [{ perRound: 1, until: 2 }] });
  const settled = sys.settledDeviation();
  assert.equal(seen.length, 22);
  for (const [joining, rd] of seen) assert.equal(rd, joining ? 350 : settled);
});

test("a player who leaves stops recording, and the rest play on", () => {
  // everyone leaves after their first loss in the recorded rounds
  // a knockout: the pool halves each round until one unbeaten player is left with nobody to play
  const hist = simulate({ players: 1000, warmup: 5, rounds: 50, seed: 2, leave: (run) => (run < 0 ? 1 : 0) });
  assert.ok(hist.filter((h) => h.left === undefined).length <= 1);
  for (const h of hist) {
    if (h.left === undefined) {
      assert.ok(h.won.every((w) => w === 1), "only unbeaten players are left");
    } else {
      assert.equal(h.won[h.won.length - 1], 0, "left right after a loss");
      assert.ok(h.won.length <= h.left + 1, "at most one game a round (an odd pool sits someone out)");
      assert.ok(h.won.subarray(0, -1).every((w) => w === 1));
    }
  }
});

test("with activity, each player plays about their share of rounds, and games still pair up", () => {
  const rounds = 400;
  const hist = simulate({ players: 2000, warmup: 0, rounds, seed: 5, activity: (rand) => (rand() < 0.5 ? 0.2 : 0.8) });
  let games = 0, wins = 0;
  const share = hist.map((h) => h.won.length / rounds);
  for (const h of hist) { games += h.won.length; for (const w of h.won) wins += w; }
  assert.equal(wins * 2, games, "one winner per game");
  const low = share.filter((s) => s < 0.5), high = share.filter((s) => s >= 0.5);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(Math.abs(mean(low) - 0.2) < 0.01, `${mean(low)}`);
  assert.ok(Math.abs(mean(high) - 0.8) < 0.01, `${mean(high)}`);
});

test("an odd pool sits one player out each round, and only players in the pool are observed", () => {
  let sizes = [];
  const hist = simulate({
    players: 10, warmup: 0, rounds: 20, seed: 3, joins: [{ perRound: 1, until: 1 }],
    observe: (t, players) => sizes.push(players.length),
  });
  assert.equal(hist.length, 11);
  assert.deepEqual(sizes, Array(20).fill(11));
  const total = hist.reduce((a, h) => a + h.won.length, 0);
  assert.equal(total, 20 * 10, "ten play each round");
});

test("Glicko-2: a round sat out grows RD by the volatility, up to a new player's 350", () => {
  const sys = glicko2();
  const p = { rating: 1500 };
  sys.init(p);
  const before = p.rd;
  sys.idle(p);
  const scale = 400 / Math.LN10;
  assert.ok(Math.abs(p.rd - Math.sqrt(before ** 2 + (0.06 * scale) ** 2)) < 1e-9);
  for (let i = 0; i < 10000; i++) sys.idle(p);
  assert.equal(p.rd, 350);
  assert.equal(p.deviation, 350);
});
