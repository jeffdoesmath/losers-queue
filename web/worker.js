// Plays a scenario off the page's main thread. The page sends { id, scenario }; the worker answers with
// frames as the season runs (a fixed sample of players: true skill, rating, shown rank as a rating, group),
// then the report. A newer request makes the page end this worker rather than wait for it.

import { runScenario, normalize } from "../src/scenario.js";
import { spearman } from "../src/stats.js";

const FRAMES = 60; // pictures of the season, evenly spaced
const SAMPLE = 1600; // players drawn in the picture, at most

self.onmessage = ({ data: { id, scenario } }) => {
  try {
    const sc = normalize(scenario);
    const rounds = sc.season.rounds;
    const at = new Set([1, rounds]);
    for (let i = 1; i < FRAMES; i++) at.add(Math.max(1, Math.round((rounds * i) / FRAMES)));
    // every k-th player by id, so the same people are drawn in every frame
    const expected = sc.players + sc.joins.reduce((a, j) => a + j.perRound * Math.max(0, Math.min(rounds, j.until ?? rounds) - j.from), 0);
    const every = Math.max(1, Math.ceil(expected / SAMPLE));
    const labels = sc.joins.map((j) => j.label);
    const started = performance.now();

    const report = runScenario(scenario, {
      onRound(round, players, shownAsRating) {
        if (!at.has(round)) return;
        const sample = players.filter((p) => p.id % every === 0);
        const data = new Float32Array(sample.length * 4);
        sample.forEach((p, k) => {
          data[4 * k] = p.skill;
          data[4 * k + 1] = p.rating;
          data[4 * k + 2] = shownAsRating(p) ?? NaN;
          data[4 * k + 3] = p.cohort === undefined ? 0 : labels.indexOf(p.cohort) + 1;
        });
        const skills = players.map((p) => p.skill);
        const sorts = spearman(skills, players.map((p) => p.rating));
        const shownSorts = sc.ranks ? spearman(skills, players.map((p) => shownAsRating(p))) : null;
        self.postMessage({ id, type: "frame", round, rounds, data, sorts, shownSorts }, [data.buffer]);
      },
    });
    self.postMessage({ id, type: "done", report, ms: performance.now() - started });
  } catch (err) {
    self.postMessage({ id, type: "error", message: err.message });
  }
};
