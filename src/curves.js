// How a skill gap turns into a chance of winning: the true one, used to play the games. The rating system
// keeps its own idea of this (Elo assumes the logistic curve), and the two needn't agree.

import { elo } from "./elo.js";
import { normalCdf } from "./stats.js";

/**
 * logistic  1 / (1 + 10^(-d/400)): the curve Elo ratings assume today. A 400-point gap wins 91% of the time.
 * normal    each player's performance in a game is normal with sd 200 around their skill, so the gap in
 *           performance has sd 200 * sqrt(2): the model in Elo's original system. A 400-point gap wins 92%,
 *           but big gaps win more often than under the logistic curve, which has fatter tails.
 */
export const CURVES = {
  logistic: elo,
  normal: (d) => normalCdf(d / (200 * Math.SQRT2)),
};

/**
 * @param {string} name
 * @returns {(d: number) => number}
 */
export function curve(name = "logistic") {
  const f = CURVES[name];
  if (!f) throw new Error(`unknown win curve "${name}"; use one of ${Object.keys(CURVES).join(", ")}`);
  return f;
}
