// The parts of the report that the old one-off scripts used to compute: each checked against a recount
// from the histories, or against the exact numbers it stands for.

import { test } from "node:test";
import assert from "node:assert/strict";
import { runScenario } from "../src/scenario.js";
import { notBackYet, losingStreakChance, timeAbove } from "../src/walk.js";
import { standStill, FOR_HONOR_DUEL } from "../src/points.js";

const small = { players: 600, season: { rounds: 60 } };
const r4 = (x) => Math.round(x * 10000) / 10000;

test("the coin next to the streak numbers is the exact walk over the same games", () => {
  const { streaks } = runScenario({ players: 200, season: { rounds: 300 } });
  const c = streaks.coin;
  assert.equal(c.games, 300);
  assert.equal(c.neverBack, r4(notBackYet(300)));
  assert.equal(c.loseEightInARow, r4(losingStreakChance(300, 8)));
  const above = timeAbove(300);
  const sum = (a, b) => above.slice(a, b + 1).reduce((x, y) => x + y, 0);
  // at least 90% below = at most 30 of 300 steps above; 40-60% = 120 to 180 steps
  assert.equal(c.belowStart.atLeast90, r4(sum(0, 15)));
  assert.equal(c.belowStart.from40to60, r4(sum(60, 90)));
  for (const x of [streaks.neverBack, streaks.belowStart.atLeast90, streaks.belowStart.from40to60]) assert.ok(x >= 0 && x <= 1);
});

test("the weakest tenth's win rate is a recount of their games between checkpoints", () => {
  const { report, histories } = runScenario({ ...small, matchmaker: { type: "random" } }, { histories: true });
  const weakest = histories.slice().sort((a, b) => a.skill - b.skill).slice(0, 60);
  // the checkpoint at round 10 covers rounds 6 to 10: games 5 to 9, counting from 0
  let wins = 0, games = 0;
  for (const h of weakest) for (let t = 5; t < 10; t++) { wins += h.won[t]; games++; }
  assert.equal(report.overTime.find((c) => c.round === 10).weakestTenthWins, r4(wins / games));
  // paired at random, the weakest tenth loses most of their games
  assert.ok(report.overTime.at(-1).weakestTenthWins < 0.35);
});

test("the top 1%, the stretch, the gap between paired players and the leash", () => {
  const r = runScenario(small);
  const end = r.overTime.at(-1);
  assert.equal(end.topRight, r.topOnePercentRight);
  assert.ok(r.topOnePercent.heldBy >= 6 && r.topOnePercent.heldBy <= 600);
  assert.ok(end.ratingSlope > 0.9 && end.ratingSlope < 1.5);
  assert.ok(r.matchGap.median <= r.matchGap.p90);
  assert.ok(r.leash.sd > 0 && r.leash.halfLife > 0);
  // a fair matchmaker ignores streaks: opponents after a run are rated about the same as you
  assert.ok(Math.abs(r.streaks.opponentGap.afterThreeLosses) < 15 && Math.abs(r.streaks.opponentGap.afterThreeWins) < 15);
  // no leash for a fresh start, where the gap is mostly where ratings started
  assert.equal(runScenario({ ...small, rating: { start: 1500 } }).leash, undefined);
});

test("a rating floor reports who is sitting on it", () => {
  const { report, histories } = runScenario({ ...small, rating: { floor: 1100 } }, { histories: true });
  const atFloor = histories.filter((h) => h.rating.at(-1) <= 1100 + 1e-9).length / histories.length;
  assert.equal(report.overTime.at(-1).atFloor, r4(atFloor));
  assert.ok(atFloor > 0);
  assert.equal(runScenario(small).overTime[0].atFloor, undefined);
});

test("ranks report who is shown at 0 and how long each tenth took to catch up", () => {
  const { report, histories } = runScenario({ ...small, ranks: { start: "bottom" } }, { histories: true });
  const zero = histories.filter((h) => h.points.at(-1) === 0).length / histories.length;
  assert.equal(report.ranks.atZero.share, r4(zero));
  // shown where the rating is from the start, everyone is caught up at game 0
  const settled = runScenario({ ...small, ranks: {} });
  assert.ok(settled.bySkillDecile.every((d) => d.rankCaughtUp === 0));
  // the weakest start at Iron IV already, so they catch up first
  const tenths = report.bySkillDecile.map((d) => d.rankCaughtUp ?? Infinity);
  assert.ok(tenths[0] <= tenths[9]);
});

test("a points ladder's tiers stand still at the win rates points.js gives", () => {
  const r = runScenario({ ...small, rating: { system: "points" }, ranks: {} });
  assert.deepEqual(r.pointsByTier.map((x) => x.tier), ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master"]);
  r.pointsByTier.slice(0, 5).forEach((x, i) => assert.equal(x.standStill, r4(standStill(FOR_HONOR_DUEL, FOR_HONOR_DUEL.lossByRank[i]))));
  assert.equal(r.pointsByTier[0].standStill, 0.1984);
  assert.ok(r.pointsByTier[0].perGameAtHalf > 0 && r.pointsByTier[4].perGameAtHalf < 0);
});

test("players who improve are split into thirds, and frozen players are followed", () => {
  const learning = runScenario({ ...small, improvement: { learning: { gain: 300, gainSd: 100, tau: 200, played: [0, 1000] } } });
  const [least, middle, most] = learning.improvement.byThird;
  assert.equal(least.players + middle.players + most.players, 600);
  assert.ok(least.skillChange <= middle.skillChange && middle.skillChange <= most.skillChange);
  assert.equal(learning.frozen, undefined);

  const frozen = runScenario({ players: 2000, improvement: { basePerGame: 5, frozen: 0.25 }, season: { rounds: 100 } });
  const f = frozen.frozen;
  assert.ok(f.players > 400 && f.players < 600);
  assert.ok(f.startedTopOnePercent > 0 && f.startedTopOnePercent <= 20);
  // the base gains 500 points over the season, and the frozen ex-top players fall behind it
  assert.ok(f.overTime.at(-1).aboveBySkill > f.overTime[0].aboveBySkill + 0.05);
  assert.ok(f.overTime.at(-1).aboveByRating > f.overTime[0].aboveByRating);
});
