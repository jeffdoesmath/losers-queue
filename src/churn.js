// How likely a player is to quit after a game, given the run of results it leaves them on. The EOMM
// matchmaker (matchmaking.js) pairs players to keep the total low.
//
// By default nobody actually leaves the simulated pool: quits are counted, not carried out, so every
// matchmaker is scored on the same players. Give the simulator a churn as `leave` to carry them out.

/**
 * @typedef {(run: number) => number} Churn the chance of quitting after a game that leaves the player on
 *          `run`: +k after k wins in a row, -k after k losses in a row
 */

/**
 * Losing streaks make people quit: `base` after a win, `base + perLoss * k` after k losses in a row. This
 * shape is assumed, not fitted to anyone's data. For EOMM only the shape matters, because `base` adds the
 * same amount to every way of pairing a group, and `perLoss` scales them all equally.
 * @param {{ base?: number, perLoss?: number }} [o]
 * @returns {Churn}
 */
export function streakChurn({ base = 0.02, perLoss = 0.01 } = {}) {
  return (run) => Math.min(1, run < 0 ? base + perLoss * -run : base);
}

/** The run after one more game. */
export const nextRun = (run, won) => (won ? (run > 0 ? run + 1 : 1) : run < 0 ? run - 1 : -1);

/**
 * Expected quits per game, averaged over every recorded game of the given players. Runs are rebuilt from
 * the results and start at 0 when the recording starts.
 * @param {import("./sim.js").History[]} hist
 * @param {Churn} churn
 */
export function quitsPerGame(hist, churn) {
  let sum = 0, n = 0;
  for (const h of hist) {
    let run = 0;
    for (const w of h.won) { run = nextRun(run, w === 1); sum += churn(run); n++; }
  }
  return sum / n;
}
