// Visible ranks: the tiers and divisions players see, laid over points. Under Elo, Glicko-2 and OpenSkill
// the points are LP or RR on top of the hidden rating (ladder.js) and the matchmaker uses the rating; under
// a points ladder (points.js) the points are the rating itself.
//
// Points run from 0 at the bottom of the lowest division. Each tier but the last has `divisions` divisions
// of `pointsPerDivision` points; the last tier (Master, Radiant) is open-ended.

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/** League of Legends: Iron IV to Diamond I, then Master and up, 100 LP a division. */
export const LEAGUE_RANKS = {
  tiers: ["Iron", "Bronze", "Silver", "Gold", "Platinum", "Emerald", "Diamond", "Master"],
  divisions: 4, pointsPerDivision: 100, divisionNames: ["IV", "III", "II", "I"],
};

/** For Honor Duel: Bronze V to Diamond I, then Master and up, 500 points a rank (points.js). */
export const FOR_HONOR_RANKS = {
  tiers: ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master"],
  divisions: 5, pointsPerDivision: 100, divisionNames: ["V", "IV", "III", "II", "I"],
};

/**
 * Where League's ranks sit on a normal skill spread, in standard deviations from the average: Iron IV 0 at
 * the 2nd percentile and Master at the 99.1st, which puts a settled pool at about League's published shape
 * (ARCHITECTURE.md).
 */
export const LEAGUE_PLACEMENT = { bottom: -2.054, top: 2.366 };

/**
 * Points and ratings when tier t starts at rating `cutoffs[t]`: each tier's points are spread evenly over
 * its ratings, so a narrow tier moves more points per rating point than a wide one. Below the first
 * cutoff and above the last, points carry on at the rate of the tier next to them.
 * @param {number[]} cutoffs ratings where each tier starts, lowest first, rising
 * @param {number} tierPoints points in a tier (divisions * pointsPerDivision)
 */
export function tierScale(cutoffs, tierPoints) {
  const n = cutoffs.length, width = (t) => cutoffs[t + 1] - cutoffs[t];
  return {
    toPoints(r) {
      if (r < cutoffs[1]) return ((r - cutoffs[0]) / width(0)) * tierPoints;
      if (r >= cutoffs[n - 1]) return (n - 1) * tierPoints + ((r - cutoffs[n - 1]) / width(n - 2)) * tierPoints;
      let t = 1;
      while (r >= cutoffs[t + 1]) t++;
      return t * tierPoints + ((r - cutoffs[t]) / width(t)) * tierPoints;
    },
    toRating(points) {
      const t = Math.min(n - 1, Math.max(0, Math.floor(points / tierPoints)));
      return cutoffs[t] + ((points - t * tierPoints) / tierPoints) * width(Math.min(t, n - 2));
    },
  };
}

/** Division names, lowest first: Roman numerals counting down, as League and For Honor number them. */
export const romanDivisions = (n) => Array.from({ length: n }, (_, i) => ROMAN[n - 1 - i] ?? String(n - i));

/**
 * @typedef {{ tiers: string[], divisions: number, pointsPerDivision: number, divisionNames?: string[] }} RankSpec
 */

/** Points at which the last, open-ended tier starts. */
export const topPoints = (r) => (r.tiers.length - 1) * r.divisions * r.pointsPerDivision;

/**
 * The rank shown at `points`, such as "Gold II" or "Master".
 * @param {RankSpec} r
 * @returns {(points: number) => string}
 */
export function rankName(r) {
  const tierSize = r.divisions * r.pointsPerDivision, top = topPoints(r), last = r.tiers.length - 1;
  const names = r.divisionNames ?? romanDivisions(r.divisions);
  return (points) => {
    if (points >= top) return r.tiers[last];
    const p = Math.max(0, points);
    const t = Math.floor(p / tierSize), d = Math.floor((p % tierSize) / r.pointsPerDivision);
    return r.divisions > 1 ? `${r.tiers[t]} ${names[d]}` : r.tiers[t];
  };
}

/**
 * The tier index shown at `points`: 0 for the lowest, tiers.length - 1 for the open-ended top.
 * @param {RankSpec} r
 */
export function tierOf(r) {
  const tierSize = r.divisions * r.pointsPerDivision, last = r.tiers.length - 1;
  return (points) => Math.min(last, Math.floor(Math.max(0, points) / tierSize));
}
