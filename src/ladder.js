// A visible rank on top of the hidden rating, split the way Valorant (RR) and League (LP) split them: the
// matchmaker uses the rating, players see points.
//
// Points stand for a rating: 0 points is `zeroAt`, and every `scale` points is one more rating point. Each
// game moves points by about `perGame`, plus a pull toward where the rating says they should be: a win is
// worth more and a loss costs less when the rating is above the points, and the other way round. Points
// can't go below 0 and have no top. The games don't publish their formulas, so this is the shape, not
// anyone's exact numbers.

/**
 * @typedef {{ start: (rating: number) => number, step: (points: number, rating: number, won: boolean) => number, rating: (points: number) => number }} Ladder
 */

/**
 * @param {object} o
 * @param {number} [o.zeroAt]    the rating that 0 points stands for (the bottom of the lowest rank)
 * @param {number} [o.scale]     visible points per rating point
 * @param {(rating: number) => number} [o.toPoints] instead of zeroAt and scale: where a rating sits in
 *                               points, for ranks whose tiers span different ratings (ranks.js tierScale)
 * @param {(points: number) => number} [o.toRating] and back
 * @param {number} [o.perGame]   points for a win, and lost for a loss, when rank and rating agree
 * @param {number | null} [o.perLoss] points lost for a loss when rank and rating agree, if not perGame. A
 *                               win worth more than a loss costs walks the rank above the rating until
 *                               the pull holds it there: (perGame - perLoss) / (2 * pull) points above
 * @param {number} [o.pull]      share of the gap between rank and rating closed per game, on average
 * @param {number} [o.min]       the smallest gain or loss
 * @param {number} [o.max]       the largest gain or loss
 * @param {boolean} [o.startAtZero] everyone starts at 0 points whatever their rating: a visible reset with
 *                                  the rating kept, like League's 2027 Ranked Rush
 * @returns {Ladder}
 */
export function ladder({ zeroAt, scale, toPoints, toRating, perGame = 20, perLoss = null, pull = 0.05, min = 5, max = 35, startAtZero = false }) {
  const lose = perLoss ?? perGame;
  const clamp = (x) => Math.min(max, Math.max(min, x));
  const at = toPoints ?? ((rating) => (rating - zeroAt) * scale);
  return {
    start: (rating) => (startAtZero ? 0 : Math.max(0, at(rating))),
    rating: toRating ?? ((points) => zeroAt + points / scale),
    step(points, rating, won) {
      // gap in visible points between where the rating says you are and where you're shown
      const gap = at(rating) - points;
      // win: perGame + pull*gap; loss: perGame - pull*gap. At a 50% win rate the average move is pull*gap.
      const next = won ? points + clamp(perGame + pull * gap) : points - clamp(lose - pull * gap);
      return Math.max(0, next);
    },
  };
}
