// The scenario format and its report.

import { test } from "node:test";
import assert from "node:assert/strict";
import { runScenario, normalize, DEFAULTS } from "../src/scenario.js";
import { simulate } from "../src/sim.js";

const small = { players: 600, season: { rounds: 60 } };

test("defaults fill in, and typos are errors", () => {
  const sc = normalize({ skill: { shape: "poisson" } });
  assert.equal(sc.skill.lambda, 4);
  assert.equal(sc.skill.sd, DEFAULTS.skill.sd);
  assert.throws(() => normalize({ player: 10 }), /unknown setting "player"/);
  assert.throws(() => normalize({ skill: { shap: "normal" } }), /unknown setting "skill.shap"/);
  assert.throws(() => normalize({ skill: { shape: "normal", lambda: 3 } }), /doesn't apply/);
  assert.throws(() => normalize({ rating: { system: "glicko" } }), /unknown rating system/);
  assert.throws(() => normalize({ rating: { system: "points", start: "skill" } }), /points ladder/);
  assert.equal(normalize({ rating: { system: "points" } }).rating.start, 0);
});

test("the default scenario is the plain simulator", () => {
  const report = runScenario(small);
  const hist = simulate({ players: 600, warmup: 0, rounds: 60, calibrated: true, k: 32, seed: 1 });
  const finals = hist.map((h) => h.rating[60]).sort((a, b) => a - b);
  assert.equal(report.finalRatings.p50, finals[Math.floor(0.5 * finals.length)]);
  assert.equal(report.scenario.players, 600);
});

test("the same scenario gives the same report", () => {
  const s = { ...small, skill: { shape: "twoGroups" }, matchmaker: { type: "eomm" } };
  assert.deepEqual(runScenario(s), runScenario(s));
});

test("every part of the report is there and in range", () => {
  for (const s of [
    small,
    { ...small, skill: { shape: "uniform" }, game: { curve: "normal" } },
    { ...small, rating: { system: "points" }, matchmaker: { type: "random" } },
    { ...small, rating: { start: 1500, floor: 1000 }, improvement: { basePerGame: 0.5, frozen: 0.1 } },
  ]) {
    const r = runScenario(s);
    assert.equal(r.overTime.at(-1).round, 60);
    for (const c of r.overTime) {
      assert.ok(c.sortsBySkill >= -1 && c.sortsBySkill <= 1);
      assert.ok(c.strongerWins >= 0.5 && c.strongerWins <= 1);
    }
    assert.equal(r.bySkillDecile.length, 10);
    assert.ok(r.bySkillDecile[9].winRate >= r.bySkillDecile[0].winRate);
    assert.ok(r.quitsPer1000Games > 0);
    assert.ok(r.topOnePercentRight >= 0 && r.topOnePercentRight <= 1);
    assert.equal(r.streaks.afterWins.length, 5);
    assert.doesNotThrow(() => JSON.stringify(r));
  }
});

test("each rating system runs, and takes only its own settings", () => {
  assert.throws(() => normalize({ rating: { system: "glicko2", k: 20 } }), /rating.k doesn't apply to glicko2/);
  assert.throws(() => normalize({ rating: { k: "uscf" } }), /rating.k must be/);
  assert.equal(normalize({ rating: { system: "openskill" } }).rating.deviation, null);
  for (const rating of [{ k: "fide", start: 1500 }, { system: "glicko2" }, { system: "glicko2", start: 1500 }, { system: "openskill", start: 1500 }]) {
    const r = runScenario({ ...small, rating });
    const first = r.overTime[0], last = r.overTime.at(-1);
    assert.ok(last.sortsBySkill > 0.5, JSON.stringify(rating));
    if (rating.system) assert.ok(last.deviation > 0 && last.deviation <= first.deviation + 1, `${JSON.stringify(rating)}: ${first.deviation} -> ${last.deviation}`);
  }
});

test("joins, leaving and activity are checked and filled in", () => {
  const sc = normalize({ joins: [{ perRound: 2, skill: { mean: 2100 } }], activity: { min: 0.1 } });
  assert.deepEqual(sc.joins[0].skill, { shape: "normal", mean: 2100, sd: 300 });
  assert.equal(sc.joins[0].label, "joiners");
  assert.deepEqual(sc.activity, { min: 0.1, max: 1 });
  assert.deepEqual(normalize({ joins: [{ skill: { shape: "poisson" } }] }).joins[0].skill, { shape: "poisson", mean: 1500, sd: 300, lambda: 4 });
  assert.throws(() => normalize({ joins: { perRound: 1 } }), /must be a list/);
  assert.throws(() => normalize({ joins: [{ perround: 1 }] }), /unknown setting "joins\[0\].perround"/);
  assert.throws(() => normalize({ joins: [{ label: "a" }, { label: "a" }] }), /no other group has/);
  assert.throws(() => normalize({ joins: [{ label: "starting pool" }] }), /no other group has/);
  assert.throws(() => normalize({ joins: [{ from: 10, until: 5 }] }), /until/);
  assert.throws(() => normalize({ joins: [{ skill: { lambda: 3 } }] }), /doesn't apply/);
  assert.throws(() => normalize({ activity: { min: 0 } }), /activity needs/);
  assert.throws(() => normalize({ churn: { leave: "yes" } }), /churn.leave/);
  assert.throws(() => normalize({ season: { games: 10 } }), /unknown setting "season.games"/);
});

test("a changing pool is reported group by group, and the counts add up", () => {
  const r = runScenario({
    ...small, players: 400, joins: [{ label: "smurfs", perRound: 1, skill: { mean: 2200, sd: 100 } }],
    churn: { base: 0.002, perLoss: 0.002, leave: true }, activity: { min: 0.3 },
  });
  const p = r.population;
  assert.equal(p.start, 400);
  assert.equal(p.joined, 60);
  assert.equal(p.start + p.joined - p.left, p.end);
  assert.equal(r.overTime.at(-1).players, p.end);
  const [pool, smurfs] = p.cohorts;
  assert.equal(pool.label, "starting pool");
  assert.equal(pool.players + smurfs.players, p.start + p.joined);
  assert.equal(pool.left + smurfs.left, p.left);
  // smurfs start far below their skill, win most of their games, and climb
  assert.ok(smurfs.ratingMinusSkill[0].mean < -500, `${smurfs.ratingMinusSkill[0].mean}`);
  assert.ok(smurfs.winRate > 0.6, `${smurfs.winRate}`);
  assert.ok(smurfs.lopsidedGames > pool.lopsidedGames);
  assert.ok(Math.abs(pool.ratingMinusSkill[0].mean) < 5);
  assert.doesNotThrow(() => JSON.stringify(r));
});

test("a scenario where nobody joins or leaves has no population section, and runs as before", () => {
  const r = runScenario(small);
  assert.equal(r.population, undefined);
  assert.equal(r.overTime[0].players, undefined);
});
