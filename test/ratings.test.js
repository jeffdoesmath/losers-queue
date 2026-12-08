// Rating systems: Elo with K rules, Glicko-2, OpenSkill.

import { test } from "node:test";
import assert from "node:assert/strict";
import { eloSystem, glicko2, glicko2Period, openSkill, openSkillGame, kRule, FIDE_K } from "../src/ratings.js";
import { simulate } from "../src/sim.js";
import { update } from "../src/elo.js";

test("Glicko-2 reproduces Glickman's worked example", () => {
  // glicko2.pdf: a 1500 player, RD 200, volatility 0.06, beats a 1400 (RD 30) and loses to a 1550 (RD 100)
  // and a 1700 (RD 300); tau 0.5. New rating 1464.06, RD 151.52, volatility 0.05999.
  const n = glicko2Period({ rating: 1500, rd: 200, vol: 0.06 }, [
    { rating: 1400, rd: 30, score: 1 }, { rating: 1550, rd: 100, score: 0 }, { rating: 1700, rd: 300, score: 0 },
  ], 0.5);
  assert.ok(Math.abs(n.rating - 1464.06) < 0.01, `${n.rating}`);
  assert.ok(Math.abs(n.rd - 151.52) < 0.01, `${n.rd}`);
  assert.ok(Math.abs(n.vol - 0.05999) < 0.00001, `${n.vol}`);
});

test("OpenSkill matches the openskill libraries' first example", () => {
  // two new players at the defaults (mu 25, sigma 25/3, beta 25/6), with no tau, as in the libraries'
  // README example: the winner goes to mu 27.63523138347365, sigma 8.065506316323548, the loser to
  // 22.36476861652635 and the same sigma
  const [a, b] = openSkillGame({ mu: 25, sigma: 25 / 3 }, { mu: 25, sigma: 25 / 3 }, 1, { beta: 25 / 6, tau: 0 });
  assert.ok(Math.abs(a.mu - 27.63523138347365) < 1e-9, `${a.mu}`);
  assert.ok(Math.abs(b.mu - 22.36476861652635) < 1e-9, `${b.mu}`);
  assert.ok(Math.abs(a.sigma - 8.065506316323548) < 1e-9, `${a.sigma}`);
  assert.equal(a.sigma, b.sigma);
});

test("Elo as a system with a fixed K is the built-in Elo", () => {
  const o = { players: 800, warmup: 20, rounds: 80, calibrated: true, seed: 5, k: 24 };
  const a = simulate(o);
  const b = simulate({ ...o, system: eloSystem({ k: 24 }) });
  assert.deepEqual(a.map((h) => [...h.rating]), b.map((h) => [...h.rating]));
  assert.deepEqual(update(1600, 1500, 1, 24), (() => { const x = { rating: 1600 }, y = { rating: 1500 }; const s = eloSystem({ k: 24 }); s.init(x); s.init(y); s.update(x, y, 1); return [x.rating, y.rating]; })());
});

test("FIDE's K: 40 for 30 games, then 20, then 10 for good once at 2400", () => {
  const k = kRule("fide");
  assert.equal(k({ ratedGames: 0, reachedTop: false }), 40);
  assert.equal(k({ ratedGames: 29, reachedTop: false }), 40);
  assert.equal(k({ ratedGames: 30, reachedTop: false }), 20);
  assert.equal(k({ ratedGames: 500, reachedTop: true }), 10);
  // a new player against an established one: the points don't balance
  const sys = eloSystem({ k: "fide", settled: false });
  const newbie = { rating: 1500 }, old = { rating: 1500 };
  sys.init(newbie); sys.init(old); old.ratedGames = FIDE_K.firstGames;
  sys.update(newbie, old, 1);
  assert.equal(newbie.rating - 1500, 20); // 40 * 0.5
  assert.equal(1500 - old.rating, 10); // 20 * 0.5
  // reaching 2400 is for good
  const top = { rating: 2395 }; sys.init(top); top.ratedGames = 100;
  sys.update(top, { rating: 2395, ratedGames: 100, reachedTop: false }, 1);
  assert.ok(top.reachedTop);
});

test("uncertain players move more, and uncertainty shrinks with games", () => {
  for (const make of [glicko2, openSkill]) {
    const sys = make({ settled: false });
    const a = { rating: 1500 }, b = { rating: 1500 };
    sys.init(a); sys.init(b);
    const d0 = a.deviation;
    sys.update(a, b, 1);
    assert.ok(a.rating > 1500 && b.rating < 1500);
    assert.ok(a.deviation < d0);
    const settled = make({ settled: true });
    const c = { rating: 1500 }; settled.init(c);
    assert.ok(c.deviation < d0 / 3, `${make.name}: settled ${c.deviation} vs new ${d0}`);
  }
});

test("a settled deviation stays put after a game between equals", () => {
  for (const make of [glicko2, openSkill]) {
    const sys = make({ settled: true });
    const a = { rating: 1500 }, b = { rating: 1500 };
    sys.init(a); sys.init(b);
    const d0 = a.deviation;
    sys.update(a, b, 1);
    assert.ok(Math.abs(a.deviation - d0) < 0.5, `${make.name}: ${d0} -> ${a.deviation}`);
  }
});
