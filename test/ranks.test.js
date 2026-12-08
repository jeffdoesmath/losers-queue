// Visible ranks: names, settings, and what they report.

import { test } from "node:test";
import assert from "node:assert/strict";
import { rankName, tierOf, LEAGUE_RANKS, FOR_HONOR_RANKS, romanDivisions } from "../src/ranks.js";
import { normalize, runScenario } from "../src/scenario.js";

test("points name the right rank, and the last tier is open-ended", () => {
  const lol = rankName(LEAGUE_RANKS);
  assert.deepEqual([0, 99, 100, 399, 400, 2799, 2800, 5000].map(lol),
    ["Iron IV", "Iron IV", "Iron III", "Iron I", "Bronze IV", "Diamond I", "Master", "Master"]);
  const fh = rankName(FOR_HONOR_RANKS);
  assert.deepEqual([0, 499, 500, 2499, 2500].map(fh), ["Bronze V", "Bronze I", "Silver V", "Diamond I", "Master"]);
  assert.deepEqual([0, 450, 2800, 9999].map(tierOf(LEAGUE_RANKS)), [0, 1, 7, 7]);
  assert.deepEqual(romanDivisions(4), ["IV", "III", "II", "I"]);
  assert.equal(rankName({ tiers: ["Low", "High"], divisions: 1, pointsPerDivision: 50 })(10), "Low");
});

test("ranks default to League's over a hidden rating and For Honor's over points, and check their settings", () => {
  const sc = normalize({ ranks: {} });
  assert.equal(sc.ranks.tiers[0], "Iron");
  assert.equal(sc.ranks.bottom, Math.round(1500 - 2.054 * 300));
  assert.equal(sc.ranks.top, Math.round(1500 + 2.366 * 300));
  assert.equal(normalize({ skill: { mean: 1000, sd: 100 }, ranks: {} }).ranks.bottom, Math.round(1000 - 205.4));
  assert.equal(normalize({ rating: { system: "points" }, ranks: {} }).ranks.tiers[0], "Bronze");
  assert.equal(normalize({}).ranks, null);
  assert.throws(() => normalize({ rating: { system: "points" }, ranks: { start: "bottom" } }), /doesn't apply to a points ladder/);
  assert.throws(() => normalize({ ranks: { divisions: 3 , divisionNames: ["a", "b"] } }), /one name per division/);
  assert.throws(() => normalize({ ranks: { bottom: 2000, top: 1000 } }), /above ranks.bottom/);
  assert.throws(() => normalize({ ranks: { start: "zero" } }), /ranks.start/);
  assert.throws(() => normalize({ ranks: { lp: 20 } }), /unknown setting "ranks.lp"/);
});

const small = { players: 1000, season: { rounds: 100 } };

test("ranks show what happens without changing it", () => {
  const plain = runScenario(small), ranked = runScenario({ ...small, ranks: {} });
  assert.deepEqual(ranked.overTime.map((c) => [c.sortsBySkill, c.strongerWins]), plain.overTime.map((c) => [c.sortsBySkill, c.strongerWins]));
  assert.deepEqual(ranked.bySkillDecile.map((d) => d.winRate), plain.bySkillDecile.map((d) => d.winRate));
  // starting at the rating, the shown rank is where the rating says, and the tiers add up
  assert.equal(ranked.overTime[0].rankBehind, 0);
  const sum = (k) => ranked.ranks.tiers.reduce((a, t) => a + t[k], 0);
  for (const k of ["shown", "byRating", "bySkill"]) assert.ok(Math.abs(sum(k) - 1) < 1e-3, `${k} ${sum(k)}`);
  assert.equal(ranked.bySkillDecile[0].rank.split(" ")[0], "Iron");
});

test("a visible reset starts everyone at the bottom and the shown rank catches up with the rating", () => {
  const r = runScenario({ ...small, ranks: { start: "bottom" } });
  const first = r.overTime[0], last = r.overTime.at(-1);
  assert.equal(first.rankMedian.split(" ")[0], "Iron");
  assert.ok(first.rankBehind > 10, `${first.rankBehind}`);
  assert.ok(first.rankSortsBySkill < 0.3 && last.rankSortsBySkill > 0.9);
  assert.ok(r.ranks.withinADivisionOfRating.gamesMedian > 20);
});

test("over a points ladder the ranks name the points; joiners' shown ranks are followed group by group", () => {
  const fh = runScenario({ ...small, rating: { system: "points" }, ranks: {} });
  assert.equal(fh.overTime[0].rankBehind, undefined);
  assert.equal(fh.ranks.tiers[0].tier, "Bronze");
  assert.equal(fh.ranks.tiers[0].byRating, undefined);
  const sm = runScenario({ ...small, ranks: {}, joins: [{ label: "smurfs", perRound: 1, skill: { mean: 2100, sd: 100 } }] });
  const smurfs = sm.population.cohorts[1];
  assert.ok(smurfs.rankMinusSkill[0].divisions < -10, `${smurfs.rankMinusSkill[0].divisions}`);
  assert.ok(smurfs.rankMinusSkill.at(-1).divisions > smurfs.rankMinusSkill[0].divisions);
  assert.ok(smurfs.rankPlaced.within > 100);
});
