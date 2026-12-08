// Players getting better.

import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../src/sim.js";

const base = { players: 2000, warmup: 0, rounds: 300, calibrated: true, seed: 8 };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

test("if the whole base improves equally, no rating moves differently", () => {
  // Ratings only see differences in skill, so a rise everyone shares is invisible to them.
  const still = simulate({ ...base, learning: { gain: 200, tau: 100, played: [0, 500] } });
  const rising = simulate({ ...base, learning: { gain: 200, tau: 100, played: [0, 500] }, world: 1 });
  assert.deepEqual(still.map((h) => [...h.rating]), rising.map((h) => [...h.rating]));
  assert.ok(rising[0].skillAt[300] - still[0].skillAt[300] > 299);
});

test("players who stop improving lose rating when everyone else improves", () => {
  const hist = simulate({ ...base, world: 1, frozen: 0.2 });
  const change = (hs) => mean(hs.map((h) => h.rating[300] - h.rating[0]));
  assert.ok(change(hist.filter((h) => h.frozen)) < -100);
  assert.ok(change(hist.filter((h) => !h.frozen)) > 0);
});

test("learning curves flatten: skill gained in a season shrinks with games already played", () => {
  const hist = simulate({ ...base, learning: { gain: 300, tau: 200, played: [0, 1000] } });
  const gained = (hs) => mean(hs.map((h) => h.skillAt[300] - h.skillAt[0]));
  const fresh = hist.filter((h) => h.playedAtStart < 100), veteran = hist.filter((h) => h.playedAtStart > 800);
  assert.ok(gained(fresh) > 4 * gained(veteran));
});
