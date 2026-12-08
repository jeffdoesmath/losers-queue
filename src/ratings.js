// Rating systems. Each one is an object the simulator calls: `init(p, joining)` once per player after their
// first rating is set, `update(pa, pb, aWon)` after every game, which sets `pa.rating` and `pb.rating` and
// may keep its own state on the players, and optionally `idle(p)` for each player who sat a round out. The
// matchmaker pairs on `rating`. Systems that track how sure they are also set `deviation`, in rating points.
//
// All three work in the same units: ratings around 1500, where a 400-point gap means the stronger side is
// expected to score about 91%. A player plays at most one game a round, so for Glicko-2 a round is one
// rating period, and a round sat out is a period without games, in which RD grows.
//
// `settled` says whether the starting pool is already rated (a season in progress) or new (a fresh start).
// New players start with the system's usual uncertainty; settled ones with the uncertainty a player ends up
// with after many games, worked out by `settledDeviation`. Players who join later (`joining`) are always
// new.

import { elo } from "./elo.js";

/**
 * @typedef {{ init?: (p: any, joining?: boolean) => void, update: (pa: any, pb: any, aWon: 0 | 1) => void, idle?: (p: any) => void, name: string }} RatingSystem
 */

/** FIDE's K: 40 for a player's first 30 games, 20 after that, 10 for good once they've reached 2400. */
export const FIDE_K = { first: 40, firstGames: 30, then: 20, top: 10, topAt: 2400 };

/**
 * A K rule: a number, "fide", or { first, firstGames, then, top, topAt }.
 * @returns {(p: any) => number} K for this player's next game
 */
export function kRule(k) {
  if (typeof k === "number") return () => k;
  const r = k === "fide" ? FIDE_K : k;
  if (!r || typeof r !== "object") throw new Error('k must be a number, "fide", or { first, firstGames, then, top, topAt }');
  const { first, firstGames = 0, then, top = then, topAt = Infinity } = r;
  return (p) => (p.ratedGames < firstGames ? first : p.reachedTop ? top : then);
}

/**
 * Elo. K can differ between the two players (a new player against an established one), and then a game
 * no longer moves the same number of points each way: FIDE's rules add and remove points from the pool.
 * @param {{ k?: number | string | object, floor?: number, settled?: boolean }} [o]
 * @returns {RatingSystem}
 */
export function eloSystem({ k = 32, floor = -Infinity, settled = true } = {}) {
  const kOf = kRule(k);
  const topAt = typeof k === "object" ? k.topAt ?? Infinity : k === "fide" ? FIDE_K.topAt : Infinity;
  const firstGames = typeof k === "object" ? k.firstGames ?? 0 : k === "fide" ? FIDE_K.firstGames : 0;
  return {
    name: "elo",
    init(p, joining = false) {
      p.ratedGames = settled && !joining ? firstGames : 0;
      p.reachedTop = p.rating >= topAt;
    },
    update(pa, pb, aWon) {
      const surprise = aWon - elo(pa.rating - pb.rating);
      const ka = kOf(pa), kb = kOf(pb);
      pa.rating = Math.max(floor, pa.rating + ka * surprise);
      pb.rating = Math.max(floor, pb.rating - kb * surprise);
      for (const p of [pa, pb]) { p.ratedGames++; if (p.rating >= topAt) p.reachedTop = true; }
    },
  };
}

// --- Glicko-2 ------------------------------------------------------------------------------------------
// Mark Glickman, "Example of the Glicko-2 system" (2012), http://www.glicko.net/glicko/glicko2.pdf

const GLICKO_SCALE = 400 / Math.LN10; // 173.7178: rating points per Glicko-2 unit

/**
 * One Glicko-2 rating period for one player, in rating points: Glickman's steps 2 to 8.
 * @param {{ rating: number, rd: number, vol: number }} p
 * @param {{ rating: number, rd: number, score: number }[]} games
 * @param {number} tau  how fast volatility may change
 * @returns {{ rating: number, rd: number, vol: number }}
 */
export function glicko2Period(p, games, tau = 0.5) {
  const mu = (p.rating - 1500) / GLICKO_SCALE, phi = p.rd / GLICKO_SCALE, sigma = p.vol;
  if (games.length === 0) return { rating: p.rating, rd: Math.sqrt(phi * phi + sigma * sigma) * GLICKO_SCALE, vol: sigma };
  const g = (ph) => 1 / Math.sqrt(1 + (3 * ph * ph) / (Math.PI * Math.PI));
  let vInv = 0, sum = 0;
  for (const o of games) {
    const muj = (o.rating - 1500) / GLICKO_SCALE, gj = g(o.rd / GLICKO_SCALE);
    const e = 1 / (1 + Math.exp(-gj * (mu - muj)));
    vInv += gj * gj * e * (1 - e);
    sum += gj * (o.score - e);
  }
  const v = 1 / vInv, delta = v * sum;
  // the new volatility: the root of f, by the Illinois method (step 5)
  const a = Math.log(sigma * sigma), phi2 = phi * phi;
  const f = (x) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi2 - v - ex)) / (2 * (phi2 + v + ex) ** 2) - (x - a) / (tau * tau);
  };
  let A = a, B;
  if (delta * delta > phi2 + v) B = Math.log(delta * delta - phi2 - v);
  else { let k = 1; while (f(a - k * tau) < 0) k++; B = a - k * tau; }
  let fA = f(A), fB = f(B);
  while (Math.abs(B - A) > 1e-6) {
    const C = A + ((A - B) * fA) / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi2 + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * sum;
  return { rating: 1500 + GLICKO_SCALE * muNew, rd: GLICKO_SCALE * phiNew, vol };
}

/**
 * Glicko-2, one round per rating period. New players start at RD 350 and volatility 0.06, Glickman's
 * suggestions; `minDeviation` stops RD shrinking below a value (Lichess uses 45). A round sat out grows RD
 * as Glickman's step 6 says, up to a new player's RD (Glicko-1's cap, which Lichess also keeps).
 * @param {{ tau?: number, newDeviation?: number, volatility?: number, minDeviation?: number, settled?: boolean, startDeviation?: number }} [o]
 * @returns {RatingSystem}
 */
export function glicko2({ tau = 0.5, newDeviation = 350, volatility = 0.06, minDeviation = 0, settled = true, startDeviation } = {}) {
  const step = (p, o, score) => glicko2Period(p, [{ rating: o.rating, rd: o.rd, score }], tau);
  const sys = {
    name: "glicko2",
    // RD after one more game against an equal opponent with the same RD, volatility held where it is:
    // phi* = sqrt(phi^2 + vol^2), then 1/phi'^2 = 1/phi*^2 + g(phi)^2 / 4
    settledDeviation: () => settledDeviation((d) => {
      const phi = d / GLICKO_SCALE, g = 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
      return GLICKO_SCALE / Math.sqrt(1 / (phi * phi + volatility * volatility) + (g * g) / 4);
    }, newDeviation),
    init(p, joining = false) {
      p.rd = joining ? newDeviation : startDeviation ?? (settled ? sys.settledDeviation() : newDeviation);
      p.vol = volatility;
      p.deviation = p.rd;
    },
    update(pa, pb, aWon) {
      const a = step(pa, pb, aWon), b = step(pb, pa, 1 - aWon);
      for (const [p, n] of [[pa, a], [pb, b]]) {
        p.rating = n.rating; p.rd = Math.max(minDeviation, n.rd); p.vol = n.vol; p.deviation = p.rd;
      }
    },
    idle(p) {
      p.rd = Math.min(newDeviation, glicko2Period(p, [], tau).rd);
      p.deviation = p.rd;
    },
  };
  return sys;
}

// --- OpenSkill (Weng-Lin) --------------------------------------------------------------------------------
// Ruby C. Weng and Chih-Jen Lin, "A Bayesian Approximation Method for Online Ranking", JMLR 12 (2011);
// the Bradley-Terry update as the openskill libraries implement it. For one player against one player
// their Plackett-Luce and Bradley-Terry models give the same update.

/**
 * One OpenSkill game between two players, in whatever units mu, sigma, beta and tau share.
 * @returns {[{ mu: number, sigma: number }, { mu: number, sigma: number }]}
 */
export function openSkillGame(a, b, aWon, { beta, tau, kappa = 0.0001 }) {
  const sa2 = a.sigma * a.sigma + tau * tau, sb2 = b.sigma * b.sigma + tau * tau;
  const c = Math.sqrt(sa2 + sb2 + 2 * beta * beta);
  const pa = 1 / (1 + Math.exp((b.mu - a.mu) / c)), pb = 1 - pa;
  const one = (mu, s2, p, score) => {
    const omega = (s2 / c) * (score - p);
    const gamma = Math.sqrt(s2) / c;
    const delta = gamma * (s2 / (c * c)) * p * (1 - p);
    return { mu: mu + omega, sigma: Math.sqrt(s2 * Math.max(1 - delta, kappa)) };
  };
  return [one(a.mu, sa2, pa, aWon), one(b.mu, sb2, pb, 1 - aWon)];
}

/**
 * OpenSkill with the libraries' defaults (mu 25, sigma 25/3, beta 25/6, tau 25/300) rescaled to rating
 * points: beta is set so that two players known exactly are on Elo's curve, and the rest keep their ratio
 * to it. The update is the same up to that change of units. tau adds a little uncertainty before every
 * game; without it sigma shrinks toward 0 and ratings stop moving. Time away adds none: the libraries
 * leave that to the game.
 * @param {{ settled?: boolean, startDeviation?: number }} [o]
 * @returns {RatingSystem}
 */
export function openSkill({ settled = true, startDeviation } = {}) {
  const beta = GLICKO_SCALE / Math.SQRT2; // so that c = 400 / ln 10 when both sigmas are 0
  const units = { beta, tau: (beta * (25 / 300)) / (25 / 6) };
  const newDeviation = 2 * beta; // sigma 25/3 against beta 25/6
  const sys = {
    name: "openskill",
    settledDeviation: () => settledDeviation((d) => openSkillGame({ mu: 0, sigma: d }, { mu: 0, sigma: d }, 1, units)[0].sigma, newDeviation),
    init(p, joining = false) {
      p.sigma = joining ? newDeviation : startDeviation ?? (settled ? sys.settledDeviation() : newDeviation);
      p.deviation = p.sigma;
    },
    update(pa, pb, aWon) {
      const [a, b] = openSkillGame({ mu: pa.rating, sigma: pa.sigma }, { mu: pb.rating, sigma: pb.sigma }, aWon, units);
      pa.rating = a.mu; pa.sigma = a.sigma; pa.deviation = a.sigma;
      pb.rating = b.mu; pb.sigma = b.sigma; pb.deviation = b.sigma;
    },
  };
  return sys;
}

/**
 * The uncertainty a player settles at after many games against equally rated, equally uncertain
 * opponents: iterate one game's update from `from` until it stops moving.
 * @param {(d: number) => number} next
 * @param {number} from
 */
export function settledDeviation(next, from) {
  let d = from;
  for (let i = 0; i < 100000; i++) {
    const n = next(d);
    if (Math.abs(n - d) < 1e-9) return n;
    d = n;
  }
  return d;
}
