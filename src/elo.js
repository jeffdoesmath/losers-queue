// The Elo curve and update.

/**
 * The chance that a player `diff` points stronger wins (or, with ratings, the expected score).
 * @param {number} diff
 */
export function elo(diff) {
  return 1 / (1 + Math.pow(10, -diff / 400));
}

/**
 * New ratings after one game.
 * @param {number} ra
 * @param {number} rb
 * @param {0 | 1} aWon
 * @param {number} k points at stake: a win against an equal opponent gains k/2
 * @returns {[number, number]}
 */
export function update(ra, rb, aWon, k) {
  const delta = k * (aWon - elo(ra - rb));
  return [ra + delta, rb - delta];
}
