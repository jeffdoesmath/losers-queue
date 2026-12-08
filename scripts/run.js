#!/usr/bin/env node
// Runs scenario files and prints what happened.
//
//   node scripts/run.js examples/shapes/poisson.json
//   node scripts/run.js examples/shapes/*.json --out results/shapes.json
//
// A scenario file is a JSON object with only the settings that differ from the defaults in
// src/scenario.js. --out writes every report, keyed by file name, to one JSON file.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { runScenario, rankScale } from "../src/scenario.js";

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const out = outAt >= 0 ? args[outAt + 1] : null;
const files = args.filter((a, i) => a !== "--out" && i !== outAt + 1 || outAt < 0 && a !== "--out");
if (files.length === 0) {
  console.log("usage: node scripts/run.js scenario.json [more.json ...] [--out reports.json]");
  process.exit(1);
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const num = (x) => Math.round(x).toLocaleString("en-US");

function describeSkill(s, d) {
  const params = Object.entries(s).filter(([k]) => !["shape", "mean", "sd", "values"].includes(k)).map(([k, v]) => `${k} ${v}`);
  const shape = params.length ? `${s.shape} (${params.join(", ")})` : s.shape;
  // the spread as asked for, or as drawn (d)
  if (!d) return `skill ${shape}${s.mean !== undefined ? `, mean ${num(s.mean)}, sd ${num(s.sd)}` : ""}`;
  return `skill ${shape}: mean ${num(d.mean)}, sd ${num(d.sd)}, skewness ${d.skewness.toFixed(2)}${d.distinct < 1000 ? `, ${d.distinct} levels` : ""}`;
}

function describeRating(r) {
  if (r.system === "points") return `points ladder (${typeof r.rules === "string" ? r.rules : "own rules"}) from ${r.start}`;
  const start = r.start === "skill" ? "starting at true skill" : `everyone starting at ${r.start}`;
  if (r.system === "glicko2") return `Glicko-2, ${start}`;
  if (r.system === "openskill") return `OpenSkill, ${start}`;
  const k = typeof r.k === "object" ? "custom K" : r.k === "fide" ? "FIDE's K rules" : `K ${r.k}`;
  return `Elo, ${k}, ${start}${r.floor !== null ? `, floor ${r.floor}` : ""}`;
}

function describeRanks(k, system) {
  const last = k.tiers[k.tiers.length - 1];
  const tiers = `${k.tiers[0]} to ${last}, ${k.divisions} division${k.divisions > 1 ? "s" : ""} of ${k.pointsPerDivision} a tier`;
  if (k.bottom === undefined) return `${tiers}, over the ladder's points`;
  const placed = k.shares ? `tiers placed on the shares given, ${k.tiers[1]} from rating ${num(k.cutoffs[1])} and ${last} from ${num(k.top)}`
    : rankScale(k, system).even ? `0 points at rating ${num(k.bottom)}, ${last} from ${num(k.top)}`
      : `tiers starting at ratings ${k.cutoffs.map(num).join(", ")}`;
  if (k.shown === "rating") return `${tiers}; ${placed}; the rank is a band of the rating`;
  const loss = k.perLoss === null ? "" : `; LP +${k.perGame} / -${k.perLoss} when rank and rating agree`;
  return `${tiers}; ${placed}; ${k.start === "bottom" ? "everyone shown at 0 to start" : "shown where the rating is to start"}${loss}`;
}

function print(name, r) {
  const sc = r.scenario, m = sc.matchmaker;
  console.log(`\n${name}`);
  console.log(`  ${num(sc.players)} players; ${describeSkill(sc.skill, r.skills)}; ${sc.game.curve} win curve`);
  console.log(`  ${describeRating(sc.rating)}; ${m.type} matchmaker${m.type === "random" ? "" : `, window ${m.window}`}${m.type === "eomm" ? `, groups of ${m.group}` : ""}; ${sc.season.rounds} rounds${sc.season.warmup ? ` after ${sc.season.warmup} warm-up` : ""}`);
  for (const j of sc.joins) {
    const until = j.until === null ? "to the end" : `until round ${j.until}`;
    console.log(`  joining: ${j.label}, ${j.perRound} a round from round ${j.from} ${until}; ${describeSkill(j.skill)}; first rating ${j.rating ?? "a new player's"}`);
  }
  if (sc.activity) console.log(`  each player plays in ${pct(sc.activity.min)} to ${pct(sc.activity.max)} of rounds`);
  if (sc.about) console.log(`  ${sc.about.name}`);
  if (sc.ranks) console.log(`  ranks: ${describeRanks(sc.ranks, sc.rating.system)}`);
  if (sc.churn.leave) console.log(`  players quit for good: ${pct(sc.churn.base)} after a game, plus ${pct(sc.churn.perLoss)} for each loss in a row`);
  const dev = r.overTime[0].deviation !== undefined, pool = r.overTime[0].players !== undefined, floor = r.overTime[0].atFloor !== undefined;
  console.log(`   round${pool ? "  players  skill mean  rating mean" : ""}  sorts by skill  stronger wins  weakest tenth wins  rating 1st / 50th / 99th percentile  stretch  top 1% right${floor ? "  at the floor" : ""}${dev ? "  uncertainty" : ""}`);
  for (const c of r.overTime) {
    const counts = pool ? `  ${num(c.players).padStart(7)}  ${num(c.skillMean).padStart(10)}  ${num(c.ratingMean).padStart(11)}` : "";
    const weak = c.weakestTenthWins === null ? "" : pct(c.weakestTenthWins);
    let line = `  ${String(c.round).padStart(6)}${counts}  ${c.sortsBySkill.toFixed(3).padStart(14)}  ${pct(c.strongerWins).padStart(13)}  ${weak.padStart(18)}  ${`${num(c.ratingP1)} / ${num(c.ratingP50)} / ${num(c.ratingP99)}`.padEnd(35)}  ${c.ratingSlope.toFixed(2).padStart(7)}  ${pct(c.topRight).padStart(12)}`;
    if (floor) line += `  ${pct(c.atFloor).padStart(12)}`;
    console.log(dev ? `${line}  ${c.deviation}` : line);
  }
  if (sc.ranks) {
    const behind = r.overTime[0].rankBehind !== undefined;
    console.log(`   round  rank sorts by skill  median rank  top 1% by rank right${behind ? "  divisions below the rating" : ""}`);
    for (const c of r.overTime) {
      const line = `  ${String(c.round).padStart(6)}  ${c.rankSortsBySkill.toFixed(3).padStart(19)}  ${c.rankMedian.padEnd(11)}  ${pct(c.rankTopRight).padStart(20)}`;
      console.log(behind ? `${line}  ${c.rankBehind}` : line);
    }
  }
  console.log(`  the stronger player won ${pct(r.strongerWins)} of the season's games`);
  console.log(`  by skill tenth, weakest first: win rate ${r.bySkillDecile.map((d) => pct(d.winRate)).join(" ")}`);
  console.log(`                                 opponent's skill minus yours ${r.bySkillDecile.map((d) => d.opponentSkillGap).join(" ")}`);
  if (sc.ranks) {
    console.log(`  median rank by skill tenth: ${r.bySkillDecile.map((d) => d.rank).join(", ")}`);
    if (r.bySkillDecile[0].rankCaughtUp !== undefined) console.log(`  games until shown within a division of the rating, median by skill tenth: ${r.bySkillDecile.map((d) => d.rankCaughtUp ?? "-").join(" ")}`);
    const z = r.ranks.atZero;
    console.log(`  shown at 0 points at the end: ${pct(z.share)}${z.ratingBelow ? `, rated ${num(z.ratingBelow)} below where 0 points stands on average` : ""}`);
    const t = r.ranks.tiers;
    console.log(`  shown in each tier at the end: ${t.map((x) => `${x.tier} ${pct(x.shown)}`).join(", ")}`);
    if (t[0].byRating !== undefined) {
      const w = r.ranks.withinADivisionOfRating;
      // a rank that is a band of the rating is always where the rating puts it
      if (w) console.log(`  where their ratings would put them: ${t.map((x) => `${x.tier} ${pct(x.byRating)}`).join(", ")}`);
      console.log(`  where their skills would put them: ${t.map((x) => `${x.tier} ${pct(x.bySkill)}`).join(", ")}`);
      if (w) console.log(`  shown within a division of the rating: ${pct(w.atTheEnd)} at the end${w.gamesMedian !== null ? `; half of all players got there within ${w.gamesMedian} games` : ""}`);
    }
  }
  const s = r.streaks, c = s.coin;
  console.log(`  middle half: after exactly 5 wins ${pct(s.afterWins[4].rate)}, after 5 losses ${pct(s.afterLosses[4].rate)}; lose 8+ in a row ${pct(s.loseEightInARow)}${c ? ` (a coin over ${c.games} games: ${pct(c.loseEightInARow)})` : ""}`);
  console.log(`  middle half: 90%+ of the season below their starting rating ${pct(s.belowStart.atLeast90)}, 40-60% ${pct(s.belowStart.from40to60)}, never back at it ${pct(s.neverBack)}${c ? ` (a coin: ${pct(c.belowStart.atLeast90)}, ${pct(c.belowStart.from40to60)}, ${pct(c.neverBack)})` : ""}`);
  console.log(`  opponent's rating minus yours after 3+ losses in a row ${s.opponentGap.afterThreeLosses}, after 3+ wins ${s.opponentGap.afterThreeWins}`);
  if (r.matchGap) console.log(`  paired players' ratings ${r.matchGap.median} apart in the median game, ${r.matchGap.p90} at the 90th percentile`);
  if (r.leash) console.log(`  ratings wander ${r.leash.sd} points around where skill puts them, and a gap halves in ${r.leash.halfLife} games`);
  const t = r.topOnePercent;
  console.log(`  players who were in the top 1% by rating in some round: ${num(t.heldBy)}${t.shown ? `; by shown rank: ${num(t.shown.heldBy)}` : ""}${t.gamesMedian !== undefined ? `; median games of the top 1% at the end ${t.gamesMedian}${t.shown ? ` (by shown rank ${t.shown.gamesMedian})` : ""}` : ""}`);
  if (r.pointsByTier) {
    console.log("  points ladder, tier by tier: a win pays / a loss costs, the win rate that stands still, points a game at 50%");
    for (const x of r.pointsByTier) console.log(`    ${x.tier.padEnd(9)} +${x.win} / -${x.loss}  ${pct(x.standStill).padStart(6)}  ${x.perGameAtHalf > 0 ? "+" : ""}${x.perGameAtHalf.toFixed(2)}`);
  }
  if (r.improvement) {
    console.log(`  by how much their own skill rose (the pool's average: ${r.improvement.poolSkillChange})`);
    for (const g of r.improvement.byThird) console.log(`    ${g.improved.padEnd(6)} skill ${g.skillChange >= 0 ? "+" : ""}${g.skillChange}, rating ${g.ratingChange >= 0 ? "+" : ""}${g.ratingChange}, win rate ${pct(g.winRate)}, after 5 wins ${pct(g.afterFiveWins)}, after 5 losses ${pct(g.afterFiveLosses)}, never back ${pct(g.neverBack)}`);
  }
  if (r.frozen) {
    console.log(`  frozen players: ${num(r.frozen.players)}; ${r.frozen.startedTopOnePercent} of them in the top 1% by skill at the start. Share of the pool above those, by skill / by rating${sc.ranks ? " / their median rank" : ""}:`);
    for (const f of r.frozen.overTime) console.log(`    round ${String(f.round).padStart(5)}: ${pct(f.aboveBySkill)} / ${pct(f.aboveByRating)}${f.rank ? ` / ${f.rank}` : ""}`);
  }
  if (r.settled) console.log(`  settled uncertainty ${r.settled.deviation}: a win between equals moves ${r.settled.winMoves.toFixed(1)} points, like Elo with K ${r.settled.likeEloK}`);
  console.log(`  expected quits per 1,000 games ${r.quitsPer1000Games}; the top 1% by rating who are top 1% by skill ${pct(r.topOnePercentRight)}`);
  const p = r.population;
  if (!p) return;
  const g = p.gamesPerPlayer;
  console.log(`  pool: ${num(p.start)} at the start, ${num(p.joined)} joined, ${num(p.left)} left, ${num(p.end)} at the end; games per player ${g.p10} / ${g.p50} / ${g.p90} (10th / 50th / 90th percentile)`);
  for (const c of p.cohorts) {
    if (c.players === 0) continue;
    console.log(`  ${c.label}: ${num(c.players)} players, average skill ${num(c.skillMean)}, ${num(c.left)} left; median ${c.gamesMedian} games; won ${pct(c.winRate)}; lopsided games ${pct(c.lopsidedGames)}`);
    if (p.cohorts.filter((x) => x.players > 0).length > 1) {
      console.log(`    against ${c.against.filter((v) => v.games > 0).map((v) => `${v.label}: ${num(v.games)} games, won ${pct(v.winRate)}, lopsided ${pct(v.lopsidedGames)}`).join("; ")}`);
    }
    if (!c.ratingMinusSkill) continue;
    const gaps = c.ratingMinusSkill.filter((x) => x.players > 0).map((x) => `${x.games}: ${x.mean > 0 ? "+" : ""}${x.mean}`).join(", ");
    console.log(`    rating minus skill after n games ${gaps}`);
    console.log(`    came within ${c.placed.within} of their skill: ${pct(c.placed.share)}${c.placed.gamesMedian !== null ? `, half of them within ${c.placed.gamesMedian} games` : ""}`);
    if (c.rankMinusSkill) console.log(`    shown rank minus where their skill belongs, in divisions, after n games ${c.rankMinusSkill.filter((x) => x.players > 0).map((x) => `${x.games}: ${x.divisions > 0 ? "+" : ""}${x.divisions}`).join(", ")}`);
    if (c.rankPlaced) console.log(`    shown within ${c.rankPlaced.within} points of where their skill belongs (${c.placed.within} rating points): ${pct(c.rankPlaced.share)}${c.rankPlaced.gamesMedian !== null ? `, half of them within ${c.rankPlaced.gamesMedian} games` : ""}`);
  }
}

const reports = {};
for (const file of files) {
  const scenario = JSON.parse(readFileSync(file, "utf8"));
  const name = basename(file, ".json");
  reports[name] = runScenario(scenario);
  print(file, reports[name]);
}
if (out) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(reports, null, 2) + "\n");
  console.log(`\nwrote ${out}`);
}
