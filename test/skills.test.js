// Skill spreads and win curves.

import { test } from "node:test";
import assert from "node:assert/strict";
import { skillSampler, describe, poissonDraw, SHAPES } from "../src/skills.js";
import { curve } from "../src/curves.js";
import { mulberry32 } from "../src/rng.js";
import { simulate } from "../src/sim.js";

const draw = (spec, n = 200000, seed = 1) => { const f = skillSampler(spec, mulberry32(seed)); return Array.from({ length: n }, f); };

test("every shape has the mean and spread it was asked for", () => {
  for (const shape of SHAPES.filter((s) => s !== "list")) {
    const d = describe(draw({ shape, mean: 1200, sd: 250 }));
    assert.ok(Math.abs(d.mean - 1200) < 3, `${shape} mean ${d.mean}`);
    assert.ok(Math.abs(d.sd - 250) < 3, `${shape} sd ${d.sd}`);
  }
});

test("each shape has the skew it should", () => {
  const skew = (spec) => describe(draw(spec)).skewness;
  assert.ok(Math.abs(skew({ shape: "normal" })) < 0.03);
  assert.ok(Math.abs(skew({ shape: "uniform" })) < 0.03);
  assert.ok(Math.abs(skew({ shape: "poisson", lambda: 4 }) - 0.5) < 0.03); // 1 / sqrt(lambda)
  const s2 = Math.exp(0.25);
  assert.ok(Math.abs(skew({ shape: "lognormal", sigma: 0.5 }) - (s2 + 2) * Math.sqrt(s2 - 1)) < 0.1);
  assert.ok(skew({ shape: "twoGroups", share: 0.2, gap: 3 }) > 0.3); // a small group far above: long top tail
});

test("uniform has hard ends and Poisson has whole-number levels", () => {
  const u = describe(draw({ shape: "uniform", mean: 1500, sd: 300 }));
  assert.ok(u.min >= 1500 - 300 * Math.sqrt(3) && u.max <= 1500 + 300 * Math.sqrt(3));
  const p = draw({ shape: "poisson", lambda: 4, mean: 1500, sd: 300 });
  // every level is 1500 + 150 * (k - 4) for a whole number k
  for (const x of p.slice(0, 1000)) assert.ok(Math.abs((x - 1500) / 150 - Math.round((x - 1500) / 150)) < 1e-9);
  assert.ok(describe(p).distinct < 25);
});

test("Poisson draws have the right chances", () => {
  const rand = mulberry32(3);
  const n = 200000, counts = new Array(12).fill(0);
  for (let i = 0; i < n; i++) { const k = poissonDraw(2.5, rand); if (k < 12) counts[k]++; }
  let pk = Math.exp(-2.5);
  for (let k = 0; k < 8; k++) {
    assert.ok(Math.abs(counts[k] / n - pk) < 0.004, `k = ${k}`);
    pk *= 2.5 / (k + 1);
  }
});

test("a list draws only its own values, and an unknown shape is refused", () => {
  const xs = draw({ shape: "list", values: [1000, 2000] }, 1000);
  assert.ok(xs.every((x) => x === 1000 || x === 2000));
  assert.throws(() => skillSampler({ shape: "gaussian" }, mulberry32(1)), /unknown skill shape/);
});

test("asking for the default normal spread gives exactly the default run", () => {
  const o = { players: 500, warmup: 20, rounds: 50, seed: 7 };
  const a = simulate(o);
  const b = simulate({ ...o, skill: (rand) => skillSampler({ shape: "normal", mean: 1500, sd: 300 }, rand) });
  assert.deepEqual(a.map((h) => [...h.won]), b.map((h) => [...h.won]));
});

test("the two win curves agree at 0 and differ in the tails", () => {
  const logistic = curve("logistic"), normal = curve("normal");
  assert.equal(logistic(0), 0.5);
  assert.ok(Math.abs(normal(0) - 0.5) < 1e-9);
  assert.ok(normal(800) > logistic(800)); // the normal curve gives the underdog less of a chance far out
  assert.throws(() => curve("probit"), /unknown win curve/);
});
