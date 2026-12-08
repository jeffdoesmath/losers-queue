// A scenario is a plain object, so it can be saved as JSON, shared as a link or kept in a list of presets.
// It names a population, how games are decided, a rating system, a matchmaker and a season. runScenario
// plays the season and returns a report. Every setting has a default (DEFAULTS); give only what changes.
//
//   import { runScenario } from "./src/scenario.js";
//   const report = runScenario({ skill: { shape: "poisson", lambda: 4 }, season: { rounds: 500 } });

import { simulate } from "./sim.js";
import { fair, random, eomm } from "./matchmaking.js";
import { skillSampler, skillQuantile, describe, SHAPES, SHAPE_SETTINGS } from "./skills.js";
import { curve as curveNamed, CURVES } from "./curves.js";
import { pointsLadder, FOR_HONOR_DUEL, standStill, drift } from "./points.js";
import { eloSystem, glicko2, openSkill } from "./ratings.js";
import { streakChurn, quitsPerGame, nextRun } from "./churn.js";
import { ladder } from "./ladder.js";
import { LEAGUE_RANKS, FOR_HONOR_RANKS, LEAGUE_PLACEMENT, rankName, tierOf, topPoints, tierScale } from "./ranks.js";
import { spearman, winRateAfterStreak, longestLosingRun, middleHalf, shareBelowStart, leash } from "./stats.js";
import { notBackYet, timeAbove, losingStreakChance } from "./walk.js";

export const DEFAULTS = {
  /** the starting pool's size; made even */
  players: 5000,
  /** how true skill is spread (skills.js); mean and sd in rating points */
  skill: { shape: "normal", mean: 1500, sd: 300 },
  /** players who arrive during the season, after the warm-up: a list of streams (JOIN_SETTINGS), such as
   *  a steady trickle of newcomers or smurfs, or a wave on a free weekend */
  joins: [],
  /** how often each player plays: null for every round, or { min, max }: each player's chance of playing
   *  in a round is drawn between min and max, evenly on a log scale, so there are as many players who play
   *  in 10-20% of rounds as in 50-100% */
  activity: null,
  /** players getting better as they play (see sim.js): `learning` is { gain, gainSd, tau, played } or null,
   *  `basePerGame` is what the whole base gains each round, `frozen` the share who stop improving */
  improvement: { learning: null, basePerGame: 0, frozen: 0 },
  /** how a skill gap turns into a win (curves.js) */
  game: { curve: "logistic" },
  /** elo, glicko2, openskill or points; see RATING_SETTINGS for what each takes. start is "skill"
   *  (everyone starts rated at their true skill, with the uncertainty of a settled player: a season in
   *  progress) or a number (everyone starts there as a new player: a new game or a full reset) */
  rating: { system: "elo", k: 32, start: "skill", floor: null },
  /** the ranks players see: null for none, or tiers and divisions over points (RANK_SETTINGS). Under elo,
   *  glicko2 and openskill the points are LP on top of the hidden rating, which the matchmaker still uses;
   *  under points they are the ladder's own points */
  ranks: null,
  /** fair: pair players close in rating; `window` is the spread, in rating points, of the noise on the
   *  sort (paired players end up about that far apart). random: ignore ratings. eomm: pick the pairing in
   *  each `group` of nearby players that keeps expected quits lowest (matchmaking.js) */
  matchmaker: { type: "fair", window: 50, group: 8 },
  /** rounds played before the report starts, then rounds reported. Each round everyone in the pool plays
   *  one game, or, with `activity`, everyone who shows up */
  season: { warmup: 0, rounds: 300 },
  /** chance of quitting after a game: base, plus perLoss for each loss in a row (churn.js). Used to count
   *  expected quits, and by EOMM to choose pairings. With `leave` true, players who quit are gone for good
   *  (during the season, not the warm-up); otherwise nobody actually leaves */
  churn: { base: 0.02, perLoss: 0.01, leave: false },
  seed: 1,
};

/** Each rating system's settings and their defaults. */
export const RATING_SETTINGS = {
  /** k: a number, "fide" (40 for 30 games, then 20, then 10 once at 2400) or { first, firstGames, then,
   *  top, topAt }. floor: the lowest rating allowed, or null */
  elo: { k: 32, start: "skill", floor: null },
  /** deviation: the starting RD, or null for the usual (350 new, about 60 settled). tau, volatility and
   *  minDeviation as in Glickman's paper and ratings.js */
  glicko2: { start: "skill", deviation: null, tau: 0.5, volatility: 0.06, minDeviation: 0 },
  /** deviation: the starting sigma in rating points, or null for the usual (246 new, about 43 settled) */
  openskill: { start: "skill", deviation: null },
  /** rules: "forHonorDuel" or { win, lossByRank, rankSize, top, streakBonus, streakAfter } (points.js);
   *  start: points everyone starts with */
  points: { rules: "forHonorDuel", start: 0 },
};

/** Visible ranks and their defaults: League's over a hidden rating, For Honor's over a points ladder.
 *  `tiers` lowest first, the last one open-ended; `divisions` per tier and `pointsPerDivision`;
 *  `divisionNames` lowest first, or null for Roman numerals counting down (IV, III, II, I).
 *  Over a rating only, where the tiers sit, in one of three ways: `shares`, the share of players in each
 *  tier (any units; a game's published rank distribution), puts the tier boundaries where a pool rated at
 *  its true skill would hold those shares; `cutoffs` gives the rating where each tier starts; or `bottom`
 *  (the rating at 0 points) and `top` (where the last tier starts) space the tiers evenly (null: where
 *  League puts them on a normal spread, 2.054 sd below and 2.366 sd above the average skill). Whichever is
 *  given, the others are filled in.
 *  `shown` is "points" (LP or RR on top of the rating, which the matchmaker still uses) or "rating" (the
 *  rank is a band of the rating itself, as in Rocket League). With points: `start` is "rating" (shown where
 *  the rating says) or "bottom" (everyone shown at 0 with the rating kept: a visible reset); `perGame`,
 *  `perLoss`, `pull`, `min` and `max` set the points a game moves (ladder.js): perGame for a win and
 *  perLoss (null: the same) for a loss when rank and rating agree, plus `pull` of the gap toward the
 *  rating, kept between min and max. */
export const RANK_SETTINGS = {
  hidden: {
    ...LEAGUE_RANKS, divisionNames: null, shares: null, cutoffs: null, bottom: null, top: null,
    shown: "points", start: "rating", perGame: 20, perLoss: null, pull: 0.05, min: 5, max: 35,
  },
  points: { ...FOR_HONOR_RANKS, divisionNames: null },
};

/** A stream of joining players and its defaults. `perRound` players arrive at the start of each round from
 *  `from` (0 = the first round of the season) up to, not including, `until` (null: to the end); a fraction
 *  spreads them out, so 0.25 is one every 4 rounds. `skill` changes the starting pool's spread setting by
 *  setting (give a `shape` to start from that shape's defaults). Each joiner is a new player: their first
 *  rating is `rating`, or by default where a new player starts (rating.start when it is a number, else
 *  the starting pool's average skill), with the rating system's new-player uncertainty. */
export const JOIN_SETTINGS = { label: null, perRound: 1, skill: {}, rating: null, from: 0, until: null };

const STARTING_POOL = "starting pool";

/** Where a preset's settings come from. Not a setting: the simulator ignores it, and the page shows it.
 *  `name`; `sourced` and `assumed`, lists of what the sources say and what the preset had to guess;
 *  `sources`, links. */
const ABOUT = ["name", "sourced", "assumed", "sources"];
/** the LP settings, which a rank that is a band of the rating has no use for */
export const LP_SETTINGS = ["start", "perGame", "perLoss", "pull", "min", "max"];

const ALLOWED = {
  skill: ["shape", "mean", "sd", ...new Set(Object.values(SHAPE_SETTINGS).flatMap(Object.keys))],
  improvement: Object.keys(DEFAULTS.improvement),
  game: Object.keys(DEFAULTS.game),
  rating: ["system", ...new Set(Object.values(RATING_SETTINGS).flatMap(Object.keys))],
  matchmaker: Object.keys(DEFAULTS.matchmaker),
  season: Object.keys(DEFAULTS.season),
  churn: Object.keys(DEFAULTS.churn),
};

const RULES = { forHonorDuel: FOR_HONOR_DUEL };

/** Checks a skill spread's settings against its shape and fills in the shape's defaults. */
function skillSpec(skill, where) {
  if (!SHAPES.includes(skill.shape)) throw new Error(`unknown ${where} shape "${skill.shape}"; use one of ${SHAPES.join(", ")}`);
  for (const k of Object.keys(skill)) {
    if (!ALLOWED.skill.includes(k)) throw new Error(`unknown setting "${where}.${k}"; ${where} takes ${ALLOWED.skill.join(", ")}`);
    if (k !== "shape" && k !== "mean" && k !== "sd" && !(k in SHAPE_SETTINGS[skill.shape])) {
      throw new Error(`${where}.${k} doesn't apply to the ${skill.shape} shape`);
    }
  }
  const out = { ...SHAPE_SETTINGS[skill.shape], ...skill };
  if (skill.shape === "list") { delete out.mean; delete out.sd; }
  return out;
}

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

/**
 * Fills in defaults and checks every setting, so a typo is an error instead of being ignored.
 * @param {object} [given]
 */
export function normalize(given = {}) {
  for (const key of Object.keys(given)) {
    if (!(key in DEFAULTS) && key !== "about") throw new Error(`unknown setting "${key}"; settings are ${Object.keys(DEFAULTS).join(", ")}`);
  }
  const out = { ...DEFAULTS };
  if (given.about !== undefined) {
    const ab = given.about;
    if (!isObject(ab)) throw new Error('"about" must be an object');
    for (const [k, v] of Object.entries(ab)) {
      if (!ABOUT.includes(k)) throw new Error(`unknown setting "about.${k}"; about takes ${ABOUT.join(", ")}`);
      if (k === "name" ? typeof v !== "string" : !(Array.isArray(v) && v.every((x) => typeof x === "string"))) {
        throw new Error(k === "name" ? "about.name must be text" : `about.${k} must be a list of text`);
      }
    }
    out.about = ab;
  }
  for (const [section, keys] of Object.entries(ALLOWED)) {
    const g = given[section] ?? {};
    if (!isObject(g)) throw new Error(`"${section}" must be an object`);
    for (const k of Object.keys(g)) {
      if (!keys.includes(k)) throw new Error(`unknown setting "${section}.${k}"; ${section} takes ${keys.join(", ")}`);
    }
    out[section] = { ...DEFAULTS[section], ...g };
  }
  if (given.players !== undefined) out.players = given.players;
  if (given.seed !== undefined) out.seed = given.seed;

  const { rating, matchmaker, season, game, churn } = out;
  out.skill = skillSpec(out.skill, "skill");
  if (!(game.curve in CURVES)) throw new Error(`unknown win curve "${game.curve}"; use one of ${Object.keys(CURVES).join(", ")}`);

  const system = rating.system;
  if (!(system in RATING_SETTINGS)) throw new Error(`unknown rating system "${system}"; use one of ${Object.keys(RATING_SETTINGS).join(", ")}`);
  const givenRating = given.rating ?? {};
  for (const k of Object.keys(givenRating)) {
    if (k !== "system" && !(k in RATING_SETTINGS[system])) throw new Error(`rating.${k} doesn't apply to ${system}; ${system} takes ${Object.keys(RATING_SETTINGS[system]).join(", ")}`);
  }
  out.rating = { system, ...RATING_SETTINGS[system], ...givenRating };
  const r = out.rating;
  if (system === "points") {
    if (!Number.isFinite(r.start)) throw new Error("a points ladder starts everyone at a number of points: give rating.start a number");
    if (typeof r.rules === "string" && !(r.rules in RULES)) {
      throw new Error(`unknown points rules "${r.rules}"; use one of ${Object.keys(RULES).join(", ")} or give the rules`);
    }
  } else if (!(r.start === "skill" || Number.isFinite(r.start))) {
    throw new Error('rating.start must be "skill" or a number');
  }
  if (system === "elo" && !(typeof r.k === "number" || r.k === "fide" || (r.k && typeof r.k === "object"))) {
    throw new Error('rating.k must be a number, "fide", or { first, firstGames, then, top, topAt }');
  }

  if (!["fair", "random", "eomm"].includes(matchmaker.type)) throw new Error(`unknown matchmaker "${matchmaker.type}"; use fair, random or eomm`);
  if (!(Number.isInteger(out.players) && out.players >= 2)) throw new Error("players must be a whole number, at least 2");
  if (!(Number.isInteger(season.rounds) && season.rounds >= 1)) throw new Error("season.rounds must be a whole number, at least 1");
  if (!(Number.isInteger(season.warmup) && season.warmup >= 0)) throw new Error("season.warmup must be a whole number, 0 or more");
  if (typeof churn.leave !== "boolean") throw new Error("churn.leave must be true or false");

  const joins = given.joins ?? [];
  if (!Array.isArray(joins)) throw new Error('"joins" must be a list of streams, like [{ "perRound": 2 }]');
  const poolSkill = out.skill, labels = new Set([STARTING_POOL]);
  out.joins = joins.map((s, i) => {
    const where = `joins[${i}]`;
    if (!isObject(s)) throw new Error(`${where} must be an object`);
    for (const k of Object.keys(s)) {
      if (!(k in JOIN_SETTINGS)) throw new Error(`unknown setting "${where}.${k}"; a stream takes ${Object.keys(JOIN_SETTINGS).join(", ")}`);
    }
    const j = { ...JOIN_SETTINGS, ...s };
    j.label ??= joins.length === 1 ? "joiners" : `joiners ${i + 1}`;
    if (typeof j.label !== "string" || labels.has(j.label)) throw new Error(`${where}.label must be a name no other group has`);
    labels.add(j.label);
    if (!(Number.isFinite(j.perRound) && j.perRound >= 0)) throw new Error(`${where}.perRound must be a number, 0 or more`);
    if (!(Number.isInteger(j.from) && j.from >= 0)) throw new Error(`${where}.from must be a whole number, 0 or more`);
    if (!(j.until === null || (Number.isInteger(j.until) && j.until > j.from))) throw new Error(`${where}.until must be null or a whole number after from`);
    if (!(j.rating === null || Number.isFinite(j.rating))) throw new Error(`${where}.rating must be null or a number`);
    if (!isObject(j.skill)) throw new Error(`${where}.skill must be an object`);
    // the pool's spread, changed setting by setting; a different shape starts from that shape's defaults
    const shape = j.skill.shape ?? poolSkill.shape;
    const base = shape === poolSkill.shape ? poolSkill : { shape, mean: poolSkill.mean ?? 1500, sd: poolSkill.sd ?? 300 };
    j.skill = skillSpec({ ...base, ...j.skill, shape }, `${where}.skill`);
    return j;
  });

  const a = given.activity ?? null;
  if (a !== null) {
    if (!isObject(a)) throw new Error('"activity" must be null or { "min": ..., "max": ... }');
    for (const k of Object.keys(a)) if (k !== "min" && k !== "max") throw new Error(`unknown setting "activity.${k}"; activity takes min, max`);
    const { min, max = 1 } = a;
    if (!(min > 0 && min <= max && max <= 1)) throw new Error("activity needs 0 < min <= max <= 1");
    out.activity = { min, max };
  }

  const rk = given.ranks ?? null;
  if (rk !== null) {
    if (!isObject(rk)) throw new Error('"ranks" must be null or an object, such as {} for League\'s ranks');
    const kind = system === "points" ? "points" : "hidden";
    for (const k of Object.keys(rk)) {
      if (!(k in RANK_SETTINGS[kind])) {
        throw new Error(kind === "points" && k in RANK_SETTINGS.hidden
          ? `ranks.${k} doesn't apply to a points ladder: its points are the rank`
          : `unknown setting "ranks.${k}"; ranks take ${Object.keys(RANK_SETTINGS[kind]).join(", ")}`);
      }
    }
    const v = { ...RANK_SETTINGS[kind], ...rk };
    if (!(Array.isArray(v.tiers) && v.tiers.length >= 2 && v.tiers.every((t) => typeof t === "string"))) throw new Error("ranks.tiers must be a list of at least two names");
    if (!(Number.isInteger(v.divisions) && v.divisions >= 1)) throw new Error("ranks.divisions must be a whole number, at least 1");
    if (!(v.pointsPerDivision > 0)) throw new Error("ranks.pointsPerDivision must be positive");
    if (!(v.divisionNames === null || (Array.isArray(v.divisionNames) && v.divisionNames.length === v.divisions))) {
      throw new Error("ranks.divisionNames must be null or one name per division, lowest first");
    }
    if (kind === "hidden") {
      if (v.shown !== "points" && v.shown !== "rating") throw new Error('ranks.shown must be "points" (LP over the rating) or "rating" (the rank is a band of the rating)');
      if (v.shown === "rating") {
        for (const k of LP_SETTINGS) if (k in rk) throw new Error(`ranks.${k} sets LP, which a rank shown as a band of the rating doesn't have`);
      }
      Object.assign(v, placeTiers(v, rk, out.skill));
      if (v.start !== "rating" && v.start !== "bottom") throw new Error('ranks.start must be "rating" or "bottom"');
      if (!(v.perGame > 0 && v.pull >= 0 && v.min >= 0 && v.max >= v.min)) throw new Error("ranks needs perGame > 0, pull >= 0 and 0 <= min <= max");
      if (!(v.perLoss === null || v.perLoss > 0)) throw new Error("ranks.perLoss must be null (the same as perGame) or a positive number");
    }
    out.ranks = v;
  }
  return out;
}

const tenth = (x) => Math.round(x * 10) / 10;

/**
 * Where a rating scale's tiers start, from whichever of shares, cutoffs or bottom and top was given; the
 * rest are filled in to match, and an error says so if two given ones disagree.
 * @returns {{ shares: number[] | null, cutoffs: number[], bottom: number, top: number }}
 */
function placeTiers(v, rk, skill) {
  const n = v.tiers.length;
  const given = (k) => rk[k] !== undefined && rk[k] !== null;
  let cutoffs;
  if (given("shares")) {
    const s = v.shares;
    if (!(Array.isArray(s) && s.length === n && s.every((x) => Number.isFinite(x) && x > 0))) {
      throw new Error(`ranks.shares must be one positive number per tier (${n}), lowest first`);
    }
    // the tier boundaries are the skills below which each running total of the shares lies
    const total = s.reduce((a, b) => a + b, 0), q = skillQuantile(skill);
    let run = 0;
    const inner = s.slice(0, -1).map((x) => tenth(q((run += x) / total)));
    // 0 points sits as far below the second tier as that tier is wide (one sd with only two tiers)
    const below = n > 2 ? inner[1] - inner[0] : skill.sd ?? 300;
    cutoffs = [tenth(inner[0] - below), ...inner];
    if (!cutoffs.every((c, i) => i === 0 || c > cutoffs[i - 1])) {
      throw new Error(`ranks.shares put two tiers at the same skill on this ${skill.shape} spread; merge the smallest tiers`);
    }
    if (given("cutoffs") && JSON.stringify(rk.cutoffs) !== JSON.stringify(cutoffs)) throw new Error("ranks.cutoffs and ranks.shares disagree: give one");
  } else if (given("cutoffs")) {
    cutoffs = v.cutoffs;
    if (!(Array.isArray(cutoffs) && cutoffs.length === n && cutoffs.every((c, i) => Number.isFinite(c) && (i === 0 || c > cutoffs[i - 1])))) {
      throw new Error(`ranks.cutoffs must be one rating per tier (${n}), where each tier starts, rising`);
    }
  } else {
    // where League's ranks sit on the starting pool's spread
    let { mean, sd } = skill;
    if (skill.shape === "list") {
      const xs = skill.values;
      mean = xs.reduce((a, b) => a + b, 0) / xs.length;
      sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    }
    const bottom = v.bottom ?? Math.round(mean + LEAGUE_PLACEMENT.bottom * sd);
    const top = v.top ?? Math.round(mean + LEAGUE_PLACEMENT.top * sd);
    if (!(Number.isFinite(bottom) && Number.isFinite(top) && top > bottom)) throw new Error("ranks.top must be a rating above ranks.bottom");
    return { shares: null, cutoffs: v.tiers.map((_, t) => tenth(bottom + ((top - bottom) * t) / (n - 1))), bottom, top };
  }
  for (const [k, value] of [["bottom", cutoffs[0]], ["top", cutoffs[n - 1]]]) {
    if (given(k) && rk[k] !== value) throw new Error(`ranks.${k} disagrees with the tiers placed by ranks.${given("shares") ? "shares" : "cutoffs"}: leave it out`);
  }
  return { shares: v.shares, cutoffs, bottom: cutoffs[0], top: cutoffs[n - 1] };
}

/**
 * Points and ratings for a scenario's ranks: `toPoints(rating)` is where a rating sits on the ladder's
 * points, `toRating(points)` the way back. Over a points ladder both are the identity.
 * @param {object} rk normalized ranks
 * @param {string} system the rating system
 */
export function rankScale(rk, system) {
  if (system === "points") return { toPoints: (r) => r, toRating: (p) => p, scale: 1, even: true };
  const scale = topPoints(rk) / (rk.top - rk.bottom);
  const step = (rk.top - rk.bottom) / (rk.tiers.length - 1);
  // evenly spaced tiers use the straight line, as before cutoffs existed, so old results don't move
  const even = rk.shares === null && rk.cutoffs.every((c, t) => Math.abs(c - (rk.bottom + t * step)) <= 0.051);
  if (even) return { toPoints: (r) => (r - rk.bottom) * scale, toRating: (p) => rk.bottom + p / scale, scale, even };
  return { ...tierScale(rk.cutoffs, rk.divisions * rk.pointsPerDivision), scale, even };
}

/**
 * How a scenario's ranks read: the points and rank shown for a player, and, over a rating, the points a
 * rating (or a skill) would be shown at once the rank had caught up with it. `layer` is true when the
 * shown points are LP on top of the rating (ladder.js), `rated` when there is a rating at all.
 */
function rankView(rk, system) {
  const rated = system !== "points";
  const layer = rated && rk.shown === "points";
  const { toPoints, toRating, scale } = rankScale(rk, system);
  const implied = (rating) => Math.max(0, toPoints(rating));
  return {
    rated, layer, scale, toPoints, toRating, perDivision: rk.pointsPerDivision, name: rankName(rk), tier: tierOf(rk),
    shown: (p) => (layer ? p.points : rated ? implied(p.rating) : p.rating),
    /** the shown points through a history */
    shownIn: (h) => (layer ? h.points : rated ? h.rating.map(implied) : h.rating),
    implied,
  };
}

const CHECKPOINTS = [1, 5, 10, 25, 50, 100, 200, 300, 500, 1000, 2000, 5000, 10000];
const r4 = (x) => Math.round(x * 10000) / 10000;
/** a game where one side is this much better: the stronger side wins about 91% under the logistic curve */
const LOPSIDED = 400;
/** how close a rating has to come to true skill for a player to count as placed */
const PLACED = 100;

/**
 * Plays the season and reports on it. With `{ histories: true }` the per-player histories come back too
 * (large: one entry per player per game). `onRound(round, players, shownAsRating)` is called after every
 * reported round with the players in the pool (each with `id`, `skill`, `rating`, and `cohort` for
 * joiners); `shownAsRating(p)` gives the rating a player's shown rank stands for, or null without ranks.
 * The browser page uses it to draw the season as it runs.
 * @param {object} given a scenario; missing settings take DEFAULTS
 */
export function runScenario(given = {}, { histories = false, onRound = undefined } = {}) {
  const sc = normalize(given);
  const winChance = curveNamed(sc.game.curve);
  const churn = streakChurn(sc.churn);
  const mm = sc.matchmaker.type === "random" ? random()
    : sc.matchmaker.type === "eomm" ? eomm({ churn, group: sc.matchmaker.group, jitter: sc.matchmaker.window })
      : fair({ jitter: sc.matchmaker.window });
  let pairs = [], everyone = [];
  const matchmaker = (pool, ps, rand) => { everyone = ps; return (pairs = mm(pool, ps, rand)); };

  const { warmup, rounds } = sc.season;
  const changing = sc.joins.length > 0 || sc.churn.leave;
  const checkpoints = [...CHECKPOINTS.filter((g) => g < rounds), rounds];
  const overTime = [];
  let strongerSum = 0, strongerGames = 0, seasonSum = 0, seasonGames = 0;

  const rt = sc.rating;
  const { improvement } = sc;
  const skillMoves = Boolean(improvement.learning) || improvement.basePerGame !== 0 || improvement.frozen > 0;
  const floor = rt.system === "elo" ? rt.floor : null;
  // the weakest tenth by skill (players below `weakest`): their games and wins since the last checkpoint
  let weakest = null, weakGames = 0, weakWins = 0;
  // everyone who was in the top 1% by rating, and by shown rank, in some round of the season
  const heldTop = new Set(), heldTopShown = new Set();
  // frozen players who were in the top 1% by skill in the first round, and where they stood at checkpoints
  let frozenIds = null;
  const frozenOverTime = [];
  const newRating = rt.system === "points" || Number.isFinite(rt.start) ? rt.start : (sc.skill.mean ?? 1500);
  const view = sc.ranks ? rankView(sc.ranks, rt.system) : null;
  const shownAsRating = !view ? () => null : view.layer ? (p) => view.toRating(p.points) : (p) => p.rating;
  /** rank columns for the over-time table */
  const rankNow = (ps) => {
    const shown = ps.map(view.shown);
    return {
      rankSortsBySkill: r4(spearman(ps.map((p) => p.skill), shown)),
      rankMedian: view.name(median(shown)),
      // how far below where the rating says the shown rank sits, in divisions, on average
      ...(view.layer ? { rankBehind: Math.round((10 * ps.reduce((a, p) => a + view.implied(p.rating) - p.points, 0)) / ps.length / view.perDivision) / 10 + 0 } : {}),
    };
  };
  const opts = {
    players: sc.players, warmup, rounds, seed: sc.seed, matchmaker,
    skill: (rand) => skillSampler(sc.skill, rand),
    curve: winChance,
    observe(t, ps) {
      const g = t - warmup + 1;
      if (g < 1) return;
      for (const [a, b] of pairs) {
        const s = winChance(Math.abs(everyone[a].skill - everyone[b].skill));
        strongerSum += s; seasonSum += s;
      }
      strongerGames += pairs.length; seasonGames += pairs.length;
      if (weakest === null || skillMoves || changing) weakest = cutAt(ps.map((p) => p.skill), Math.floor(ps.length / 10));
      for (const [a, b] of pairs) {
        for (const p of [everyone[a], everyone[b]]) if (p.skill < weakest) { weakGames++; if (p.run > 0) weakWins++; }
      }
      const top = Math.max(1, Math.round(ps.length / 100));
      for (const id of topIds(ps, (p) => p.rating, top)) heldTop.add(id);
      if (view) for (const id of topIds(ps, view.shown, top)) heldTopShown.add(id);
      if (improvement.frozen > 0 && frozenIds === null) {
        const cut = cutAt(ps.map((p) => p.skill), ps.length - top);
        frozenIds = ps.filter((p) => p.frozen && p.skill >= cut).map((p) => p.id);
      }
      if (onRound) onRound(g, ps, shownAsRating);
      if (!checkpoints.includes(g)) return;
      const ratings = ps.map((p) => p.rating);
      const d = describe(ratings);
      const deviation = ps[0]?.deviation !== undefined ? Math.round(ps.reduce((a, p) => a + p.deviation, 0) / ps.length) : undefined;
      overTime.push({
        round: g,
        ...(changing ? { players: ps.length, skillMean: Math.round(ps.reduce((a, p) => a + p.skill, 0) / ps.length) } : {}),
        ...(deviation !== undefined ? { deviation } : {}),
        sortsBySkill: r4(spearman(ps.map((p) => p.skill), ratings)),
        strongerWins: r4(strongerSum / strongerGames),
        ratingMean: Math.round(d.mean), ratingSd: Math.round(d.sd),
        ratingP1: Math.round(d.p1), ratingP50: Math.round(d.p50), ratingP99: Math.round(d.p99),
        ...(view ? rankNow(ps) : {}),
        ratingSlope: r4(slope(ps.map((p) => p.skill), ratings)),
        topRight: r4(topRight(ps.map((p) => p.skill), ratings)),
        ...(view ? { rankTopRight: r4(topRight(ps.map((p) => p.skill), ps.map(view.shown))) } : {}),
        ...(floor !== null ? { atFloor: r4(ps.filter((p) => p.rating <= floor + 1e-9).length / ps.length) } : {}),
        weakestTenthWins: weakGames ? r4(weakWins / weakGames) : null,
      });
      strongerSum = 0; strongerGames = 0; weakGames = 0; weakWins = 0;
      if (frozenIds?.length) frozenOverTime.push(frozenPlace(g, ps, frozenIds.map((id) => everyone[id]).filter((p) => !p.left), view));
    },
  };
  if (improvement.learning) opts.learning = improvement.learning;
  if (improvement.basePerGame) opts.world = improvement.basePerGame;
  if (improvement.frozen) opts.frozen = improvement.frozen;
  if (sc.joins.length) {
    opts.joins = sc.joins.map((j) => ({
      label: j.label, perRound: j.perRound, from: j.from, until: j.until ?? undefined,
      skill: (rand) => skillSampler(j.skill, rand), rating: j.rating ?? newRating,
    }));
  }
  if (sc.churn.leave) opts.leave = churn;
  if (view?.layer) {
    const rk = sc.ranks;
    const along = rankScale(rk, rt.system).even ? { zeroAt: rk.bottom, scale: view.scale } : { toPoints: view.toPoints, toRating: view.toRating };
    opts.ladder = ladder({ ...along, perGame: rk.perGame, perLoss: rk.perLoss, pull: rk.pull, min: rk.min, max: rk.max, startAtZero: rk.start === "bottom" });
  }
  if (sc.activity) {
    const { min, max } = sc.activity;
    opts.activity = (rand) => min * (max / min) ** rand();
  }
  if (rt.system === "points") {
    opts.system = pointsLadder(typeof rt.rules === "string" ? RULES[rt.rules] : rt.rules);
    opts.ratingStart = rt.start;
  } else {
    const settled = rt.start === "skill";
    if (settled) opts.calibrated = true;
    else opts.ratingStart = rt.start;
    const startDeviation = rt.deviation ?? undefined;
    if (rt.system === "elo") {
      if (rt.floor !== null) opts.floor = rt.floor;
      opts.system = eloSystem({ k: rt.k, floor: rt.floor ?? -Infinity, settled });
    } else if (rt.system === "glicko2") {
      opts.system = glicko2({ tau: rt.tau, volatility: rt.volatility, minDeviation: rt.minDeviation, settled, startDeviation });
    } else {
      opts.system = openSkill({ settled, startDeviation });
    }
  }

  const hist = simulate(opts);

  // where everyone still in the pool ended, by skill
  const last = (xs) => xs[xs.length - 1];
  const present = hist.filter((h) => h.left === undefined);
  const finalSkill = present.map((h) => (h.skillAt ? last(h.skillAt) : h.skill));
  const finalRating = present.map((h) => last(h.rating));
  const n = present.length, top = Math.max(1, Math.round(n / 100));
  // players in skill order; equal skills (Poisson has many) keep their pool order, so tenths stay equal-sized
  const bySkill = present.map((_, i) => i).sort((a, b) => finalSkill[a] - finalSkill[b] || a - b);
  const byRating = present.map((_, i) => i).sort((a, b) => finalRating[b] - finalRating[a] || a - b);
  // the top 1% by rating who really are top 1%. When several players share the skill level where the top 1%
  // starts, each of them counts as the share of that level that fits in the top 1%: what a random
  // tie-break would give on average
  const topSkill = finalSkill[bySkill[n - top]];
  const above = finalSkill.filter((x) => x > topSkill).length, atLevel = finalSkill.filter((x) => x === topSkill).length;
  const inTop = (i) => (finalSkill[i] > topSkill ? 1 : finalSkill[i] === topSkill ? (top - above) / atLevel : 0);
  const topByRating = byRating.slice(0, top);
  /** games until the shown rank first came within a division of where the rating put it */
  const caughtUpAt = (h) => {
    for (let t = 0; t < h.points.length; t++) if (Math.abs(h.points[t] - view.implied(h.rating[t])) < view.perDivision) return t;
    return Infinity;
  };
  const finalShown = view ? present.map((h) => last(view.shownIn(h))) : null;
  const bySkillDecile = Array.from({ length: 10 }, (_, d) => {
    const group = bySkill.slice(Math.floor((d * n) / 10), Math.floor(((d + 1) * n) / 10));
    let wins = 0, played = 0, gap = 0;
    for (const i of group) {
      const h = present[i];
      for (let t = 0; t < h.won.length; t++) { wins += h.won[t]; played++; gap += h.oppSkill[t] - (h.skillAt ? h.skillAt[t] : h.skill); }
    }
    return {
      decile: d + 1,
      skill: Math.round(group.reduce((a, i) => a + finalSkill[i], 0) / group.length),
      rating: Math.round(group.reduce((a, i) => a + finalRating[i], 0) / group.length),
      winRate: played ? r4(wins / played) : null,
      opponentSkillGap: played ? Math.round(gap / played) : null,
      ...(view ? {
        rank: view.name(median(group.map((i) => finalShown[i]))),
        ...(view.layer ? {
          rankByRating: view.name(median(group.map((i) => view.implied(finalRating[i])))),
          rankCaughtUp: halfMedian(group.map((i) => caughtUpAt(present[i]))),
        } : {}),
      } : {}),
    };
  });

  const mid = middleHalf(hist);
  const streak = (kind) => winRateAfterStreak(mid, kind, 6).slice(0, 5).map((x) => ({ len: x.len, rate: r4(x.rate), games: x.games }));
  const midPlayed = mid.filter((h) => h.won.length > 0);
  const below = shareBelowStart(midPlayed);
  const shareOf = (xs, ok) => (xs.length ? r4(xs.filter(ok).length / xs.length) : null);
  const topShown = view ? present.map((_, i) => i).sort((a, b) => finalShown[b] - finalShown[a] || a - b).slice(0, top) : null;
  const gamesOf = (ids) => median(ids.map((i) => present[i].won.length));
  const report = {
    scenario: sc,
    skills: describe(hist.filter((h) => h.joined === undefined).map((h) => h.skill)),
    finalRatings: describe(finalRating),
    overTime,
    strongerWins: r4(seasonSum / seasonGames),
    bySkillDecile,
    streaks: {
      who: "players between the 25th and 75th percentile of skill",
      afterWins: streak(1), afterLosses: streak(0),
      loseEightInARow: r4(longestLosingRun(mid, [8])[0].share),
      belowStart: { atLeast90: shareOf(below, (x) => x >= 0.9), from40to60: shareOf(below, (x) => x >= 0.4 && x <= 0.6) },
      neverBack: shareOf(midPlayed, (h) => !cameBack(h)),
      opponentGap: opponentGap(mid),
      coin: coin(Math.floor(median(midPlayed.map((h) => h.won.length)) / 2) * 2),
    },
    quitsPer1000Games: Math.round(10000 * quitsPerGame(hist, churn)) / 10,
    ...(opts.system?.settledDeviation ? { settled: settledBehaviour(sc.rating) } : {}),
    topOnePercentRight: r4(topByRating.reduce((sum, i) => sum + inTop(i), 0) / top),
    topOnePercent: {
      heldBy: heldTop.size,
      ...(changing || sc.activity ? { gamesMedian: gamesOf(topByRating) } : {}),
      ...(view ? { shown: { heldBy: heldTopShown.size, ...(changing || sc.activity ? { gamesMedian: gamesOf(topShown) } : {}) } } : {}),
    },
    matchGap: matchGap(hist),
    ...(!changing && !sc.activity && !skillMoves && rt.system !== "points" && rt.start === "skill" ? { leash: leashOf(hist) } : {}),
    ...(view ? { ranks: rankReport(view, sc.ranks, hist, finalShown, finalRating, finalSkill) } : {}),
    ...(rt.system === "points" ? { pointsByTier: pointsByTier(rt, sc.ranks) } : {}),
    ...(improvement.learning ? { improvement: byImprovement(present) } : {}),
    ...(frozenIds ? { frozen: { players: hist.filter((h) => h.frozen).length, startedTopOnePercent: frozenIds.length, overTime: frozenOverTime } } : {}),
    ...(changing || sc.activity ? { population: population(hist, sc, view) } : {}),
  };
  return histories ? { report, histories: hist } : report;
}

const median = (xs) => {
  if (xs.length === 0) return null;
  const s = Float64Array.from(xs).sort();
  return s[Math.floor((s.length - 1) / 2)];
};

/** The median of counts that can be Infinity (never got there): null if fewer than half got there. */
const halfMedian = (xs) => (xs.filter(Number.isFinite).length * 2 > xs.length ? median(xs) : null);

/** The k-th smallest of xs, counting from 0. */
const cutAt = (xs, k) => Float64Array.from(xs).sort()[Math.min(xs.length - 1, Math.max(0, k))];

/** The ids of the `top` players with the highest `value`; ties at the cut go to the earlier players. */
function topIds(ps, value, top) {
  const v = Float64Array.from(ps, value);
  const cut = v.slice().sort()[v.length - top];
  let room = top;
  for (let i = 0; i < v.length; i++) if (v[i] > cut) room--;
  const ids = [];
  for (let i = 0; i < v.length; i++) if (v[i] > cut || (v[i] === cut && room-- > 0)) ids.push(ps[i].id);
  return ids;
}

/** The slope of ys on xs: 1 when ratings spread exactly as skills do, above 1 when the scale has stretched. */
function slope(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  return sxx ? sxy / sxx : NaN;
}

/**
 * The share of the top 1% by `values` who are in the top 1% by skill. When several players share the skill
 * level where the top 1% starts, each counts as the share of that level that fits: what a random tie-break
 * gives on average.
 */
function topRight(skills, values) {
  const n = skills.length, top = Math.max(1, Math.round(n / 100));
  const topSkill = cutAt(skills, n - top);
  let above = 0, atLevel = 0;
  for (const x of skills) { if (x > topSkill) above++; else if (x === topSkill) atLevel++; }
  const byValue = Array.from(values, (_, i) => i).sort((a, b) => values[b] - values[a] || a - b).slice(0, top);
  return byValue.reduce((sum, i) => sum + (skills[i] > topSkill ? 1 : skills[i] === topSkill ? (top - above) / atLevel : 0), 0) / top;
}

/** The first index in a sorted array whose value is above x. */
function firstAbove(sorted, x) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] > x) hi = m; else lo = m + 1; }
  return lo;
}

/** Where frozen players stand in a round: the share of the pool above them by skill and by rating, on
 *  average, and their median shown rank. */
function frozenPlace(round, ps, members, view) {
  if (members.length === 0) return { round, players: 0 };
  const skills = Float64Array.from(ps, (p) => p.skill).sort(), ratings = Float64Array.from(ps, (p) => p.rating).sort();
  const above = (sorted, x) => (sorted.length - firstAbove(sorted, x)) / sorted.length;
  const avg = (f) => members.reduce((a, p) => a + f(p), 0) / members.length;
  return {
    round,
    players: members.length,
    aboveBySkill: r4(avg((p) => above(skills, p.skill))),
    aboveByRating: r4(avg((p) => above(ratings, p.rating))),
    ...(view ? { rank: view.name(median(members.map(view.shown))) } : {}),
  };
}

/** Whether a player's rating ever came back to (or crossed) where it stood at the start of the season. */
function cameBack(h) {
  const r0 = h.rating[0], side = Math.sign(h.rating[1] - r0);
  for (let t = 1; t < h.rating.length; t++) if (Math.sign(h.rating[t] - r0) !== side) return true;
  return false;
}

/** The average opponent's rating minus the player's own, in games started on a run of 3 or more losses, and
 *  of 3 or more wins. A matchmaker that ignores streaks gives about 0 for both. */
function opponentGap(hist) {
  let sl = 0, nl = 0, sw = 0, nw = 0;
  for (const h of hist) {
    let run = 0;
    for (let t = 0; t < h.won.length; t++) {
      const gap = h.oppRating[t] - h.rating[t];
      if (run <= -3) { sl += gap; nl++; } else if (run >= 3) { sw += gap; nw++; }
      run = nextRun(run, h.won[t] === 1);
    }
  }
  const r1 = (x) => Math.round(x * 10) / 10 + 0;
  return { afterThreeLosses: nl ? r1(sl / nl) : null, afterThreeWins: nw ? r1(sw / nw) : null };
}

/** What a fair coin gives over n games (n even), exactly (walk.js): the baseline for the streak numbers. */
function coin(n) {
  if (!(n >= 2)) return null;
  const above = timeAbove(n);
  // entry k: exactly 2k of the n steps above the start; by symmetry the same for below
  const sum = (from, to) => { let s = 0; for (let k = from; k <= to; k++) s += above[k]; return s; };
  return {
    games: n,
    loseEightInARow: r4(losingStreakChance(n, 8)),
    belowStart: { atLeast90: r4(sum(0, Math.floor(n / 20))), from40to60: r4(sum(Math.ceil(n / 5), Math.floor((3 * n) / 10))) },
    neverBack: r4(notBackYet(n)),
  };
}

/** How far apart in rating paired players were, over every game of the season: the median and the 90th
 *  percentile, to the rating point below. */
function matchGap(hist) {
  const bins = new Float64Array(4001);
  let n = 0;
  for (const h of hist) {
    for (let t = 0; t < h.won.length; t++) { bins[Math.min(4000, Math.floor(Math.abs(h.oppRating[t] - h.rating[t])))]++; n++; }
  }
  if (n === 0) return null;
  const at = (q) => { let c = 0; for (let i = 0; i < bins.length; i++) if ((c += bins[i]) >= q * n) return i; return bins.length - 1; };
  return { median: at(0.5), p90: at(0.9) };
}

/** How far ratings wander from where skill puts them (sd, in rating points) and how many games a gap takes
 *  to halve (stats.leash). */
function leashOf(hist) {
  const l = leash(hist);
  return { sd: Math.round(l.sd * 10) / 10, halfLife: Math.round(l.halfLife * 10) / 10 };
}

/** A points ladder's rules, tier by tier: what a win pays and a loss costs, the win rate at which a player
 *  stands still there, and the points a game a player who wins half their games makes there (points.js;
 *  exact away from a tier's floor). */
function pointsByTier(rt, rk) {
  const rules = typeof rt.rules === "string" ? RULES[rt.rules] : rt.rules;
  const names = (rk ?? RANK_SETTINGS.points).tiers;
  const top = rules.top ?? { win: rules.win, loss: rules.win };
  const rows = [...rules.lossByRank.map((loss) => ({ win: rules.win, loss })), top];
  return rows.map((r, i) => {
    const o = { ...rules, win: r.win };
    return {
      tier: names[i] ?? `rank ${i + 1}`, win: r.win, loss: r.loss,
      standStill: r4(standStill(o, r.loss)), perGameAtHalf: Math.round(100 * drift(o, r.loss, 0.5)) / 100,
    };
  });
}

/** Players split into thirds by how much their own skill rose over the season, least first. */
function byImprovement(hs) {
  const played = hs.filter((h) => h.won.length > 0);
  const rise = (h) => h.skillAt[h.skillAt.length - 1] - h.skillAt[0];
  const sorted = played.slice().sort((a, b) => rise(a) - rise(b));
  const byThird = ["least", "middle", "most"].map((improved, k) => {
    const g = sorted.slice(Math.floor((k * sorted.length) / 3), Math.floor(((k + 1) * sorted.length) / 3));
    const avg = (f) => g.reduce((a, h) => a + f(h), 0) / g.length;
    const after = (kind) => r4(winRateAfterStreak(g, kind, 6)[4].rate);
    return {
      improved,
      players: g.length,
      skillChange: Math.round(avg(rise)),
      ratingChange: Math.round(avg((h) => h.rating[h.rating.length - 1] - h.rating[0])),
      winRate: r4(avg((h) => h.won.reduce((a, w) => a + w, 0) / h.won.length)),
      afterFiveWins: after(1),
      afterFiveLosses: after(0),
      neverBack: r4(g.filter((h) => !cameBack(h)).length / g.length),
    };
  });
  return { poolSkillChange: Math.round(played.reduce((a, h) => a + rise(h), 0) / played.length), byThird };
}

/**
 * Where the ranks ended: the share of players shown in each tier, next to the share their ratings and their
 * skills would put there once ranks caught up, and how far the shown ranks lagged the ratings.
 */
function rankReport(view, rk, hist, finalShown, finalRating, finalSkill) {
  const shares = (points) => {
    const counts = new Array(rk.tiers.length).fill(0);
    for (const x of points) counts[view.tier(x)]++;
    return counts.map((c) => r4(c / points.length));
  };
  const shown = shares(finalShown);
  const out = { tiers: [] };
  // players shown at 0 points, and how far below the rating that 0 stands for their ratings are
  const zero = finalShown.flatMap((x, i) => (x <= 0 ? [i] : []));
  const atZero = {
    share: r4(zero.length / finalShown.length),
    ...(view.rated ? { ratingBelow: zero.length ? Math.round(zero.reduce((a, i) => a + view.toRating(0) - finalRating[i], 0) / zero.length) : null } : {}),
  };
  if (!view.rated) {
    out.tiers = rk.tiers.map((tier, i) => ({ tier, shown: shown[i] }));
    out.atZero = atZero;
    return out;
  }
  const byRating = shares(finalRating.map(view.implied)), bySkill = shares(finalSkill.map(view.implied));
  out.tiers = rk.tiers.map((tier, i) => ({ tier, shown: shown[i], byRating: byRating[i], bySkill: bySkill[i] }));
  out.atZero = atZero;
  // a rank that is a band of the rating is always where the rating says
  if (!view.layer) return out;
  // games until the shown rank first came within a division of where the rating said
  const caughtUp = hist.map((h) => {
    for (let t = 0; t < h.points.length; t++) if (Math.abs(h.points[t] - view.implied(h.rating[t])) < view.perDivision) return t;
    return Infinity;
  });
  const caught = caughtUp.filter(Number.isFinite).length;
  const within = finalShown.filter((x, i) => Math.abs(x - view.implied(finalRating[i])) < view.perDivision).length;
  out.withinADivisionOfRating = {
    atTheEnd: r4(within / finalShown.length),
    everyone: r4(caught / hist.length),
    // the median over everyone, counting those who never got there as not yet: null if fewer than half did
    gamesMedian: caught * 2 > hist.length ? median(caughtUp) : null,
  };
  return out;
}

/**
 * Who came, who went, and how each group fared: the starting pool and each stream of joiners.
 * @param {import("./sim.js").History[]} hist
 * @param {ReturnType<typeof normalize>} sc
 * @param {ReturnType<typeof rankView> | null} view
 */
function population(hist, sc, view) {
  const groups = new Map([[STARTING_POOL, []], ...sc.joins.map((j) => [j.label, []])]);
  for (const h of hist) groups.get(h.cohort ?? STARTING_POOL).push(h);
  const rated = sc.rating.system !== "points";
  const rounds = sc.season.rounds;
  const marks = [...[0, 10, 25, 50, 100, 200, 500, 1000].filter((g) => g < rounds), rounds];
  const labelOf = (h) => h.cohort ?? STARTING_POOL;
  const skillOf = (h, t) => (h.skillAt ? h.skillAt[t] : h.skill);

  const cohort = (label, hs) => {
    let games = 0, wins = 0, lopsided = 0;
    const vs = new Map([...groups.keys()].map((l) => [l, { games: 0, wins: 0, lopsided: 0 }]));
    for (const h of hs) {
      games += h.won.length;
      for (let t = 0; t < h.won.length; t++) {
        const v = vs.get(labelOf(hist[h.opp[t]]));
        const big = Math.abs(skillOf(h, t) - h.oppSkill[t]) >= LOPSIDED;
        wins += h.won[t]; v.games++; v.wins += h.won[t];
        if (big) { lopsided++; v.lopsided++; }
      }
    }
    const out = {
      label,
      players: hs.length,
      left: hs.filter((h) => h.left !== undefined).length,
      ...(sc.churn.leave ? { leftPer1000Games: games ? Math.round((10000 * hs.filter((h) => h.left !== undefined).length) / games) / 10 : null } : {}),
      skillMean: hs.length ? Math.round(hs.reduce((a, h) => a + h.skill, 0) / hs.length) : null,
      gamesMedian: median(hs.map((h) => h.won.length)),
      winRate: games ? r4(wins / games) : null,
      lopsidedGames: games ? r4(lopsided / games) : null,
      // the same, split by the group the opponent came from
      against: [...vs].map(([l, v]) => ({
        label: l, games: v.games, winRate: v.games ? r4(v.wins / v.games) : null, lopsidedGames: v.games ? r4(v.lopsided / v.games) : null,
      })),
    };
    if (!rated) return out;
    // the average gap between rating and true skill, for the players who got that far
    out.ratingMinusSkill = marks.map((g) => {
      const at = hs.filter((h) => h.won.length >= g);
      return { games: g, players: at.length, mean: at.length ? Math.round(at.reduce((a, h) => a + h.rating[g] - skillOf(h, g), 0) / at.length) : null };
    });
    // games until rating first comes within PLACED of true skill
    const placedAt = hs.map((h) => {
      for (let t = 0; t < h.rating.length; t++) if (Math.abs(h.rating[t] - skillOf(h, t)) <= PLACED) return t;
      return Infinity;
    });
    const placed = placedAt.filter(Number.isFinite);
    out.placed = {
      within: PLACED,
      share: hs.length ? r4(placed.length / hs.length) : null,
      // the median over everyone, counting those never placed as not yet: null if fewer than half were
      gamesMedian: placed.length * 2 > hs.length ? median(placedAt) : null,
    };
    if (view) {
      const seen = new Map(), shownOf = (h) => seen.get(h) ?? seen.set(h, view.shownIn(h)).get(h);
      // the shown rank minus where their skill would be shown, in divisions
      out.rankMinusSkill = marks.map((g) => {
        const at = hs.filter((h) => h.won.length >= g);
        const sum = at.reduce((a, h) => a + shownOf(h)[g] - view.implied(skillOf(h, g)), 0);
        return { games: g, players: at.length, divisions: at.length ? Math.round((10 * sum) / at.length / view.perDivision) / 10 + 0 : null };
      });
      // games until the shown rank first comes as close to where their skill belongs as `placed` asks of
      // the rating: PLACED rating points, in points
      const near = PLACED * view.scale;
      const shownAt = hs.map((h) => {
        const pts = shownOf(h);
        for (let t = 0; t < pts.length; t++) if (Math.abs(pts[t] - view.implied(skillOf(h, t))) <= near) return t;
        return Infinity;
      });
      const shown = shownAt.filter(Number.isFinite);
      out.rankPlaced = {
        within: Math.round(near),
        share: hs.length ? r4(shown.length / hs.length) : null,
        gamesMedian: shown.length * 2 > hs.length ? median(shownAt) : null,
      };
    }
    return out;
  };

  const start = groups.get(STARTING_POOL).length;
  const left = hist.filter((h) => h.left !== undefined).length;
  return {
    start,
    joined: hist.length - start,
    left,
    end: hist.length - left,
    gamesPerPlayer: (() => {
      const d = describe(hist.map((h) => h.won.length));
      return { p10: d.p10, p50: d.p50, p90: d.p90 };
    })(),
    lopsided: `games where one side was ${LOPSIDED}+ skill points better`,
    cohorts: [...groups].map(([label, hs]) => cohort(label, hs)),
  };
}

/**
 * For systems that track uncertainty: the uncertainty a player settles at, and how far a win between two
 * settled, equally rated players moves each of them. Twice that is the K of an Elo that would move them the
 * same.
 */
function settledBehaviour(rt) {
  const sys = rt.system === "glicko2"
    ? glicko2({ tau: rt.tau, volatility: rt.volatility, minDeviation: rt.minDeviation, settled: true })
    : openSkill({ settled: true });
  const a = { rating: 1500 }, b = { rating: 1500 };
  sys.init(a); sys.init(b);
  const deviation = a.deviation;
  sys.update(a, b, 1);
  return { deviation: Math.round(deviation * 10) / 10, winMoves: r4(a.rating - 1500), likeEloK: Math.round(20 * (a.rating - 1500)) / 10 };
}
