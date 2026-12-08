// Reading histories. Every function takes the output of simulate().

/**
 * Win rate in the game right after a run of exactly `len` wins (or losses), for len = 1..maxLen.
 * The last bucket, len = maxLen, holds every run of maxLen or more.
 * @param {import("./sim.js").History[]} hist
 * @param {0 | 1} kind 1 = win streaks, 0 = losing streaks
 * @param {number} maxLen
 */
export function winRateAfterStreak(hist, kind, maxLen) {
  const wins = new Float64Array(maxLen + 1);
  const games = new Float64Array(maxLen + 1);
  for (const h of hist) {
    let run = 0;
    for (let t = 0; t < h.won.length; t++) {
      if (run > 0) {
        const len = Math.min(run, maxLen);
        games[len]++;
        wins[len] += h.won[t];
      }
      run = h.won[t] === kind ? run + 1 : 0;
    }
  }
  const out = [];
  for (let len = 1; len <= maxLen; len++) out.push({ len, rate: wins[len] / games[len], games: games[len] });
  return out;
}

/**
 * For each player, the share of the recorded games started below their rating at the start of the
 * recording. Returns the shares.
 * @param {import("./sim.js").History[]} hist
 */
export function shareBelowStart(hist) {
  return hist.map((h) => {
    const r0 = h.rating[0];
    let below = 0;
    // a game counts as below when the rating after it is below where the season started
    for (let t = 1; t < h.rating.length; t++) if (h.rating[t] < r0) below++;
    return below / (h.rating.length - 1);
  });
}

/**
 * For each n in ns, the share of players whose rating has not once come back to (or crossed) where it
 * stood at the start of the recording, in the first n games. The coin's version is notBackYet(n).
 * @param {import("./sim.js").History[]} hist
 * @param {number[]} ns
 */
export function notBackYetShare(hist, ns) {
  const firstBack = hist.map((h) => {
    const r0 = h.rating[0];
    const side = Math.sign(h.rating[1] - r0);
    for (let t = 1; t < h.rating.length; t++) if (Math.sign(h.rating[t] - r0) !== side) return t;
    return Infinity;
  });
  return ns.map((n) => ({ n, share: firstBack.filter((t) => t > n).length / firstBack.length }));
}

/**
 * The share of players whose longest losing run is at least k, for each k in ks.
 * @param {import("./sim.js").History[]} hist
 * @param {number[]} ks
 */
export function longestLosingRun(hist, ks) {
  const longest = hist.map((h) => {
    let run = 0, best = 0;
    for (const w of h.won) { run = w ? 0 : run + 1; if (run > best) best = run; }
    return best;
  });
  return ks.map((k) => ({ k, share: longest.filter((x) => x >= k).length / longest.length }));
}

/**
 * How tightly ratings are held to true skill: the leash.
 *
 * With a tight matchmaker the whole rating scale can slowly stretch (top ratings drift up, bottom ones
 * down) because games between equals carry no information about the scale (ARCHITECTURE.md). So the
 * error is measured against the scale as it stands: at each game index, fit rating = a * skill + b across
 * players and take the residual. Returns its standard deviation, its lag-1 autocorrelation, and the
 * half-life of a gap in games.
 * @param {import("./sim.js").History[]} hist
 */
export function leash(hist) {
  const T = hist[0].won.length;
  const resid = hist.map(() => new Float64Array(T));
  for (let t = 0; t < T; t++) {
    let ms = 0, mr = 0;
    for (const h of hist) { ms += h.skill; mr += h.rating[t]; }
    ms /= hist.length; mr /= hist.length;
    let sxy = 0, sxx = 0;
    for (const h of hist) { sxy += (h.skill - ms) * (h.rating[t] - mr); sxx += (h.skill - ms) ** 2; }
    const a = sxy / sxx;
    hist.forEach((h, i) => { resid[i][t] = h.rating[t] - mr - a * (h.skill - ms); });
  }
  let s2 = 0, n = 0, cross = 0, m = 0;
  for (const e of resid) {
    for (let t = 0; t < T; t++) { s2 += e[t] * e[t]; n++; }
    for (let t = 0; t + 1 < T; t++) { cross += e[t] * e[t + 1]; m++; }
  }
  const sd = Math.sqrt(s2 / n);
  const rho = cross / m / (sd * sd);
  return { sd, rho, halfLife: Math.log(0.5) / Math.log(rho) };
}

/**
 * The players between the 25th and 75th percentile of true skill. Results are quoted for them, because the
 * scale stretch above moves the far ends of the pool for reasons that have nothing to do with streaks.
 * @param {import("./sim.js").History[]} hist
 */
export function middleHalf(hist) {
  const sorted = hist.slice().sort((a, b) => a.skill - b.skill);
  return sorted.slice(Math.floor(sorted.length / 4), Math.floor((3 * sorted.length) / 4));
}

/**
 * The share of xs at or above x.
 * @param {number[]} xs
 * @param {number} x
 */
export function shareAtLeast(xs, x) {
  return xs.filter((v) => v >= x).length / xs.length;
}

/**
 * Ranks of xs, 0-based, with ties given the average of the ranks they span.
 * @param {ArrayLike<number>} xs
 */
export function ranks(xs) {
  const idx = Array.from(xs, (_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const r = new Float64Array(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && xs[idx[j + 1]] === xs[idx[i]]) j++;
    for (let m = i; m <= j; m++) r[idx[m]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
}

/**
 * Spearman's rank correlation: 1 when ys sorts the players exactly as xs does, 0 when it says nothing.
 * @param {ArrayLike<number>} xs
 * @param {ArrayLike<number>} ys
 */
export function spearman(xs, ys) {
  const a = ranks(xs), b = ranks(ys);
  const n = a.length, mean = (n - 1) / 2;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - mean) * (b[i] - mean);
    saa += (a[i] - mean) ** 2;
    sbb += (b[i] - mean) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

/**
 * The standard normal CDF, from the Abramowitz and Stegun 7.1.26 approximation to erf (error under 1.5e-7).
 * @param {number} z
 */
export function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
