// Ranks placed from published shares, ranks that are bands of the rating, and the game presets built on them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { tierScale } from "../src/ranks.js";
import { normalQuantile, skillQuantile } from "../src/skills.js";
import { normalize, runScenario } from "../src/scenario.js";

const LEAGUE_SHARES = [3.9, 16, 20, 23, 18, 14, 4.1, 0.905];

test("the normal quantile and skill quantiles land where they should", () => {
  assert.ok(Math.abs(normalQuantile(0.975) - 1.959964) < 1e-6);
  assert.ok(Math.abs(normalQuantile(0.001) + 3.090232) < 1e-6);
  assert.equal(normalQuantile(0.5), 0);
  assert.equal(skillQuantile({ shape: "uniform", mean: 0, sd: 1 })(0.5), 0);
  const q = skillQuantile({ shape: "twoGroups", mean: 1500, sd: 300, share: 0.2, gap: 3 });
  assert.ok(q(0.1) < q(0.5) && q(0.5) < q(0.9));
});

test("a tier scale maps ratings to points and back, with narrow tiers moving more points", () => {
  const s = tierScale([800, 1000, 1100, 1500], 400);
  for (const r of [600, 800, 950, 1000, 1080, 1100, 1300, 1500, 1900]) assert.ok(Math.abs(s.toRating(s.toPoints(r)) - r) < 1e-9);
  assert.equal(s.toPoints(1000), 400);
  assert.equal(s.toPoints(1050) - s.toPoints(1000), 200); // 100-point tier: 4 points a rating point
  assert.equal(s.toPoints(1200) - s.toPoints(1100), 100); // 400-point tier: 1
});

test("shares place the tiers so a pool rated at its skill splits that way", () => {
  const r = runScenario({ players: 20000, season: { rounds: 1 }, ranks: { shares: LEAGUE_SHARES } });
  const total = LEAGUE_SHARES.reduce((a, b) => a + b, 0);
  r.ranks.tiers.forEach((t, i) => assert.ok(Math.abs(t.bySkill - LEAGUE_SHARES[i] / total) < 0.008, `${t.tier} ${t.bySkill}`));
  const sc = normalize({ ranks: { shares: LEAGUE_SHARES } }).ranks;
  assert.equal(sc.bottom, sc.cutoffs[0]);
  assert.equal(sc.top, sc.cutoffs.at(-1));
  // the same tiers given as cutoffs give the same scenario; a clash is an error
  assert.deepEqual(normalize({ ranks: { cutoffs: sc.cutoffs } }).ranks.cutoffs, sc.cutoffs);
  assert.throws(() => normalize({ ranks: { shares: LEAGUE_SHARES, top: 3000 } }), /disagrees/);
  assert.throws(() => normalize({ ranks: { shares: [1, 2, 3] } }), /one positive number per tier/);
  assert.throws(() => normalize({ ranks: { cutoffs: [1, 2, 3, 4, 5, 6, 8, 7] } }), /rising/);
});

test("a rank that is a band of the rating follows the rating exactly and takes no LP settings", () => {
  const r = runScenario({ players: 2000, season: { rounds: 100 }, ranks: { shares: LEAGUE_SHARES, shown: "rating" } });
  for (const t of r.ranks.tiers) assert.equal(t.shown, t.byRating);
  assert.equal(r.ranks.withinADivisionOfRating, undefined);
  assert.equal(r.overTime[0].rankBehind, undefined);
  assert.throws(() => normalize({ ranks: { shown: "rating", max: 70 } }), /LP/);
  assert.throws(() => normalize({ ranks: { shown: "LP" } }), /ranks.shown/);
});

test("a win worth more than a loss costs holds the rank above the rating", () => {
  // perGame 40, perLoss 30, pull 0.05: the average move is 5 + 0.05 * gap, zero 100 points (a division) above
  const r = runScenario({ players: 4000, season: { rounds: 300 }, ranks: { perGame: 40, perLoss: 30, min: 9, max: 80 } });
  const end = r.overTime.at(-1).rankBehind;
  assert.ok(end < -0.8 && end > -1.2, `${end}`);
  const even = runScenario({ players: 4000, season: { rounds: 300 }, ranks: { perGame: 35, min: 9, max: 80 } });
  assert.ok(Math.abs(even.overTime.at(-1).rankBehind) < 0.2);
});

test("every game preset runs, says what is sourced and assumed, and cites only sources in data/", () => {
  const dir = new URL("../examples/games/", import.meta.url);
  const data = readFileSync(new URL("../data/ladders.json", import.meta.url), "utf8") + readFileSync(new URL("../data/distributions.json", import.meta.url), "utf8");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 8);
  for (const f of files) {
    const preset = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    const { about } = preset;
    assert.ok(about?.name && about.sourced.length && about.assumed.length && about.sources.length, f);
    for (const url of about.sources) assert.ok(data.includes(url), `${f}: ${url} isn't in data/`);
    const sc = normalize(preset);
    assert.ok(sc.ranks, f);
    runScenario({ ...preset, players: 400, season: { rounds: 20 } });
  }
  assert.throws(() => normalize({ about: { title: "x" } }), /about.title/);
});
