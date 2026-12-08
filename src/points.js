// A fixed-points ladder: the number players see is the number the matchmaker uses, wins and losses are
// worth set amounts by rank, and there is no hidden rating. Use it as `simulate({ system })`.
//
// Ranks are `rankSize` points wide (5 divisions of 100). A loss can't take you below the floor of your
// rank unless you were already sitting on it (demotion protection), and nothing goes below 0.

/**
 * @param {object} o
 * @param {number} o.win              points for a win below the top ranks
 * @param {number[]} o.lossByRank     points lost per loss in each rank below the top ranks, lowest first
 * @param {number} [o.rankSize]       points per rank
 * @param {{ win: number, loss: number }} [o.top] wins and losses from the first rank past `lossByRank` up
 * @param {number} [o.streakBonus]    extra points for each win after `streakAfter` wins in a row
 * @param {number} [o.streakAfter]
 * @returns {{ update: (pa: any, pb: any, aWon: 0 | 1) => void, rankOf: (points: number) => number }}
 */
export function pointsLadder({ win, lossByRank, rankSize = 500, top = { win, loss: win }, streakBonus = 0, streakAfter = 3 }) {
  const topAt = lossByRank.length * rankSize;
  const rankOf = (points) => Math.floor(points / rankSize);

  function won(p) {
    p.streak = (p.streak ?? 0) + 1;
    const base = p.rating >= topAt ? top.win : win;
    p.rating += base + (p.streak > streakAfter ? streakBonus : 0);
  }

  function lost(p) {
    p.streak = 0;
    const loss = p.rating >= topAt ? top.loss : lossByRank[rankOf(p.rating)];
    const rankFloor = rankOf(p.rating) * rankSize;
    let next = p.rating - loss;
    // demotion protection: you only drop a rank if you lose while already at its floor
    if (p.rating > rankFloor && next < rankFloor) next = rankFloor;
    p.rating = Math.max(0, next);
  }

  return {
    rankOf,
    update(pa, pb, aWon) {
      if (aWon) { won(pa); lost(pb); } else { won(pb); lost(pa); }
    },
  };
}

/**
 * For Honor Duel, Season 0 (patch notes 2.70.1, 10 September 2026): +20 a win, losses of 5 / 12 / 17 / 20 /
 * 25 from Bronze to Diamond, +25 for each win after 3 in a row. Master and Grandmaster gain and lose
 * "5 to 20 based on player skill"; the formula isn't published, so they get a flat 12.5 both ways here.
 * Everyone starts at Bronze V with 0 points.
 * https://www.ubisoft.com/en-us/game/for-honor/news-updates/6YfWsQVp2nCMhStwYqAPu7/patch-notes-2701-for-honor
 */
export const FOR_HONOR_DUEL = {
  win: 20,
  lossByRank: [5, 12, 17, 20, 25],
  top: { win: 12.5, loss: 12.5 },
  streakBonus: 25,
  streakAfter: 3,
};

export const RANK_NAMES = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master+"];

/**
 * Average points per game, inside one rank, for a player who wins each game with probability `w`
 * independently of the others: a win pays `win`, plus the streak bonus when the previous `streakAfter`
 * games were all wins (chance w^streakAfter), and a loss costs `loss`. Demotion protection and the floor at
 * 0 are left out, so this is exact only away from a rank's floor.
 * @param {{ win: number, streakBonus?: number, streakAfter?: number }} o
 * @param {number} loss
 * @param {number} w
 */
export function drift({ win, streakBonus = 0, streakAfter = 3 }, loss, w) {
  return w * win + w * streakBonus * w ** streakAfter - (1 - w) * loss;
}

/**
 * The win rate at which `drift` is 0 for a rank whose loss is `loss`: win more than this and you climb out
 * of the rank, on average, wherever the matchmaker puts you.
 * @param {{ win: number, streakBonus?: number, streakAfter?: number }} o
 * @param {number} loss
 */
export function standStill(o, loss) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (drift(o, loss, mid) < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
