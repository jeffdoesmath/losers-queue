// The simulator: a pool of players, a matchmaker, a rating system, and a number of rounds.

import { mulberry32, normal } from "./rng.js";
import { elo, update } from "./elo.js";
import { fair } from "./matchmaking.js";

/**
 * One player's recorded games. Players who play every recorded round have `rounds` entries; players who
 * skip rounds (`activity`), join late or leave have fewer.
 * @typedef {object} History
 * @property {number} skill        true skill at the start of the run, or when the player joined
 * @property {Uint8Array} won      1 = won, one entry per recorded game
 * @property {Float64Array} rating rating before each recorded game, plus one final entry after the last
 * @property {Int32Array} opp      the opponent in each recorded game: their index in the returned histories
 * @property {Float64Array} oppSkill the opponent's true skill in each recorded game
 * @property {Float64Array} oppRating the opponent's rating before each recorded game, which a player can
 *                                    often see (as a rank)
 * @property {Float64Array} [points] visible points before each recorded game plus a final entry, when a
 *                                   ladder is given
 * @property {Float64Array} [skillAt] true skill before each recorded game plus a final entry, when skill
 *                                   changes during the run (learning, world or frozen)
 * @property {boolean} [frozen]     whether this player stopped improving
 * @property {number} [playedAtStart] games this player had played before the run
 * @property {number} [joined]      the recorded round this player joined in (0 = the first), for players
 *                                  from `joins`
 * @property {string} [cohort]      the label of the `joins` stream they came from
 * @property {number} [left]        the recorded round after which this player left, for players who left
 */

/**
 * @param {object} o
 * @param {number} [o.players]  pool size at the start (made even)
 * @param {number} [o.warmup]   rounds played before recording starts, so ratings have settled
 * @param {number} [o.rounds]   rounds recorded
 * @param {number} [o.k]        Elo K
 * @param {number} [o.skillSd]  spread of true skill, in rating points
 * @param {number} [o.start]    the middle of the skill spread, and everyone's first rating
 * @param {(rand: () => number) => () => number} [o.skill] makes the function that draws each player's base
 *        skill (skills.js `skillSampler`). Without it skill is normal around `start` with sd `skillSd`.
 * @param {(d: number) => number} [o.curve] the chance that a player `d` points more skilled wins (curves.js).
 *        Elo's logistic curve by default.
 * @param {boolean} [o.calibrated] start each rating at its player's true skill instead of at `start`, so
 *                                 the warm-up only has to settle the noise, not climb hundreds of points
 * @param {number} [o.floor]    the lowest rating allowed: a loss never takes a rating below it. Points the
 *                              loser keeps are not taken from the winner, so a floor adds points to the
 *                              pool. Ratings start at or above it.
 * @param {import("./ladder.js").Ladder} [o.ladder] a visible rank on top of the rating (ladder.js)
 * @param {(t: number, players: { skill: number, rating: number, points?: number, games: number }[]) => void} [o.observe]
 *        called after every round, warm-up included, with the round index and the players in the pool
 *        (everyone, unless players join or leave)
 * @param {{ gain?: number, gainSd?: number, tau?: number, played?: [number, number] }} [o.learning]
 *        players get better with every game they play: skill = base + gain * (1 - exp(-games / tau)), with
 *        each player's gain drawn from N(gain, gainSd) (and at least 0). Each player starts having already
 *        played a number of games drawn evenly from `played`, so the pool mixes newcomers and veterans.
 *        Players who join later start at 0 games.
 * @param {number} [o.world]   skill the whole player base gains per round, on top of anyone's own learning
 *        (the meta, techniques spreading: building in Fortnite). It moves every active player equally.
 * @param {number} [o.frozen]  share of players, picked at random, who stopped improving: no more learning
 *        and none of the world's gains. They keep playing.
 * @param {number} [o.ratingStart] everyone's first rating, whatever their skill: a full reset (overrides
 *        `calibrated`). Without it ratings start at `start`, or at true skill when `calibrated`.
 * @param {(rand: () => number) => number} [o.activity] draws each player's chance of playing in a given
 *        round, so some players grind and some barely play. Each round only the players who show up are
 *        matched; `p.games` counts each player's games.
 * @param {{ perRound: number, from?: number, until?: number, skill?: (rand: () => number) => () => number, rating?: number, label?: string }[]} [o.joins]
 *        players who arrive during the recorded rounds: `perRound` new players at the start of each
 *        recorded round from `from` (0 = the first) up to, not including, `until`. A fraction spreads them
 *        out: 0.25 is one player every 4 rounds. Each one draws skill from their stream's `skill` (the
 *        pool's spread without it) and starts as a new player: at `rating` (without it, wherever
 *        everyone's first rating is when that isn't true skill, `ratingStart` or `start`), with the rating
 *        system's new-player settings, at 0 games.
 * @param {(run: number) => number} [o.leave] the chance a player leaves for good after a recorded game that
 *        leaves them on `run` (churn.js). Their history stops there.
 * @param {{ init?: (p: object, joining: boolean) => void, update: (pa: object, pb: object, aWon: 0 | 1) => void, idle?: (p: object) => void }} [o.system]
 *        a rating system other than the built-in Elo (ratings.js, points.js). `init` runs once per player
 *        after their first rating is set, with `joining` true for players from `joins`; `update` sets
 *        `pa.rating` and `pb.rating` after a game and can keep its own state on the player objects; `idle`
 *        runs for each player in the pool who didn't play in a round. `k` and `floor` are then ignored.
 * @param {import("./matchmaking.js").Matchmaker} [o.matchmaker]
 * @param {number} [o.seed]
 * @returns {History[]} one per player who was ever in the pool: the starting pool first, then joiners in
 *          the order they arrived
 */
export function simulate({
  players = 10000,
  warmup = 400,
  rounds = 300,
  k = 32,
  skillSd = 300,
  start = 1500,
  skill = undefined,
  curve = elo,
  calibrated = false,
  floor = -Infinity,
  ladder = undefined,
  observe = undefined,
  learning = undefined,
  world = 0,
  frozen = 0,
  ratingStart = undefined,
  activity = undefined,
  joins = [],
  leave = undefined,
  system = undefined,
  matchmaker = fair(),
  seed = 1,
} = {}) {
  const rand = mulberry32(seed);
  const dynamic = Boolean(learning) || world !== 0 || frozen > 0;
  // whether the pool changes; random draws that only these runs need stay behind it, so runs without
  // joins or leaving match earlier results exactly
  const changing = joins.length > 0 || Boolean(leave);
  const { gain = 0, gainSd = 0, tau = 200, played = [0, 0] } = learning ?? {};
  /** skill from a player's own learning after g games */
  const learned = (p, g) => p.gain * (1 - Math.exp(-g / tau));
  /** true skill in round t: a frozen player's own learning stopped where it was, and the world's gains
   *  pass them by; everyone else gets the world's gains from the round they joined */
  const skillIn = (p, t) => p.base + learned(p, p.frozen ? p.playedAtStart : p.games) + (p.frozen ? 0 : world * (t - p.joinedAt));

  /** @type {any[]} */
  const ps = [];
  /** @type {History[]} */
  const hist = [];
  const count = []; // recorded games so far, per player

  /** Adds a player who can record up to `cap` games and returns their index. */
  function add(base, t, firstRating, joining, cap) {
    const p = {
      base,
      // extra draws only when skill can change, so runs without learning match earlier results exactly
      gain: learning ? Math.max(0, gain + gainSd * normal(rand)) : 0,
      games: learning && !joining ? played[0] + rand() * (played[1] - played[0]) : 0,
      frozen: frozen > 0 ? rand() < frozen : false,
      skill: base,
      rating: 0,
      // the current run of results: +k after k wins in a row, -k after k losses (EOMM reads it)
      run: 0,
      joinedAt: t,
      // the player's index in the returned histories
      id: ps.length,
    };
    p.playedAtStart = p.games;
    p.skill = skillIn(p, t);
    p.rating = firstRating(p);
    if (system?.init) system.init(p, joining);
    if (ladder) p.points = ladder.start(p.rating);
    if (activity) p.activity = activity(rand);
    ps.push(p);
    hist.push({
      skill: p.skill,
      won: new Uint8Array(cap),
      rating: new Float64Array(cap + 1),
      opp: new Int32Array(cap),
      oppSkill: new Float64Array(cap),
      oppRating: new Float64Array(cap),
      ...(ladder ? { points: new Float64Array(cap + 1) } : {}),
      ...(dynamic ? { skillAt: new Float64Array(cap + 1), frozen: p.frozen, playedAtStart: p.playedAtStart } : {}),
    });
    count.push(0);
    return ps.length - 1;
  }

  /** Records one game for player i against player j, before ratings move. */
  function put(i, j, won) {
    const h = hist[i], p = ps[i], o = ps[j], m = count[i]++;
    h.rating[m] = p.rating;
    h.won[m] = won;
    h.opp[m] = j;
    h.oppSkill[m] = o.skill;
    h.oppRating[m] = o.rating;
    if (ladder) h.points[m] = p.points;
    if (dynamic) h.skillAt[m] = p.skill;
  }

  /** Writes player i's final entries as of round t and trims their history to the games they played. */
  function close(i, t) {
    const h = hist[i], p = ps[i], m = count[i];
    h.rating[m] = p.rating;
    if (ladder) h.points[m] = p.points;
    if (dynamic) h.skillAt[m] = skillIn(p, t);
    if (m < h.won.length) {
      h.won = h.won.slice(0, m);
      h.opp = h.opp.slice(0, m);
      h.oppSkill = h.oppSkill.slice(0, m);
      h.oppRating = h.oppRating.slice(0, m);
      h.rating = h.rating.slice(0, m + 1);
      if (ladder) h.points = h.points.slice(0, m + 1);
      if (dynamic) h.skillAt = h.skillAt.slice(0, m + 1);
    }
  }

  const n = players - (players % 2);
  const drawSkill = skill ? skill(rand) : () => start + skillSd * normal(rand);
  for (let i = 0; i < n; i++) add(drawSkill(), 0, (p) => ratingStart ?? Math.max(floor, calibrated ? p.skill : start), false, rounds);
  let pool = Array.from({ length: n }, (_, i) => i);
  const streams = joins.map((s) => ({ ...s, draw: s.skill ? s.skill(rand) : drawSkill }));
  const newRating = (s) => () => Math.max(floor, s.rating ?? ratingStart ?? start);

  for (let t = 0; t < warmup + rounds; t++) {
    const rec = t - warmup;
    if (rec >= 0) {
      for (const s of streams) {
        const from = s.from ?? 0;
        if (rec < from || rec >= (s.until ?? Infinity)) continue;
        // players owed by the end of this round, minus those owed before it
        const due = Math.floor(s.perRound * (rec - from + 1) + 1e-9) - Math.floor(s.perRound * (rec - from) + 1e-9);
        for (let j = 0; j < due; j++) {
          const i = add(s.draw(), t, newRating(s), true, rounds - rec);
          hist[i].joined = rec;
          hist[i].cohort = ps[i].cohort = s.label;
          pool.push(i);
        }
      }
    }
    if (dynamic) for (const i of pool) ps[i].skill = skillIn(ps[i], t);
    let today = activity ? pool.filter((i) => rand() < ps[i].activity) : pool;
    if (today.length % 2) {
      if (today === pool) today = pool.slice();
      // someone sits this round out: at random when the pool changes, else the last (as it always was)
      if (changing) today.splice(Math.floor(rand() * today.length), 1);
      else today.pop();
    }
    const gone = [];
    for (const [a, b] of matchmaker(today, ps, rand)) {
      const pa = ps[a], pb = ps[b];
      const aWon = rand() < curve(pa.skill - pb.skill) ? 1 : 0;
      if (rec >= 0) { put(a, b, aWon); put(b, a, 1 - aWon); }
      pa.games++; pb.games++;
      if (system?.idle) pa.playedIn = pb.playedIn = t;
      const winner = aWon ? pa : pb, loser = aWon ? pb : pa;
      winner.run = winner.run > 0 ? winner.run + 1 : 1;
      loser.run = loser.run < 0 ? loser.run - 1 : -1;
      if (ladder) {
        pa.points = ladder.step(pa.points, pa.rating, aWon === 1);
        pb.points = ladder.step(pb.points, pb.rating, aWon === 0);
      }
      if (system) {
        system.update(pa, pb, /** @type {0|1} */ (aWon));
      } else {
        const [ra, rb] = update(pa.rating, pb.rating, /** @type {0|1} */ (aWon), k);
        pa.rating = Math.max(floor, ra);
        pb.rating = Math.max(floor, rb);
      }
      if (leave && rec >= 0) {
        if (rand() < leave(pa.run)) gone.push(a);
        if (rand() < leave(pb.run)) gone.push(b);
      }
    }
    if (system?.idle) for (const i of pool) if (ps[i].playedIn !== t) system.idle(ps[i]);
    if (gone.length) {
      for (const i of gone) { ps[i].left = true; hist[i].left = rec; close(i, t + 1); }
      pool = pool.filter((i) => !ps[i].left);
    }
    if (observe) observe(t, changing ? pool.map((i) => ps[i]) : ps);
  }
  for (const i of pool) close(i, warmup + rounds);
  return hist;
}
