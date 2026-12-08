// How true skill is spread across a population. Every shape except `list` is scaled to the same `mean` and
// `sd` (in rating points), so two populations can differ in shape alone: same average player, same spread,
// different distribution.
//
//   normal     the bell curve
//   uniform    every skill level between two ends equally common; no tails
//   poisson    whole-number skill levels, skewed to the right: a crowd near the bottom and a long tail of
//              strong players. `lambda` (the Poisson mean) sets the skew: small is very skewed with few
//              distinct levels, large is close to normal
//   lognormal  continuous and skewed to the right; `sigma` sets how much
//   twoGroups  two bell curves, e.g. regulars and a group of newcomers or smurfs. `share` is the size of the
//              second group, `gap` how far above the first it sits, in the first group's standard deviations
//              (negative puts it below)
//   list       your own skill values, drawn at random with replacement; `mean` and `sd` are ignored

import { normal, mulberry32 } from "./rng.js";

export const SHAPES = ["normal", "uniform", "poisson", "lognormal", "twoGroups", "list"];

/** Each shape's own settings and their defaults. */
export const SHAPE_SETTINGS = {
  normal: {},
  uniform: {},
  poisson: { lambda: 4 },
  lognormal: { sigma: 0.5 },
  twoGroups: { share: 0.2, gap: 3 },
  list: { values: undefined },
};

/**
 * @typedef {{ shape?: string, mean?: number, sd?: number, lambda?: number, sigma?: number, share?: number, gap?: number, values?: number[] }} SkillSpec
 */

/** A draw from Poisson(lambda): the number of rate-1 arrivals before time lambda. Exact; costs about lambda draws. */
export function poissonDraw(lambda, rand) {
  let k = 0;
  let t = -Math.log(1 - rand());
  while (t <= lambda) { k++; t -= Math.log(1 - rand()); }
  return k;
}

/**
 * A function that draws one player's skill.
 * @param {SkillSpec} spec
 * @param {() => number} rand
 * @returns {() => number}
 */
export function skillSampler(spec, rand) {
  const { shape = "normal", mean = 1500, sd = 300 } = spec;
  const scaled = (z) => mean + sd * z; // z has mean 0 and sd 1
  switch (shape) {
    case "normal":
      return () => scaled(normal(rand));
    case "uniform":
      return () => scaled(Math.sqrt(3) * (2 * rand() - 1));
    case "poisson": {
      const { lambda = 4 } = spec;
      if (!(lambda > 0 && lambda <= 1e5)) throw new Error("poisson: lambda must be between 0 and 100,000");
      return () => scaled((poissonDraw(lambda, rand) - lambda) / Math.sqrt(lambda));
    }
    case "lognormal": {
      const { sigma = 0.5 } = spec;
      if (!(sigma > 0)) throw new Error("lognormal: sigma must be positive");
      const m = Math.exp((sigma * sigma) / 2);
      const s = Math.sqrt((Math.exp(sigma * sigma) - 1) * Math.exp(sigma * sigma));
      return () => scaled((Math.exp(sigma * normal(rand)) - m) / s);
    }
    case "twoGroups": {
      const { share = 0.2, gap = 3 } = spec;
      if (!(share > 0 && share < 1)) throw new Error("twoGroups: share must be between 0 and 1");
      const m = share * gap;
      const s = Math.sqrt(1 + share * (1 - share) * gap * gap);
      return () => scaled((normal(rand) + (rand() < share ? gap : 0) - m) / s);
    }
    case "list": {
      const { values } = spec;
      if (!Array.isArray(values) || values.length === 0) throw new Error("list: values must be a non-empty array");
      return () => values[Math.floor(rand() * values.length)];
    }
    default:
      throw new Error(`unknown skill shape "${shape}"; use one of ${SHAPES.join(", ")}`);
  }
}

/**
 * The standard normal quantile: z with P(Z <= z) = p. Acklam's rational approximation, accurate to about
 * 1e-9, which is far finer than anything it is used for here.
 */
export function normalQuantile(p) {
  if (!(p > 0 && p < 1)) throw new Error("normalQuantile needs 0 < p < 1");
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normalQuantile(1 - p);
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * The skill below which a share `p` of a spread lies. Exact for normal, uniform and lognormal; for the
 * other shapes read off 50,000 draws with a fixed seed (or off the list itself), so it is the same on
 * every run.
 * @param {SkillSpec} spec
 * @returns {(p: number) => number}
 */
export function skillQuantile(spec) {
  const { shape = "normal", mean = 1500, sd = 300 } = spec;
  const scaled = (z) => mean + sd * z;
  if (shape === "normal") return (p) => scaled(normalQuantile(p));
  if (shape === "uniform") return (p) => scaled(Math.sqrt(3) * (2 * p - 1));
  if (shape === "lognormal") {
    const { sigma = 0.5 } = spec;
    const m = Math.exp((sigma * sigma) / 2), s = Math.sqrt((Math.exp(sigma * sigma) - 1) * Math.exp(sigma * sigma));
    return (p) => scaled((Math.exp(sigma * normalQuantile(p)) - m) / s);
  }
  let xs;
  if (shape === "list") xs = Float64Array.from(spec.values);
  else {
    const draw = skillSampler(spec, mulberry32(20261208));
    xs = Float64Array.from({ length: 50000 }, draw);
  }
  xs.sort();
  return (p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
}

/**
 * Summary of a set of skills: mean, sd, skewness (0 for a symmetric spread, positive for a long top tail),
 * percentiles and the number of distinct values.
 * @param {ArrayLike<number>} values
 */
export function describe(values) {
  const xs = Float64Array.from(values).sort();
  const n = xs.length;
  let mean = 0;
  for (const x of xs) mean += x;
  mean /= n;
  let m2 = 0, m3 = 0;
  for (const x of xs) { const d = x - mean; m2 += d * d; m3 += d * d * d; }
  const sd = Math.sqrt(m2 / n);
  const at = (q) => xs[Math.min(n - 1, Math.floor(q * n))];
  let distinct = n ? 1 : 0;
  for (let i = 1; i < n; i++) if (xs[i] !== xs[i - 1]) distinct++;
  return {
    mean, sd, skewness: sd > 0 ? m3 / n / sd ** 3 : 0,
    min: xs[0], p1: at(0.01), p10: at(0.1), p50: at(0.5), p90: at(0.9), p99: at(0.99), max: xs[n - 1],
    distinct,
  };
}
