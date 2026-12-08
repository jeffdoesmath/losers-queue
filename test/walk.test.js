// The exact walk numbers against brute force over every path.

import { test } from "node:test";
import assert from "node:assert/strict";
import { backAtStart, notBackYet, timeAbove, losingStreakChance } from "../src/walk.js";

/** Every ±1 path of length n, as an array of partial sums S_0..S_n. */
function* paths(n) {
  for (let bits = 0; bits < 1 << n; bits++) {
    const s = [0];
    for (let i = 0; i < n; i++) s.push(s[i] + ((bits >> i) & 1 ? 1 : -1));
    yield s;
  }
}

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

test("p(n) is the share of paths back at 0 after n steps", () => {
  for (let n = 0; n <= 14; n++) {
    let back = 0;
    for (const s of paths(n)) if (s[n] === 0) back++;
    close(backAtStart(n)[n], back / 2 ** n);
  }
});

test("the chance of not having come back yet equals p(n)", () => {
  for (let n = 1; n <= 14; n++) {
    let never = 0;
    for (const s of paths(n)) if (s.slice(1).every((x) => x !== 0)) never++;
    close(notBackYet(n), never / 2 ** n);
  }
});

test("the time above splits as p(2k) p(2n - 2k)", () => {
  for (const twoN of [2, 4, 6, 8, 10, 12, 14]) {
    const counts = new Array(twoN / 2 + 1).fill(0);
    for (const s of paths(twoN)) {
      let above = 0;
      for (let i = 0; i < twoN; i++) if (s[i] > 0 || s[i + 1] > 0) above++;
      counts[above / 2]++;
    }
    timeAbove(twoN).forEach((p, k) => close(p, counts[k] / 2 ** twoN));
  }
});

test("losing-streak odds match brute force", () => {
  for (const [n, k] of [[10, 3], [12, 4], [14, 5]]) {
    let hit = 0;
    for (const s of paths(n)) {
      let run = 0, best = 0;
      for (let i = 0; i < n; i++) { run = s[i + 1] < s[i] ? run + 1 : 0; best = Math.max(best, run); }
      if (best >= k) hit++;
    }
    close(losingStreakChance(n, k), hit / 2 ** n);
  }
});

test("first-return chances of a drifting walk match brute force, and add up to 1 - |2p - 1|", async () => {
  const { firstReturn, everBack } = await import("../src/walk.js");
  for (const p of [0.5, 0.55, 0.7]) {
    const f = firstReturn(p, 7);
    for (let m = 1; m <= 7; m++) {
      const n = 2 * m;
      let prob = 0;
      for (let bits = 0; bits < 1 << n; bits++) {
        let s = 0, firstBack = -1, ups = 0;
        for (let i = 0; i < n; i++) {
          const up = (bits >> i) & 1;
          ups += up; s += up ? 1 : -1;
          if (s === 0 && firstBack < 0) firstBack = i + 1;
        }
        if (firstBack === n) prob += p ** ups * (1 - p) ** (n - ups);
      }
      close(f[m], prob);
    }
  }
  for (const p of [0.55, 0.6, 0.7]) {
    const total = firstReturn(p, 4000).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - everBack(p)) < 1e-9, `${total} vs ${everBack(p)}`);
  }
});
