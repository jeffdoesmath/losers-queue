// The page: a form over the scenario format (src/scenario.js), a worker that plays the season, and the
// report drawn as it comes in. The scenario lives in the link (#s=...), holding only what differs from the
// defaults, so a link always replays the same season.

import { normalize, rankScale, LP_SETTINGS } from "../src/scenario.js";
import { rankName, LEAGUE_RANKS } from "../src/ranks.js";
import { el, text, frame, scale, ticks, num, pct, showTip, hideTip, redrawOnResize, yGrid, xLabels } from "./charts.js";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

/** The scenario as given: only the settings that differ from the defaults. */
let given = {};
/** The same with every default filled in. */
let sc = normalize({});
/** The preset last loaded: its name in the menu, its scenario, and its notes on what is sourced and assumed. */
let preset = null;

// --- settings paths --------------------------------------------------------------------------------------

const getPath = (o, path) => path.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);

function setPath(o, path, value) {
  const keys = path.split(".");
  let x = o;
  keys.slice(0, -1).forEach((k, i) => {
    if (x[k] === undefined || x[k] === null) x[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    x = x[k];
  });
  x[keys.at(-1)] = value;
}

/** Deletes a setting, and any object it leaves empty. */
function deletePath(o, path) {
  const keys = path.split(".");
  const chain = [o];
  for (const k of keys.slice(0, -1)) {
    const next = chain.at(-1)?.[k];
    if (next === undefined || next === null) return;
    chain.push(next);
  }
  delete chain.at(-1)[keys.at(-1)];
  for (let i = chain.length - 1; i > 0; i--) {
    const x = chain[i];
    if (!Array.isArray(x) && Object.keys(x).length === 0) delete chain[i - 1][keys[i - 1]];
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** JSON with every object's keys sorted, so two scenarios compare equal however their keys were added. */
const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const count = (n, word) => `${num(n)} ${word}${Math.round(n) === 1 ? "" : "s"}`;
const tryNormalize = (g) => { try { return normalize(g); } catch { return null; } };

/** Sets one setting, and drops it again when it only says what the default already says. */
function change(path, value) {
  const next = structuredClone(given);
  if (value === undefined) deletePath(next, path);
  else setPath(next, path, value);
  // settings that only applied to the old system or shape go with it
  if (path === "rating.system") {
    next.rating = { system: value };
    // a game's ranks carry over between rating systems, but not to or from a points ladder, where the
    // points are the rating and the ranks can't sit anywhere else
    if (next.ranks && (sc.rating.system === "points") !== (value === "points")) next.ranks = {};
  }
  if (path === "skill.shape") {
    const { mean, sd } = next.skill;
    next.skill = { shape: value, ...(mean !== undefined ? { mean } : {}), ...(sd !== undefined ? { sd } : {}) };
  }
  const full = tryNormalize(next);
  if (full && value !== undefined) {
    const without = structuredClone(next);
    deletePath(without, path);
    const plain = tryNormalize(without);
    if (plain && same(plain, full)) deletePath(next, path);
  }
  apply(next);
}

/** Makes `next` the scenario if it is valid, and plays it. */
function apply(next, { from = "form" } = {}) {
  let n;
  try { n = normalize(next); } catch (e) { showError(e.message); return false; }
  hideError();
  given = next;
  sc = n;
  syncPreset();
  syncForm();
  if (from !== "json") syncJson();
  writeHash();
  play();
  return true;
}

// --- presets -----------------------------------------------------------------------------------------------

/** Whether the settings are still the loaded preset's, compared with every default filled in. */
const onPreset = () => Boolean(preset) && canon({ ...sc, about: undefined }) === canon({ ...preset.sc, about: undefined });

/** A preset's name stays in the menu, and its notes on screen, while the settings are its own; after any
 *  change they are the reader's own settings, and changing them back brings the preset back. */
function syncPreset() {
  const on = onPreset();
  $("#preset").value = on ? preset.name : Object.keys(given).length ? "custom" : "";
  showAbout(on ? preset.about : null);
}

/** Fetches a preset and remembers it; gives back its scenario without the notes, or null. */
async function loadPreset(name) {
  try {
    const res = await fetch(`../examples/${name}.json`);
    if (!res.ok) throw new Error(`couldn't load examples/${name}.json`);
    const { about = null, ...scenario } = await res.json();
    preset = { name, scenario, about, sc: normalize(scenario) };
    return scenario;
  } catch (err) { showError(err.message); return null; }
}

/** A source's link text: the site, and the last part of the address when there is more. */
function sourceText(url) {
  const u = new URL(url), host = u.hostname.replace(/^www\./, ""), parts = u.pathname.split("/").filter(Boolean);
  if (!parts.length) return host;
  return parts.length === 1 ? `${host}/${parts[0]}` : `${host}/…/${parts.at(-1)}`;
}

let aboutShown = null;
function showAbout(about) {
  const box = $("#about");
  box.hidden = !about;
  if (!about || about === aboutShown) return;
  aboutShown = about;
  // open on a wide screen; on a phone the notes would push the season off the screen, so they start closed
  box.open = !matchMedia("(max-width: 899px)").matches;
  $("#about-name").textContent = about.name;
  for (const [id, items] of [["#about-sourced", about.sourced], ["#about-assumed", about.assumed]]) {
    $(id).replaceChildren(...items.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  }
  const links = $("#about-sources");
  links.replaceChildren("Sources: ");
  about.sources.filter((u) => /^https:\/\//.test(u)).forEach((u, i) => {
    if (i) links.append(", ");
    links.append(Object.assign(document.createElement("a"), { href: u, textContent: sourceText(u), rel: "noopener", target: "_blank" }));
  });
}

// --- the form ----------------------------------------------------------------------------------------------

const PARSE = {
  number: (v) => (v.trim() === "" ? undefined : Number(v)),
  percent: (v) => (v.trim() === "" ? undefined : Number(v) / 100),
  numberOrNull: (v) => (v.trim() === "" ? null : Number(v)),
  text: (v) => v,
  k: (v) => (v === "fide" ? "fide" : Number(v)),
  start: (v) => (v === "skill" ? "skill" : Number(v)),
};
const SHOW = {
  number: (v) => (v === undefined || v === null ? "" : String(v)),
  percent: (v) => (v === undefined || v === null ? "" : String(+(100 * v).toPrecision(6))),
  numberOrNull: (v) => (v === undefined || v === null ? "" : String(v)),
  text: (v) => (v === undefined ? "" : String(v)),
  k: (v) => (typeof v === "object" ? "custom" : String(v)),
  start: (v) => String(v),
};

/** Whether the ranks are points of their own on top of a hidden rating (LP, RR), rather than the rating's bands. */
const hasLayer = (s) => Boolean(s.ranks) && s.rating.system !== "points" && s.ranks.shown === "points";

/** Whether a `data-show` condition holds for the current scenario. */
function holds(cond) {
  if (cond === "ranks.layer") return hasLayer(sc);
  const m = cond.match(/^([\w.]+)(!?=)(.*)$/);
  if (!m) return Boolean(getPath(sc, cond));
  const v = String(getPath(sc, m[1]));
  return m[2] === "=" ? v === m[3] : v !== m[3];
}

/** A select shows a value it has no option for (from JSON or a link) as an extra option. */
function ensureOption(select, value, label) {
  if ([...select.options].some((o) => o.value === value)) return;
  const o = document.createElement("option");
  o.value = value;
  o.textContent = label;
  o.dataset.extra = "1";
  select.appendChild(o);
}

function syncForm() {
  renderJoins();
  for (const input of $$("[data-path]", $("#settings"))) {
    if (input === document.activeElement && input.type === "number") continue;
    const v = getPath(sc, input.dataset.path), type = input.dataset.type;
    if (type === "bool") { input.checked = Boolean(v); continue; }
    if (input.tagName === "SELECT") {
      for (const o of $$("option[data-extra]", input)) o.remove();
      if (type === "start" && v !== "skill") ensureOption(input, String(v), `Everyone at ${num(v)}`);
      if (type === "k" && typeof v === "object") ensureOption(input, "custom", "Your own rule (in the JSON)");
      if (type === "k" && typeof v === "number") ensureOption(input, String(v), String(v));
    }
    input.value = SHOW[type](v);
  }
  $("#ranks-mode").value = !sc.ranks ? "none" : sc.rating.system === "points" ? "names" : sc.ranks.shown === "rating" ? "bands" : sc.ranks.start === "bottom" ? "reset" : "lp";
  $("#ranks-mode option[value=reset]").textContent = `Rank points, everyone shown at ${rankName(sc.ranks ?? LEAGUE_RANKS)(0)} first`;
  if (hasLayer(sc)) {
    const rk = sc.ranks, loss = rk.perLoss ?? rk.perGame;
    $("#ranks-hint").textContent = `Rank points (${num(rk.pointsPerDivision)} a division) sit on top of the hidden rating, which the matchmaker still uses. A win pays about ${num(rk.perGame)} and a loss costs about ${num(loss)}, moved toward the rating: a player rated above their rank wins more and loses less.`;
  }
  $("#everyone-plays").checked = sc.activity === null;
  if (sc.activity && document.activeElement !== $("#activity-min")) $("#activity-min").value = String(+(100 * sc.activity.min).toPrecision(4));
  for (const node of $$("[data-show]")) {
    const on = holds(node.dataset.show);
    node.hidden = !on;
    if (node.tagName === "OPTION") node.disabled = !on;
  }
  $("#settings-summary").textContent = describe();
}

/** One line saying what the season is, for the collapsed settings on a phone. */
function describe() {
  const r = sc.rating;
  const system = r.system === "elo" ? `Elo, K ${typeof r.k === "object" ? "custom" : r.k === "fide" ? "FIDE" : r.k}`
    : r.system === "glicko2" ? "Glicko-2" : r.system === "openskill" ? "OpenSkill" : "points ladder";
  const joins = sc.joins.length ? `, ${sc.joins.map((j) => j.label).join(" and ")} joining` : "";
  return `Settings: ${count(sc.players, "player")}, ${system}, ${count(sc.season.rounds, "round")}${joins}`;
}

function renderJoins() {
  const box = $("#joins");
  if (box.contains(document.activeElement)) return;
  box.replaceChildren();
  sc.joins.forEach((j, i) => {
    const row = document.createElement("div");
    row.className = "join";
    row.innerHTML = `
      <div class="pair">
        <label>Name <input type="text" data-path="joins.${i}.label" data-type="text"></label>
        <label>How many a round <input type="number" data-path="joins.${i}.perRound" data-type="number" min="0" step="0.5"></label>
      </div>
      <div class="pair">
        <label>Their average skill <input type="number" data-path="joins.${i}.skill.mean" data-type="number" step="50"></label>
        <label>Spread (sd) <input type="number" data-path="joins.${i}.skill.sd" data-type="number" min="0" step="25"></label>
      </div>
      <div class="pair">
        <label>First rating <input type="number" data-path="joins.${i}.rating" data-type="numberOrNull" step="50" placeholder="a new player's"></label>
        <button type="button" class="quiet remove" data-remove="${i}">Remove this group</button>
      </div>`;
    box.appendChild(row);
  });
}

const NEW_GROUPS = [
  { label: "smurfs", perRound: 2, skill: { mean: 2100, sd: 150 } },
  { label: "newcomers", perRound: 10, skill: { mean: 1200, sd: 250 } },
];

function bindForm() {
  const form = $("#settings");
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("change", (e) => {
    const t = e.target;
    if (!t.dataset.path) return;
    const type = t.dataset.type;
    const value = type === "bool" ? t.checked : PARSE[type](t.value);
    if (typeof value === "number" && !Number.isFinite(value)) return;
    change(t.dataset.path, value);
  });
  $("#joins").addEventListener("click", (e) => {
    const i = e.target.dataset?.remove;
    if (i === undefined) return;
    const next = structuredClone(given);
    next.joins.splice(Number(i), 1);
    if (next.joins.length === 0) delete next.joins;
    apply(next);
  });
  $("#add-join").addEventListener("click", () => {
    const next = structuredClone(given);
    next.joins ??= [];
    const used = new Set(sc.joins.map((j) => j.label));
    const fresh = NEW_GROUPS.find((g) => !used.has(g.label)) ?? { label: `group ${next.joins.length + 1}`, perRound: 1 };
    next.joins.push(structuredClone(fresh));
    apply(next);
  });
  $("#ranks-mode").addEventListener("change", (e) => {
    const next = structuredClone(given);
    const mode = e.target.value;
    if (mode === "none") delete next.ranks;
    else if (mode === "names") next.ranks = {};
    else {
      // the tiers and where they sit stay; only how the rank is shown changes
      const rk = { ...(next.ranks ?? {}) };
      delete rk.start;
      delete rk.shown;
      if (mode === "reset") rk.start = "bottom";
      if (mode === "bands") { rk.shown = "rating"; for (const k of LP_SETTINGS) delete rk[k]; }
      next.ranks = rk;
    }
    apply(next);
  });
  $("#everyone-plays").addEventListener("change", (e) => {
    const next = structuredClone(given);
    if (e.target.checked) delete next.activity;
    else next.activity = { min: 0.05 };
    apply(next);
  });
  $("#activity-min").addEventListener("change", (e) => {
    const v = Number(e.target.value);
    if (!(v > 0 && v <= 100)) return;
    const next = structuredClone(given);
    next.activity = { min: v / 100 };
    apply(next);
  });
  $("#preset").addEventListener("change", async (e) => {
    const name = e.target.value;
    if (!name) { apply({}); return; }
    if (name === "custom") return;
    const scenario = await loadPreset(name);
    if (scenario) apply(scenario, { from: "preset" });
  });
  let typing = 0;
  $("#json").addEventListener("input", (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      let obj;
      try { obj = JSON.parse(e.target.value || "{}"); } catch { showError("That isn't valid JSON yet."); return; }
      apply(obj, { from: "json" });
    }, 500);
  });
  $("#copy-link").addEventListener("click", async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(location.href); b.textContent = "Copied"; }
    catch { window.prompt("Copy this link", location.href); }
    setTimeout(() => { b.textContent = "Copy link"; }, 1500);
  });
  $("#download").addEventListener("click", () => {
    if (!last.report) return;
    // a preset's notes go with it, so the file says what is sourced and what is assumed
    const scenario = onPreset() && preset.about ? { about: preset.about, ...given } : given;
    const blob = new Blob([JSON.stringify({ scenario, report: last.report }, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "season.json" });
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

function syncJson() {
  const box = $("#json");
  if (box !== document.activeElement) box.value = JSON.stringify(given, null, 2);
}

function showError(message) { const p = $("#error"); p.textContent = message; p.hidden = false; }
function hideError() { $("#error").hidden = true; }

// --- the link --------------------------------------------------------------------------------------------

const toBase64Url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

// The settings are the link; a preset's name rides along after them (&p=) only so its notes come back too.
function writeHash() {
  const s = JSON.stringify(given);
  const hash = s === "{}" ? "" : `#s=${toBase64Url(s)}${onPreset() ? `&p=${preset.name}` : ""}`;
  if (location.hash !== hash) history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
}

/** The scenario in the link, and the preset it names if that is one in the menu. */
function readHash() {
  const m = location.hash.match(/^#s=([\w-]+)(?:&p=([\w/-]+))?$/);
  if (!m) return { scenario: {}, name: null };
  const name = m[2] && $$("#preset option").some((o) => o.value === m[2] && o.value !== "custom") ? m[2] : null;
  try { return { scenario: JSON.parse(fromBase64Url(m[1])), name }; }
  catch { showError("That link's settings couldn't be read, so these are the defaults."); return { scenario: {}, name: null }; }
}

/** Loads the preset a link names, and shows its name and notes if the link's settings are still its own. */
async function followPreset(name) {
  if (!name || name === preset?.name) return;
  if (await loadPreset(name)) { syncPreset(); writeHash(); }
}

// --- playing a season ------------------------------------------------------------------------------------

let worker = null, busy = false, runId = 0, waiting = 0;
/** The run on screen: its scenario, frames so far and report. */
let last = { sc: null, frames: [], report: null, ms: 0 };
let incoming = null;

function play() {
  clearTimeout(waiting);
  waiting = setTimeout(startRun, 200);
}

function startRun() {
  if (busy && worker) { worker.terminate(); worker = null; }
  if (!worker) {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onmessage = onMessage;
    worker.onerror = (e) => { busy = false; showError(`The season stopped: ${e.message ?? "the worker failed"}`); };
  }
  busy = true;
  const id = ++runId;
  incoming = { sc, frames: [], report: null, ms: 0 };
  $("#report").classList.add("stale");
  setStatus(`Playing round 1 of ${num(sc.season.rounds)}…`);
  worker.postMessage({ id, scenario: given });
}

function onMessage({ data }) {
  if (data.id !== runId) return;
  if (data.type === "error") { busy = false; showError(data.message); setStatus("Stopped."); return; }
  if (data.type === "frame") {
    incoming.frames.push(data);
    if (last !== incoming) { last = incoming; resetPlayback(); }
    setStatus(`Playing round ${num(data.round)} of ${num(data.rounds)}…`);
    showFrame(last.frames.length - 1);
    drawSorting();
    return;
  }
  busy = false;
  last.report = data.report;
  last.ms = data.ms;
  const games = data.report.population
    ? data.report.population.cohorts.reduce((a, c) => a + c.against.reduce((b, v) => b + v.games, 0), 0) / 2
    : (Math.floor(last.sc.players / 2) * last.sc.season.rounds);
  setStatus(`Played ${count(last.sc.season.rounds, "round")}, ${count(games, "game")}, in ${(data.ms / 1000).toFixed(1)} seconds.`);
  $("#report").classList.remove("stale");
  renderReport();
}

function setStatus(s) { $("#status").textContent = s; }

// --- the report ------------------------------------------------------------------------------------------

const POOL = "starting pool";

/** Builds the report's frame once; the charts redraw into it. */
function buildReport() {
  $("#report").innerHTML = `
    <p class="summary" id="summary"></p>
    <figure class="fig" id="fig-ladder">
      <figcaption><h2></h2><p class="sub"></p></figcaption>
      <div class="legend" id="ladder-legend"></div>
      <div class="chart" id="ladder"></div>
      <div class="scrub">
        <button type="button" id="play" aria-label="Play the season">Play</button>
        <input type="range" id="round" min="0" max="0" value="0" aria-label="Round">
        <output id="round-out"></output>
        <span class="view" id="view-toggle" hidden>
          <label><input type="radio" name="view" value="rating" checked> rating</label>
          <label><input type="radio" name="view" value="shown"> shown rank</label>
        </span>
      </div>
    </figure>
    <figure class="fig" id="fig-sorting">
      <figcaption><h2></h2><p class="sub">The rank correlation between true skill and rating across the pool:
        1 means the ladder orders everyone exactly by skill, 0 that it says nothing about it.</p></figcaption>
      <div class="legend" id="sorting-legend"></div>
      <div class="chart" id="sorting"></div>
    </figure>
    <div class="two">
      <figure class="fig" id="fig-streaks">
        <figcaption><h2></h2><p class="sub"></p></figcaption>
        <div class="legend" id="streaks-legend"></div>
        <div class="chart" id="streaks"></div>
      </figure>
      <figure class="fig" id="fig-deciles">
        <figcaption><h2></h2><p class="sub">Share of games won by each tenth of the pool, weakest to strongest
          by true skill. A perfect ladder with a fair matchmaker would put everyone at 50%.</p></figcaption>
        <div class="chart" id="deciles"></div>
      </figure>
    </div>
    <figure class="fig" id="fig-tiers" hidden>
      <figcaption><h2></h2><p class="sub"></p></figcaption>
      <div class="legend" id="tiers-legend"></div>
      <div class="chart" id="tiers"></div>
    </figure>
    <section class="fig" id="groups" hidden>
      <h2>Each group's season</h2>
      <div class="table-wrap"><table id="groups-table"></table></div>
      <p class="sub">Lopsided games had 400 or more skill points between the players, where the stronger wins
        about 91%. A player counts as placed once their rating comes within 100 points of their skill.</p>
    </section>
    <details class="numbers">
      <summary>All the numbers</summary>
      <div class="table-wrap"><table id="over-time"></table></div>
      <div class="table-wrap"><table id="deciles-table"></table></div>
      <div class="table-wrap"><table id="tiers-table"></table></div>
    </details>`;
  const range = $("#round");
  range.addEventListener("input", () => { stopPlayback(); showFrame(Number(range.value)); });
  $("#play").addEventListener("click", togglePlayback);
  for (const r of $$("input[name=view]")) r.addEventListener("change", () => showFrame(Number(range.value)));
  redrawOnResize($("#ladder"), () => last.frames.length && showFrame(Number(range.value)));
  redrawOnResize($("#sorting"), () => last.frames.length && drawSorting());
  redrawOnResize($("#streaks"), () => last.report && drawStreaks());
  redrawOnResize($("#deciles"), () => last.report && drawDeciles());
  redrawOnResize($("#tiers"), () => last.report && last.report.ranks && drawTiers());
}

function renderReport() {
  const r = last.report;
  $("#summary").textContent = summary(r);
  showFrame(last.frames.length - 1);
  drawSorting();
  drawStreaks();
  drawDeciles();
  $("#fig-tiers").hidden = !r.ranks;
  if (r.ranks) drawTiers();
  $("#groups").hidden = !r.population;
  if (r.population) drawGroups();
  drawTables();
}

/** What happened, in sentences, from the report's own numbers. */
function summary(r) {
  const s = last.sc, out = [];
  const end = r.overTime.at(-1);
  const joined = r.population?.joined ?? 0;
  out.push(`${count(s.players, "player")}${joined ? `, and ${num(joined)} who joined later,` : ""} played ${count(s.season.rounds, "round")}.`);
  out.push(`The stronger player won ${pct(r.strongerWins)} of the games: 50% would mean every game was a coin flip, and the closer to it the more even the games.`);
  const points = s.rating.system === "points";
  out.push(`By the last round the ${points ? "points" : "ratings"} sorted players by skill at ${end.sortsBySkill.toFixed(3)} (1 is perfect), and ${pct(r.topOnePercentRight, 0)} of the top 1% by ${points ? "points" : "rating"} really were the top 1% by skill.`);
  const w = r.streaks.afterWins[4], l = r.streaks.afterLosses[4];
  const why = s.matchmaker.type === "eomm" ? "This matchmaker chooses pairings to keep players on losing streaks from quitting."
    : s.matchmaker.type === "random" ? "This matchmaker ignores ratings altogether."
      : `The matchmaker never looks at streaks: after a run of wins a player's ${points ? "points have" : "rating has"} usually got ahead of their skill, so they meet stronger opponents.`;
  if (Number.isFinite(w?.rate) && Number.isFinite(l?.rate)) out.push(`A player in the middle of the pool who had just won 5 in a row won ${pct(w.rate)} of their next games, and after 5 losses ${pct(l.rate)}. ${why}`);
  if (r.ranks && end.rankMedian) out.push(`At the end the median player was shown in ${end.rankMedian}.`);
  for (const c of r.population?.cohorts ?? []) {
    if (c.label === POOL || !c.players) continue;
    const vs = r.population.cohorts[0].against.find((a) => a.label === c.label);
    const placed = c.placed?.gamesMedian != null ? ` Half of them had a rating within 100 of their skill after ${num(c.placed.gamesMedian)} games` : "";
    const shown = c.rankPlaced?.gamesMedian != null ? `, and a shown rank there after ${num(c.rankPlaced.gamesMedian)}.` : placed ? "." : "";
    out.push(`${num(c.players)} ${c.label} joined and won ${pct(c.winRate)} of their games; the starting pool won ${pct(vs?.winRate)} of the games against them.${placed}${shown}`);
  }
  if (s.churn.leave && r.population) out.push(`${num(r.population.left)} players quit for good.`);
  return out.join(" ");
}

// --- the ladder: true skill against rating, round by round ------------------------------------------------

const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)"];
let playing = 0;
let domain = null;

function resetPlayback() {
  stopPlayback();
  domain = null;
  const s = last.sc;
  // shown ranks differ from the rating only when they are points of their own (LP); a band of the rating is
  // where the rating is, and under a points ladder the points are the rating
  const canShow = hasLayer(s);
  $("#view-toggle").hidden = !canShow;
  if (!canShow) $("input[name=view][value=rating]").checked = true;
  else if (s.ranks.start === "bottom") $("input[name=view][value=shown]").checked = true;
}

function stopPlayback() { clearInterval(playing); playing = 0; const b = $("#play"); if (b) b.textContent = "Play"; }

function togglePlayback() {
  if (playing) { stopPlayback(); return; }
  const n = last.frames.length;
  if (!n) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { showFrame(n - 1); return; }
  let i = Number($("#round").value) >= n - 1 ? 0 : Number($("#round").value);
  $("#play").textContent = "Pause";
  showFrame(i);
  playing = setInterval(() => {
    i++;
    if (i >= n) { stopPlayback(); return; }
    showFrame(i);
  }, 70);
}

/** Groups in the picture: the starting pool, then each stream of joiners. */
function groups(s) {
  return [{ label: POOL, color: s.joins.length ? "var(--context)" : SERIES[0] },
    ...s.joins.map((j, i) => ({ label: j.label, color: i < 3 ? SERIES[i] : "var(--context)" }))];
}

function showFrame(i) {
  const f = last.frames[i];
  if (!f) return;
  const range = $("#round");
  range.max = String(last.frames.length - 1);
  range.value = String(i);
  $("#round-out").textContent = `Round ${num(f.round)} of ${num(f.rounds)}`;
  drawLadder(f);
}

function drawLadder(f) {
  const s = last.sc, box = $("#ladder"), points = s.rating.system === "points";
  const shown = $("input[name=view][value=shown]").checked && !$("#view-toggle").hidden;
  const yi = shown ? 2 : 1, d = f.data, n = d.length / 4;
  // the domain only grows during a run, so the picture doesn't jump about
  const xs = [], ys = [];
  for (let k = 0; k < n; k++) { xs.push(d[4 * k]); ys.push(d[4 * k + yi]); }
  const q = (arr, p) => { const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
  let [x0, x1] = [q(xs, 0.002), q(xs, 0.998)];
  let [y0, y1] = [q(ys, 0.002), q(ys, 0.998)];
  if (!points) { y0 = Math.min(y0, x0); y1 = Math.max(y1, x1); x0 = y0; x1 = y1; }
  const key = `${points}`;
  if (!domain || domain.key !== key) domain = { key, x0, x1, y0, y1 };
  else Object.assign(domain, { x0: Math.min(domain.x0, x0), x1: Math.max(domain.x1, x1), y0: Math.min(domain.y0, y0), y1: Math.max(domain.y1, y1) });
  const pad = (a, b) => [a - 0.04 * (b - a), b + 0.04 * (b - a)];
  [x0, x1] = pad(domain.x0, domain.x1);
  [y0, y1] = pad(domain.y0, domain.y1);

  const width = Math.max(240, box.clientWidth);
  const height = Math.round(Math.min(480, Math.max(300, width * 0.62)));
  const { svg, w, h } = frame(box, height);
  // the dots start 40px in, so the rating labels on the left never sit on top of players
  // and rank names get their own strip on the right, where climbing players would otherwise cover them
  const m = { l: 46, r: s.ranks ? 70 : 6, t: 10, b: 40 }, edge = 6;
  const x = scale(x0, x1, m.l, w - m.r), y = scale(y0, y1, h - m.b, m.t);
  svg.setAttribute("aria-label", `True skill against ${shown ? "shown rank" : points ? "points" : "rating"} for a sample of players in round ${f.round}`);

  // ranks as rungs behind the players
  // tiers can be uneven: a game's published shares put narrow tiers where few players are
  const { toPoints, toRating: at } = s.ranks ? rankScale(s.ranks, s.rating.system) : {};
  if (s.ranks) {
    const per = s.ranks.divisions * s.ranks.pointsPerDivision;
    const g = el("g", { class: "rungs" }, svg);
    s.ranks.tiers.forEach((tier, t) => {
      const lo = at(t * per), hi = t === s.ranks.tiers.length - 1 ? Infinity : at((t + 1) * per);
      const top = y(Math.min(hi, y1)), bottom = y(Math.max(lo, y0));
      if (bottom - top <= 0) return;
      el("rect", { x: edge, y: top, width: w - 2 * edge, height: bottom - top, class: t % 2 ? "rung odd" : "rung" }, g);
      if (bottom - top >= 16) text(g, w - edge - 4, bottom - 4, tier, { class: "rung-name", "text-anchor": "end" });
    });
  }
  const unit = points ? " points" : " rating";
  yGrid(svg, y, ticks(y0, y1, 5).filter((v) => y(v) > m.t + 12), { x0: edge, x1: w - m.r, unit });
  el("line", { x1: m.l, x2: w - m.r, y1: h - m.b, y2: h - m.b, class: "axis" }, svg);
  xLabels(svg, x, ticks(x0, x1, Math.max(3, Math.floor(w / 110))), { y: h - m.b + 16, left: m.l, right: w - m.r });
  text(svg, (m.l + w - m.r) / 2, h - 6, "true skill", { class: "axis-title", "text-anchor": "middle" });
  if (!points) el("line", { x1: x(Math.max(x0, y0)), y1: y(Math.max(x0, y0)), x2: x(Math.min(x1, y1)), y2: y(Math.min(x1, y1)), class: "expected" }, svg);

  // the domain leaves out the furthest 0.2% at each end; those players sit on the plot's edge instead of off it
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const dx = (k) => clamp(x(d[4 * k]), m.l, w - m.r), dy = (k) => clamp(y(d[4 * k + yi]), m.t, h - m.b);
  const gs = groups(s);
  const dots = el("g", { class: "dots" }, svg);
  for (const pass of [0, 1]) {
    for (let k = 0; k < n; k++) {
      const c = d[4 * k + 3];
      if ((c === 0) === (pass === 1)) continue;
      if (!Number.isFinite(d[4 * k + yi])) continue;
      el("circle", { cx: dx(k), cy: dy(k), r: c ? 3 : 2.4, fill: gs[c]?.color ?? "var(--context)", class: c ? "dot joiner" : "dot" }, dots);
    }
  }
  const ring = el("circle", { r: 6, class: "ring", visibility: "hidden" }, svg);
  const legend = $("#ladder-legend");
  legend.replaceChildren();
  if (gs.length > 1) for (const g of gs) legend.append(legendItem(g.label, g.color, "dot"));

  const rank = s.ranks ? rankName(s.ranks) : null;
  svg.addEventListener("pointermove", (e) => {
    const b = svg.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    let best = -1, bd = 14 * 14;
    for (let k = 0; k < n; k++) {
      if (!Number.isFinite(d[4 * k + yi])) continue;
      const ex = dx(k) - px, ey = dy(k) - py, dd = ex * ex + ey * ey;
      if (dd < bd) { bd = dd; best = k; }
    }
    if (best < 0) { ring.setAttribute("visibility", "hidden"); hideTip(); return; }
    ring.setAttribute("cx", dx(best)); ring.setAttribute("cy", dy(best)); ring.setAttribute("visibility", "visible");
    const rows = [[num(d[4 * best]), "true skill"], [num(d[4 * best + 1]), points ? "points" : "rating"]];
    if (rank) rows.push([rank(toPoints(Number.isFinite(d[4 * best + 2]) ? d[4 * best + 2] : d[4 * best + 1])), "shown"]);
    if (gs.length > 1) rows.push([gs[d[4 * best + 3]]?.label ?? "", "", gs[d[4 * best + 3]]?.color]);
    showTip(e.pageX, e.pageY, rows);
  });
  svg.addEventListener("pointerleave", () => { ring.setAttribute("visibility", "hidden"); hideTip(); });

  // words
  const fig = $("#fig-ladder");
  $("h2", fig).textContent = ladderTitle(f, shown);
  $(".sub", fig).textContent = points
    ? `Each dot is a player (${num(n)} of them, a fixed sample): true skill across, points up. Bands are the ranks.`
    : `Each dot is a player (${num(n)} of them, a fixed sample): true skill across, ${shown ? "the rating their shown rank stands for" : "rating"} up. On the dashed line a rating equals the player's skill.${s.ranks ? " Bands are the ranks." : ""}`;
}

function ladderTitle(f, shown) {
  const s = last.sc, r = last.report;
  if (s.rating.system === "points") {
    const pts = [];
    for (let k = 1; k < f.data.length; k += 4) pts.push(f.data[k]);
    pts.sort((p, q) => p - q);
    const at = (q) => pts[Math.floor(q * (pts.length - 1))];
    return `In round ${num(f.round)}, the middle half of players held ${num(at(0.25))} to ${num(at(0.75))} points`;
  }
  if (shown) {
    // how many of the sample are shown within a division of where their rating says, counted in points,
    // since a division covers fewer rating points in a narrow tier
    const { toPoints } = rankScale(s.ranks, s.rating.system);
    let near = 0, all = 0;
    for (let k = 0; k < f.data.length; k += 4) {
      if (!Number.isFinite(f.data[k + 2])) continue;
      all++;
      if (Math.abs(toPoints(f.data[k + 2]) - toPoints(f.data[k + 1])) < s.ranks.pointsPerDivision) near++;
    }
    return `In round ${num(f.round)}, ${pct(near / all, 0)} of players were shown within a division of their rating`;
  }
  if (r && f.round === s.season.rounds) {
    const c = r.population?.cohorts.find((x) => x.label !== POOL && x.players > 0);
    if (c && c.placed?.gamesMedian != null) return `Half the ${c.label} were rated within 100 of their skill after ${num(c.placed.gamesMedian)} games`;
  }
  // the spread of ratings against the spread of skill, in the sample on screen
  const sd = (off) => {
    let n = 0, sum = 0, sq = 0;
    for (let k = off; k < f.data.length; k += 4) { n++; sum += f.data[k]; sq += f.data[k] * f.data[k]; }
    return Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2));
  };
  const ratio = sd(1) / sd(0), when = `round ${num(f.round)}`;
  if (ratio > 1.05) return `In ${when}, ratings spread ${Math.round(100 * (ratio - 1))}% wider than skill`;
  if (ratio < 0.95) return `In ${when}, ratings spread ${Math.round(100 * (1 - ratio))}% less than skill`;
  return `In ${when}, ratings spread about as wide as skill`;
}

function legendItem(label, color, kind) {
  const span = document.createElement("span");
  span.className = `key-item ${kind}`;
  const k = document.createElement("i");
  k.style.background = color;
  span.append(k, document.createTextNode(label));
  return span;
}

// --- sorting over the season -----------------------------------------------------------------------------

function drawSorting() {
  const f = last.frames, s = last.sc;
  if (!f.length) return;
  const box = $("#sorting");
  const series = [{ label: s.rating.system === "points" ? "points" : "rating", color: SERIES[0], values: f.map((x) => [x.round, x.sorts]) }];
  if (hasLayer(s)) series.push({ label: "shown rank", color: SERIES[1], values: f.map((x) => [x.round, x.shownSorts]) });
  const all = series.flatMap((x) => x.values.map((v) => v[1])).filter(Number.isFinite);
  const lo = Math.min(...all);
  // close enough to 1 to show the wiggle, never a stretch of empty space under the line
  const near = Math.max(-1, lo - Math.max(0.004, 0.15 * (1 - lo)));
  const [t0, t1] = ticks(near, 1, 4);
  // the bottom of the chart is the last gridline under the line's lowest point
  const y0 = t1 === undefined ? near : Math.max(-1, Math.floor((lo - 0.1 * (t1 - t0)) / (t1 - t0) + 1e-9) * (t1 - t0)), y1 = 1;
  const { svg, w, h } = frame(box, 230);
  const m = { l: 6, r: 110, t: 10, b: 40 };
  const x = scale(1, s.season.rounds, m.l, w - m.r), y = scale(y0, y1, h - m.b, m.t);
  const step = t1 === undefined ? 0.1 : t1 - t0, digits = step >= 0.1 - 1e-9 ? 1 : step >= 0.01 - 1e-9 ? 2 : 3;
  const grid = [];
  for (let k = 0; y0 + k * step <= y1 + 1e-9; k++) grid.push(Math.round((y0 + k * step) / step) * step);
  yGrid(svg, y, grid, { x0: m.l, x1: w - m.r, format: (v) => v.toFixed(digits) });
  el("line", { x1: m.l, x2: w - m.r, y1: h - m.b, y2: h - m.b, class: "axis" }, svg);
  xLabels(svg, x, ticks(1, s.season.rounds, Math.max(3, Math.floor(w / 120))).filter((v) => v >= 1), { y: h - m.b + 16, left: m.l, right: w - m.r });
  text(svg, (m.l + w - m.r) / 2, h - 6, "round", { class: "axis-title", "text-anchor": "middle" });
  for (const ser of series) {
    const pts = ser.values.filter((v) => Number.isFinite(v[1]));
    el("path", { d: pts.map(([a, b], i) => `${i ? "L" : "M"}${x(a).toFixed(1)},${y(b).toFixed(1)}`).join(""), class: "line", stroke: ser.color }, svg);
    const [ea, eb] = pts.at(-1);
    el("circle", { cx: x(ea), cy: y(eb), r: 4, fill: ser.color, class: "end" }, svg);
    text(svg, x(ea) + 8, y(eb) + 4, `${ser.label} ${eb.toFixed(3)}`, { class: "label" });
  }
  // keep end labels apart when the two lines finish close together
  const labels = $$(".label", svg);
  if (labels.length === 2) {
    const [a, b] = labels.map((t) => Number(t.getAttribute("y")));
    if (Math.abs(a - b) < 14) { const mid = (a + b) / 2; labels[0].setAttribute("y", mid + (a <= b ? -7 : 7)); labels[1].setAttribute("y", mid + (a <= b ? 7 : -7)); }
  }
  const legend = $("#sorting-legend");
  legend.replaceChildren();
  if (series.length > 1) for (const ser of series) legend.append(legendItem(ser.label, ser.color, "line"));
  crosshair(svg, x, m, h, f.map((fr) => fr.round), (i) => {
    const rows = [[`Round ${num(f[i].round)}`, ""]];
    for (const ser of series) rows.push([Number.isFinite(ser.values[i][1]) ? ser.values[i][1].toFixed(3) : "–", ser.label, ser.color]);
    return rows;
  });
  $("#fig-sorting h2").textContent = sortingTitle(series);
}

function sortingTitle(series) {
  const s = last.sc, r = series[0].values, done = last.frames.at(-1).round === s.season.rounds;
  const endR = r.at(-1)[1];
  if (series.length > 1) {
    const sh = series[1].values;
    if (Math.min(...sh.map((v) => v[1])) < endR - 0.2) {
      const caught = sh.find(([, v], i) => v >= r[i][1] - 0.02);
      if (caught) return `Shown ranks took ${num(caught[0])} rounds to sort players as well as ratings`;
      if (done) return `Shown ranks still sorted players worse than ratings at the end: ${sh.at(-1)[1].toFixed(3)} against ${endR.toFixed(3)}`;
    }
  }
  const what = s.rating.system === "points" ? "points" : "ratings";
  return done ? `By round ${num(s.season.rounds)}, ${what} sort players at ${endR.toFixed(3)}` : `In round ${num(last.frames.at(-1).round)}, ${what} sort players at ${endR.toFixed(3)}`;
}

/** A vertical hairline that snaps to the nearest x and shows `rows(i)`. */
function crosshair(svg, x, m, h, xs, rows) {
  const line = el("line", { y1: m.t, y2: h - m.b, class: "crosshair", visibility: "hidden" }, svg);
  svg.addEventListener("pointermove", (e) => {
    const b = svg.getBoundingClientRect(), px = e.clientX - b.left;
    let best = 0;
    xs.forEach((v, i) => { if (Math.abs(x(v) - px) < Math.abs(x(xs[best]) - px)) best = i; });
    line.setAttribute("x1", x(xs[best])); line.setAttribute("x2", x(xs[best])); line.setAttribute("visibility", "visible");
    showTip(e.pageX, e.pageY, rows(best));
  });
  svg.addEventListener("pointerleave", () => { line.setAttribute("visibility", "hidden"); hideTip(); });
}

// --- streaks ---------------------------------------------------------------------------------------------

function drawStreaks() {
  const r = last.report, s = last.sc;
  const series = [
    { label: "after wins", color: SERIES[0], values: r.streaks.afterWins.map((v) => [v.len, v.rate, v.games]) },
    { label: "after losses", color: SERIES[1], values: r.streaks.afterLosses.map((v) => [v.len, v.rate, v.games]) },
  ];
  const all = series.flatMap((x) => x.values.map((v) => v[1])).filter(Number.isFinite);
  const half = Math.max(0.05, Math.max(...all.map((v) => Math.abs(v - 0.5))) + 0.01);
  const y0 = 0.5 - half, y1 = 0.5 + half;
  const { svg, w, h } = frame($("#streaks"), 220);
  const m = { l: 6, r: 92, t: 10, b: 40 };
  const x = scale(1, 5, m.l + 44, w - m.r), y = scale(y0, y1, h - m.b, m.t);
  yGrid(svg, y, ticks(y0, y1, 4), { x0: m.l, x1: w - m.r, format: (v) => `${+(100 * v).toFixed(1)}%` });
  el("line", { x1: m.l, x2: w - m.r, y1: h - m.b, y2: h - m.b, class: "axis" }, svg);
  el("line", { x1: m.l, x2: w - m.r, y1: y(0.5), y2: y(0.5), class: "expected" }, svg);
  text(svg, w - m.r + 6, y(0.5) + 4, "a coin", { class: "label muted" });
  xLabels(svg, x, [1, 2, 3, 4, 5], { y: h - m.b + 16, left: m.l, right: w - m.r });
  text(svg, (m.l + w - m.r) / 2, h - 6, "games in a row", { class: "axis-title", "text-anchor": "middle" });
  const hits = el("g", {}, svg);
  for (const ser of series) {
    const pts = ser.values.filter((v) => Number.isFinite(v[1]));
    if (!pts.length) continue;
    el("path", { d: pts.map(([a, b], i) => `${i ? "L" : "M"}${x(a).toFixed(1)},${y(b).toFixed(1)}`).join(""), class: "line", stroke: ser.color }, svg);
    for (const [a, b, g] of pts) {
      el("circle", { cx: x(a), cy: y(b), r: 4, fill: ser.color, class: "end" }, svg);
      const hit = el("circle", { cx: x(a), cy: y(b), r: 12, class: "hit", tabindex: 0 }, hits);
      const rows = () => [[pct(b), `won the next game ${ser.label}`], [`${num(a)}${a === 5 ? "+" : ""}`, "in a row"], [num(g), "games"]];
      hit.addEventListener("pointermove", (e) => showTip(e.pageX, e.pageY, rows()));
      hit.addEventListener("focus", () => { const bb = hit.getBoundingClientRect(); showTip(bb.left + window.scrollX, bb.top + window.scrollY, rows()); });
      hit.addEventListener("pointerleave", hideTip);
      hit.addEventListener("blur", hideTip);
    }
    const [ea, eb] = pts.at(-1);
    text(svg, x(ea) + 8, y(eb) + 4, `${ser.label} ${pct(eb)}`, { class: "label" });
  }
  svg.appendChild(hits);
  $("#streaks-legend").replaceChildren(...series.map((ser) => legendItem(ser.label, ser.color, "line")));
  const l5 = r.streaks.afterLosses[4].rate;
  $("#fig-streaks h2").textContent = Number.isFinite(l5) ? `After 5 losses in a row, players won ${pct(l5)} of their next games` : "Too few games for streaks of 5";
  $("#fig-streaks .sub").textContent = `The middle half of the pool by skill. A coin wins 50% whatever came before.${s.matchmaker.type === "eomm" ? " EOMM hands players on losing streaks easier opponents." : ""}`;
}

// --- win rate by tenth of skill --------------------------------------------------------------------------

/** A column from baseline y0 to the data end y1, rounded 4px at the data end only. */
function column(cx, width, yBase, yEnd) {
  const r = Math.min(4, width / 2, Math.abs(yEnd - yBase));
  const l = cx - width / 2, rt = cx + width / 2;
  if (yEnd <= yBase) return `M${l},${yBase}V${yEnd + r}Q${l},${yEnd} ${l + r},${yEnd}H${rt - r}Q${rt},${yEnd} ${rt},${yEnd + r}V${yBase}Z`;
  return `M${l},${yBase}V${yEnd - r}Q${l},${yEnd} ${l + r},${yEnd}H${rt - r}Q${rt},${yEnd} ${rt},${yEnd - r}V${yBase}Z`;
}

function drawDeciles() {
  const ds = last.report.bySkillDecile.filter((d) => d.winRate !== null);
  const { svg, w, h } = frame($("#deciles"), 220);
  const m = { l: 6, r: 6, t: 18, b: 28 };
  // leave 20px past the longest column for its value label
  const plot = h - m.t - m.b, most = Math.max(0.01, ...ds.map((d) => Math.abs(d.winRate - 0.5)));
  const half = most / (1 - 40 / plot);
  const x = scale(0.5, 10.5, m.l + 40, w - m.r), y = scale(0.5 - half, 0.5 + half, h - m.b, m.t);
  yGrid(svg, y, ticks(0.5 - half, 0.5 + half, 4), { x0: m.l, x1: w - m.r, format: (v) => `${+(100 * v).toFixed(1)}%` });
  el("line", { x1: m.l, x2: w - m.r, y1: y(0.5), y2: y(0.5), class: "axis" }, svg);
  const bw = Math.min(24, (x(2) - x(1)) * 0.6);
  for (const d of ds) {
    const p = el("path", { d: column(x(d.decile), bw, y(0.5), y(d.winRate)), class: "bar", tabindex: 0 }, svg);
    const rows = () => [[pct(d.winRate), "of games won"], [`tenth ${d.decile}`, `average skill ${num(d.skill)}`],
      [`${d.opponentSkillGap > 0 ? "+" : ""}${num(d.opponentSkillGap)}`, "opponent's skill minus theirs"]];
    p.addEventListener("pointermove", (e) => showTip(e.pageX, e.pageY, rows()));
    p.addEventListener("focus", () => { const bb = p.getBoundingClientRect(); showTip(bb.left + window.scrollX, bb.top + window.scrollY, rows()); });
    p.addEventListener("pointerleave", hideTip);
    p.addEventListener("blur", hideTip);
  }
  for (const d of [ds[0], ds.at(-1)]) {
    const up = d.winRate >= 0.5;
    text(svg, x(d.decile), y(d.winRate) + (up ? -6 : 16), pct(d.winRate), { class: "label", "text-anchor": "middle" });
  }
  text(svg, x(1) - bw / 2, h - 8, "weakest tenth", { class: "axis-title" });
  text(svg, x(10) + bw / 2, h - 8, "strongest", { class: "axis-title", "text-anchor": "end" });
  $("#fig-deciles h2").textContent = `The strongest tenth won ${pct(ds.at(-1).winRate)}, the weakest ${pct(ds[0].winRate)}`;
}

// --- ranks -----------------------------------------------------------------------------------------------

function drawTiers() {
  const r = last.report, s = last.sc, tiers = r.ranks.tiers.slice().reverse(); // top of the ladder first
  const both = tiers[0].bySkill !== undefined;
  const rowH = both ? 34 : 24;
  const { svg, w, h } = frame($("#tiers"), tiers.length * rowH + 24);
  const labelW = 96, m = { l: 6, r: 56, t: 6 };
  const max = Math.max(...tiers.flatMap((t) => [t.shown, t.bySkill ?? 0]));
  const x = scale(0, max, labelW, w - m.r);
  const bars = [{ key: "shown", label: "shown at the end", color: SERIES[0] }];
  if (both) bars.push({ key: "bySkill", label: "where their skill belongs", color: "var(--context)" });
  tiers.forEach((t, i) => {
    const top = m.t + i * rowH;
    text(svg, m.l, top + (both ? 16 : 13), t.tier, { class: "tick strong" });
    bars.forEach((b, j) => {
      const v = t[b.key], y0 = top + 3 + j * 12, len = Math.max(0, x(v) - x(0));
      const r4 = Math.min(4, len / 2);
      const d = len < 0.5 ? "" : `M${x(0)},${y0}H${x(0) + len - r4}Q${x(0) + len},${y0} ${x(0) + len},${y0 + r4}V${y0 + 10 - r4}Q${x(0) + len},${y0 + 10} ${x(0) + len - r4},${y0 + 10}H${x(0)}Z`;
      if (d) el("path", { d, fill: b.color }, svg);
      const hit = el("rect", { x: x(0), y: y0 - 1, width: Math.max(24, len), height: 12, class: "hit", tabindex: 0 }, svg);
      const rows = () => [[pct(v), b.label], [t.tier, ""]];
      hit.addEventListener("pointermove", (e) => showTip(e.pageX, e.pageY, rows()));
      hit.addEventListener("focus", () => { const bb = hit.getBoundingClientRect(); showTip(bb.left + window.scrollX, bb.top + window.scrollY, rows()); });
      hit.addEventListener("pointerleave", hideTip);
      hit.addEventListener("blur", hideTip);
      if (i === 0 || i === tiers.length - 1 || !both) text(svg, x(0) + len + 6, y0 + 9, pct(v), { class: "label small" });
    });
  });
  el("line", { x1: x(0), x2: x(0), y1: m.t, y2: m.t + tiers.length * rowH, class: "axis" }, svg);
  $("#tiers-legend").replaceChildren(...(both ? bars.map((b) => legendItem(b.label, b.color, "box")) : []));
  const fig = $("#fig-tiers");
  if (both) {
    // the title names the tier furthest, in proportion, from where skill puts players; a tier skill leaves
    // almost empty (Supersonic Legend) would make any gap look huge, so it needs half a percent first
    const room = tiers.filter((t) => t.bySkill >= 0.005);
    const off = (t) => Math.max(t.shown / t.bySkill, t.bySkill / Math.max(t.shown, 1e-9));
    const most = (room.length ? room : tiers).reduce((a, b) => (off(b) > off(a) ? b : a));
    $("h2", fig).textContent = Math.abs(most.shown - most.bySkill) < 0.002
      ? `Shown ranks match where skill puts players`
      : `${pct(most.shown)} shown in ${most.tier}; ${pct(most.bySkill)} belong there`;
    const blue = hasLayer(s) ? "Blue: the tier players were shown in at the end." : "Blue: the tier players were shown in at the end, which is the band their rating fell in.";
    const scaleNote = s.ranks.shares
      ? `on tiers placed so that a pool rated exactly at its skill would split like the published shares${onPreset() ? " in the notes above" : ""}.`
      : `on the same scale, which puts ${rankName(s.ranks)(0)} at rating ${num(s.ranks.bottom)} and ${tiers[0].tier} from ${num(s.ranks.top)}.`;
    $(".sub", fig).textContent = `${blue} Grey: the tier their true skill falls in, ${scaleNote}`;
  } else {
    const modal = tiers.reduce((a, b) => (b.shown > a.shown ? b : a));
    $("h2", fig).textContent = `${pct(modal.shown)} of players are shown in ${modal.tier} after ${num(s.season.rounds)} rounds`;
    $(".sub", fig).textContent = "Share of players in each rank at the end of the season.";
  }
}

// --- tables ----------------------------------------------------------------------------------------------

function table(node, head, rows, caption) {
  node.replaceChildren();
  if (caption) { const c = document.createElement("caption"); c.textContent = caption; node.appendChild(c); }
  const tr = document.createElement("tr");
  for (const hd of head) { const th = document.createElement("th"); th.textContent = hd; th.scope = "col"; tr.appendChild(th); }
  const thead = document.createElement("thead");
  thead.appendChild(tr);
  node.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const row of rows) {
    const r = document.createElement("tr");
    row.forEach((cell, i) => { const td = document.createElement(i === 0 ? "th" : "td"); if (i === 0) td.scope = "row"; td.textContent = cell; r.appendChild(td); });
    tbody.appendChild(r);
  }
  node.appendChild(tbody);
}

function drawGroups() {
  const p = last.report.population, ranks = Boolean(last.report.ranks?.tiers[0]?.bySkill !== undefined);
  const head = ["", "players", "left", "median games", "won", "won against the pool", "lopsided games", "placed after", ...(ranks ? ["shown there after"] : [])];
  const rows = p.cohorts.filter((c) => c.players > 0).map((c) => {
    const vs = c.against.find((a) => a.label === POOL);
    return [c.label, num(c.players), num(c.left), num(c.gamesMedian), pct(c.winRate), c.label === POOL ? "–" : pct(vs?.winRate), pct(c.lopsidedGames),
      c.placed ? (c.placed.gamesMedian != null ? `${num(c.placed.gamesMedian)} games` : "fewer than half") : "–",
      ...(ranks ? [c.rankPlaced?.gamesMedian != null ? `${num(c.rankPlaced.gamesMedian)} games` : "fewer than half"] : [])];
  });
  table($("#groups-table"), head, rows);
}

function drawTables() {
  const r = last.report, hasRanks = Boolean(r.ranks), pool = r.overTime[0].players !== undefined;
  table($("#over-time"), ["round", ...(pool ? ["players"] : []), "sorts by skill", "stronger wins", "rating 1st / 50th / 99th percentile", ...(hasRanks ? ["median rank", "rank sorts by skill"] : [])],
    r.overTime.map((c) => [num(c.round), ...(pool ? [num(c.players)] : []), c.sortsBySkill.toFixed(3), pct(c.strongerWins), `${num(c.ratingP1)} / ${num(c.ratingP50)} / ${num(c.ratingP99)}`,
      ...(hasRanks ? [c.rankMedian, c.rankSortsBySkill.toFixed(3)] : [])]), "Over the season");
  table($("#deciles-table"), ["tenth of skill", "average skill", "average rating", "won", "opponent's skill minus theirs", ...(hasRanks ? ["median rank"] : [])],
    r.bySkillDecile.map((d) => [String(d.decile), num(d.skill), num(d.rating), pct(d.winRate), num(d.opponentSkillGap), ...(hasRanks ? [d.rank] : [])]), "By tenth of skill, at the end");
  if (hasRanks) {
    const both = r.ranks.tiers[0].bySkill !== undefined;
    table($("#tiers-table"), ["tier", "shown", ...(both ? ["by rating", "by skill"] : [])],
      r.ranks.tiers.map((t) => [t.tier, pct(t.shown), ...(both ? [pct(t.byRating), pct(t.bySkill)] : [])]), "Players in each tier at the end");
  } else $("#tiers-table").replaceChildren();
}

// --- start -----------------------------------------------------------------------------------------------

function start() {
  if (matchMedia("(max-width: 899px)").matches) $("#settings-wrap").open = false;
  buildReport();
  bindForm();
  const link = readHash();
  if (!apply(link.scenario, { from: "link" })) apply({});
  followPreset(link.name);
  window.addEventListener("hashchange", () => {
    const next = readHash();
    if (!same(next.scenario, given)) apply(next.scenario, { from: "link" });
    followPreset(next.name);
  });
}

start();
