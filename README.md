# losers-queue

A simulator for ranked systems. Describe a player population and a ranked system, play a season, and see
what the players would go through: how fast the ladder sorts them, how lopsided their games are, their
streaks, who ends up at the top and how many would quit. It's plain JavaScript with no dependencies, so the
same code runs in Node and in a browser.

**Try it in your browser: [jeffdoesmath.github.io/losers-queue/web/](https://jeffdoesmath.github.io/losers-queue/web/)**

![The browser page after a season of the Valorant preset: each dot a player, true skill across, rating up, ranks as bands](docs/page.png)

## What it finds

Each of these is a scenario file in `examples/`, and [docs/findings.md](docs/findings.md) has the tables.

- **A fair matchmaker already looks rigged.** Matching players by rating alone, with no streak logic anywhere,
  you win 47.5% of the games after five wins in a row and 52.5% after five losses. After a win streak your
  rating has run ahead of your skill, so your next opponents are better than you.
  ([streaks](docs/findings.md#a-fair-matchmaker-already-looks-rigged))
- **A matchmaker that does read streaks hides in your results, not in your opponents.** An engagement-driven
  matchmaker (EOMM) that hands losing players weaker opponents shows up in 29% of players' own results after
  1,000 games, and in 90% of their opponents' ratings after 50.
  ([EOMM](docs/findings.md#a-matchmaker-that-does-look-at-streaks))
- **Ratings stretch at both ends.** When a matchmaker pairs equals, one 300-game season under Elo puts 352
  players in Master where skill puts 76. Published rank shares overfill their end tiers the same way.
  ([visible ranks](docs/findings.md#visible-ranks), [real ladders](docs/findings.md#eight-real-ladders))
- **The rating finds a smurf before the rank does.** Glicko-2 places a smurf's rating in 10 games against 49
  for Elo, but the rank everyone sees takes about 60 games under both, because a win's rank points are capped.
  ([smurfs](docs/findings.md#smurfs-and-newcomers))
- **A visible reset keeps games fair and leaves ranks saying little for a while.** With everyone shown at Iron
  and the hidden rating kept, half of all players need 87 games before their rank is within a division of
  their rating. ([resets](docs/findings.md#everyone-starts-at-the-bottom))
- **"Ex-Immortals are Plat now" needs the rest of the base to improve by about 2.5 standard deviations.** A
  player who stops improving only falls as fast as everyone else gets better.
  ([players getting better](docs/findings.md#players-getting-better))

## Play a season in the browser

The page is at [jeffdoesmath.github.io/losers-queue/web/](https://jeffdoesmath.github.io/losers-queue/web/). To run it from a clone:

```bash
npm run page        # then open http://localhost:8123/web/
```

The page is a form over the same settings as the JSON below. Each time a setting changes it plays the
season in a background thread and draws the report as the rounds come in:

- a fixed sample of players as dots, true skill across and rating up, with the ranks as bands behind them,
  and a slider to step through the season;
- how well the ratings, and the shown ranks if there are any, sort players by skill as the season goes;
- how often players won their next game after runs of 1 to 5 wins or losses;
- the win rate of each tenth of the pool by skill;
- with ranks, the share of players shown in each tier next to the share whose skill belongs there, and with
  players joining, each group's season.

Every setting goes into the page's address, so a link replays the same season. The address holds only what
differs from the defaults: the scenario's JSON, UTF-8, in URL-safe base64 after `#s=`. "Start from" loads one
of the scenario files in `examples/`, among them eight real games' ladders, which come with notes on what is
sourced and what is assumed. While the settings are still a preset's own, the link names it too (`&p=`), so
the notes come back with it. The JSON box takes anything the form doesn't show, and "Download the report"
saves the scenario with its report.

The page is static files: any web server pointed at the repository will do (browsers won't load the modules
from `file://`), and it needs a browser that runs module workers, which every current one does.

## Run a scenario

```bash
node scripts/run.js examples/shapes/poisson.json
```

A scenario is a JSON object holding only the settings that differ from the defaults. All of them:

```json
{
  "players": 5000,
  "skill": { "shape": "normal", "mean": 1500, "sd": 300 },
  "joins": [],
  "activity": null,
  "improvement": { "learning": null, "basePerGame": 0, "frozen": 0 },
  "game": { "curve": "logistic" },
  "rating": { "system": "elo", "k": 32, "start": "skill", "floor": null },
  "ranks": null,
  "matchmaker": { "type": "fair", "window": 50, "group": 8 },
  "season": { "warmup": 0, "rounds": 300 },
  "churn": { "base": 0.02, "perLoss": 0.01, "leave": false },
  "seed": 1
}
```

| setting | what it does |
|---|---|
| `skill` | How true skill is spread. `shape` is `normal`, `uniform`, `poisson` (with `lambda`), `lognormal` (with `sigma`), `twoGroups` (with `share` and `gap`) or `list` (with your own `values`). Every shape but `list` is scaled to the same `mean` and `sd`, in rating points, so populations can differ in shape alone. |
| `joins` | Players who arrive during the season, as a list of streams: `{ "label": "smurfs", "perRound": 2, "skill": { "mean": 2100, "sd": 150 } }`. `perRound` can be a fraction (0.25 is one every 4 rounds), `from` and `until` limit the rounds, `skill` changes the starting pool's spread, and `rating` sets their first rating. Each joiner starts as a new player. |
| `activity` | `null` (everyone plays every round) or `{ "min": 0.05, "max": 1 }`: each player's chance of playing a round, spread evenly on a log scale between the two. |
| `improvement` | Players getting better: their own learning curve, the whole base improving each game, and a share of players who stop improving. |
| `game.curve` | How a skill gap becomes a win: `logistic` (what Elo assumes) or `normal` (Elo's original model). |
| `rating` | `system` is `elo` (with a `k`: a number, `"fide"` for FIDE's 40/20/10 rules, or your own rule; and a `floor`), `glicko2` (Glickman's settings), `openskill` (Weng-Lin, as the openskill libraries do it) or `points`, a fixed-points ladder like For Honor's. `start` is `"skill"` (a season in progress: everyone rated at their true skill, with a settled player's uncertainty) or a number (everyone starts there as a new player). |
| `ranks` | `null`, or the ranks players see. `{}` gives League's (Iron IV to Master, 100 LP a division) shown over the hidden rating, which the matchmaker still uses. `tiers`, `divisions`, `pointsPerDivision` and `divisionNames` change the ladder. Where the tiers sit, in one of three ways: `shares` (the share of players in each tier, as a game or a tracker publishes it; the tiers go where a pool rated at its true skill would split that way), `cutoffs` (the rating each tier starts at), or `bottom` and `top` (the ratings at the lowest division's 0 and where the top tier starts, the tiers evenly between). `shown` is `"points"` (LP, RR or RP of their own on top of the rating) or `"rating"` (the rank is the band the rating falls in, as in Rocket League and CS2, with no LP settings). With points, `start: "bottom"` shows everyone at 0 to begin with (a visible reset), and `perGame`, `perLoss` (when a loss costs a different amount from what a win pays), `pull`, `min` and `max` set how far a game moves them. Over a `points` ladder the ranks name the points themselves (For Honor's by default). |
| `about` | Notes that travel with a scenario and change nothing in it: a `name`, what is `sourced` and what is `assumed` (lists of sentences), and the `sources` (links). The game presets carry them. |
| `matchmaker` | `fair` pairs players close in rating, about `window` points apart. `random` ignores ratings. `eomm` picks the pairing in each `group` of nearby players that keeps expected quits lowest. |
| `season` | `warmup` rounds before the report starts, then `rounds` rounds. Each round everyone in the pool plays one game, or with `activity`, everyone who shows up. Players join and leave only after the warm-up. |
| `churn` | The chance of quitting after a game: `base`, plus `perLoss` for each loss in a row. With `leave` false nobody actually leaves and quits are only counted; with `true` they are gone for good. |

From code:

```js
import { runScenario } from "./src/scenario.js";
const report = runScenario({ skill: { shape: "uniform" }, season: { rounds: 500 } });
```

The report holds:

- the population as drawn;
- the ratings at checkpoints: how well they sort players by skill, how often the stronger player wins and
  how often the weakest tenth does, the spread, how far the scale has stretched, and how many of the top 1%
  by rating really are the top 1%;
- win rates and opponents by tenth of skill;
- streaks next to what a fair coin gives over the same games: the game after a run, long losing runs, time
  spent below your starting rating, never coming back to it, and how your opponents' ratings change after a
  run;
- how far apart paired players are, how far ratings wander from skill and how fast a gap halves, how many
  players held the top 1% at some point, and expected quits;
- where they apply: who sits on a rating floor, a points ladder's stand-still win rates, players split into
  thirds by how much they improved, and where frozen players fall to;
- when players join, leave or skip rounds, each group's season (the starting pool and each stream of
  joiners): how many left, how far their ratings were from their skill after 10, 25, 50... games, how long
  they took to get within 100 points of it, and how they did against each other group;
- with ranks, the median rank over time, the share of players shown in each tier next to where their
  ratings and skills would put them, who is shown at 0, the median rank by tenth of skill, and how long
  shown ranks take to catch up with ratings.

A typo in a setting is an error, not a silent default.

## Running it

Needs Node 20 or later and nothing else.

```bash
npm test                                   # checks the exact walk numbers against brute force, and the simulator
npm run scenario -- examples/shapes/*.json # runs scenario files and prints what happened
npm run numbers                            # reruns every example (about 10 minutes) and writes results/
npm run page                               # serves the browser page at http://localhost:8123/web/
```

The code is plain JavaScript modules that also run in a browser. [ARCHITECTURE.md](ARCHITECTURE.md) explains
the model and the files.

## What it leaves out

- Every game is 1 vs 1. Team queues would change who is matched and how a result is shared out, not the
  rating code.
- How likely a player is to quit after a loss is a guess (`src/churn.js`), so the quit counts compare
  matchmakers under one assumption rather than predict any game's.
- No game publishes its rating formula. The game presets run Glicko-2 underneath and say in their `about`
  which parts are sourced and which are assumed.

## Licence

MIT
