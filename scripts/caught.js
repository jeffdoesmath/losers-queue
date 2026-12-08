#!/usr/bin/env node
// Can one player tell two matchmakers apart from their own history? Plays a baseline scenario and a suspect
// one, and for each history length gives the share of the suspect's players (the middle half by skill)
// whose history crosses a line that only 5% of the baseline's players cross. With nothing going on, 5%
// would be caught by chance.
//
//   node scripts/caught.js examples/eomm/fair.json examples/eomm/eomm.json
//   node scripts/caught.js base.json suspect.json [base2.json suspect2.json ...] --out results/caught.json
//
// Two statistics, each from one player's own games:
//   results only:      win rate after a loss minus win rate after a win
//   opponents' ratings: average (opponent's rating - yours) after a win minus the same after a loss
// Both scenarios are played for as many rounds as the longest history (--games, default 50,100,300,1000).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { runScenario } from "../src/scenario.js";
import { middleHalf } from "../src/stats.js";

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const out = flag("--out");
const lengths = (flag("--games") ?? "50,100,300,1000").split(",").map(Number);
if (args.length === 0 || args.length % 2) {
  console.log("usage: node scripts/caught.js base.json suspect.json [more pairs ...] [--games 50,100,300,1000] [--out caught.json]");
  process.exit(1);
}

/** The first n games of a history. */
const firstGames = (h, n) => ({ ...h, won: h.won.subarray(0, n), rating: h.rating.subarray(0, n + 1), oppRating: h.oppRating.subarray(0, n) });

/** Results only: win rate after a loss minus win rate after a win. */
function afterLossMinusAfterWin(h) {
  let wl = 0, nl = 0, ww = 0, nw = 0;
  for (let t = 1; t < h.won.length; t++) {
    if (h.won[t - 1]) { nw++; ww += h.won[t]; } else { nl++; wl += h.won[t]; }
  }
  return wl / nl - ww / nw;
}

/** Opponents' ratings: how much higher-rated your opponents are after a win than after a loss. */
function harderAfterWins(h) {
  let sw = 0, nw = 0, sl = 0, nl = 0;
  for (let t = 1; t < h.won.length; t++) {
    const gap = h.oppRating[t] - h.rating[t];
    if (h.won[t - 1]) { nw++; sw += gap; } else { nl++; sl += gap; }
  }
  return sw / nw - sl / nl;
}

const quantile = (xs, q) => { const s = Float64Array.from(xs).sort(); return s[Math.floor(q * (s.length - 1))]; };
const r3 = (x) => Math.round(x * 1000) / 1000;

function play(file) {
  const scenario = JSON.parse(readFileSync(file, "utf8"));
  const rounds = Math.max(...lengths);
  return middleHalf(runScenario({ ...scenario, season: { ...scenario.season, rounds } }, { histories: true }).histories);
}

const results = {};
for (let i = 0; i < args.length; i += 2) {
  const [baseFile, suspectFile] = [args[i], args[i + 1]];
  const name = `${basename(suspectFile, ".json")} against ${basename(baseFile, ".json")}`;
  const base = play(baseFile), suspect = play(suspectFile);
  results[name] = lengths.map((n) => {
    const row = { games: n };
    for (const [key, stat] of [["resultsOnly", afterLossMinusAfterWin], ["opponentsRatings", harderAfterWins]]) {
      const line = quantile(base.map((h) => stat(firstGames(h, n))), 0.95);
      row[key] = r3(suspect.filter((h) => stat(firstGames(h, n)) > line).length / suspect.length);
    }
    return row;
  });
  console.log(`\n${name}: share caught, by games in the history`);
  for (const r of results[name]) console.log(`  ${String(r.games).padStart(5)} games: from results ${(100 * r.resultsOnly).toFixed(1)}%, from opponents' ratings ${(100 * r.opponentsRatings).toFixed(1)}%`);
}
if (out) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(results, null, 2) + "\n");
  console.log(`\nwrote ${out}`);
}
