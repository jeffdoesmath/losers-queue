# Architecture

How the code is laid out and why. The README says what the project is for; this file is for someone
changing the code.

Most people should only need `src/scenario.js`: a scenario is plain data (JSON) naming a population, a win
curve, a rating system, a matchmaker and a season, and `runScenario` turns it into a report. Everything
below it is the engine.

## The model

Every player has a **true skill** `s`, never shown to the matchmaker. Every player also has a **rating**
`r`, which the matchmaker sees and the rating system updates after each game.

Skill is drawn from a chosen shape (`skills.js`), normal by default. True skill is fixed unless a run asks otherwise. With `learning`, each player improves with every game they
play, `s = base + gain * (1 - exp(-games / tau))`, so newcomers climb fast and veterans have flattened out.
With `world`, the whole player base improves by a fixed amount per round on top of that (techniques
spreading, the meta moving on). With `frozen`, a share of players stop improving: their own learning stops
and they miss the world's gains, but they keep playing.

A game between A and B is won by A with probability `curve(s_A - s_B)`. By default that is Elo's logistic
curve, `elo(d) = 1 / (1 + 10^(-d / 400))`, and `curves.js` has a normal one too. The rating system keeps its
own curve (Elo always uses the logistic one to turn *ratings* into expected scores), so the two can
disagree, as they would in a real game. When they agree, a perfectly calibrated system has `r = s` and
every fair match is a coin flip.

One **round** = everyone in the pool plays one game, or with `activity`, everyone who shows up (if that
is an odd number, one sits out). The matchmaker splits them into pairs, the games are played, ratings
update, and each player's history gets one entry per game: result, rating before, rating after, the
opponent, their true skill and rating. Each player also carries their current run of wins or losses, which
EOMM reads.

The pool can change during the recorded rounds. `joins` streams add new players at the start of a round
(new to the rating system too: `init(p, true)`), and `leave` takes a player out for good after a game, with
a chance read from their run, like EOMM's churn. A history then covers only the games that player played,
and says when they `joined`, which stream (`cohort`) and when they `left`. Nothing joins or leaves during
the warm-up, so the warm-up only settles the starting pool. Games are 1 vs 1 for now. Team queues are a later change to `match` and `play`,
not to the rating code.

Runs are seeded. The same seed and options give the same histories on every machine, in Node and in the
browser.

## Files

| file | what it holds |
|---|---|
| `src/scenario.js` | The scenario format: `DEFAULTS`, `normalize` (fills in defaults, rejects unknown settings) and `runScenario` (plays the season, returns a JSON-ready report; `onRound` sees the pool after every reported round, which is how the page draws the season as it goes). The report's parts are listed in the README. `rankScale` gives a scenario's ranks as points over the rating and back. |
| `src/skills.js` | Skill shapes: normal, uniform, Poisson, lognormal, two groups, your own list. All but the list are scaled to a given mean and sd. `describe` summarises a set of skills; `skillQuantile` gives the skill at a given share of the pool. |
| `src/ratings.js` | Rating systems the simulator calls after each game: Elo with a K rule (a number, FIDE's 40/20/10, or your own), Glicko-2 (`glicko2Period` is Glickman's steps 2-8) and OpenSkill (Weng-Lin Bradley-Terry, `openSkillGame`). |
| `src/curves.js` | Win curves: how a true skill gap becomes a chance of winning. |
| `src/rng.js` | A seeded generator (`mulberry32`) and normal draws. Nothing else in the code calls `Math.random`. |
| `src/walk.js` | Exact numbers for the fair ±1 walk: the chance of being back at the start after n steps, the chance of not having come back yet, how the time splits above and below the start, and losing-streak odds. No simulation. |
| `src/elo.js` | The Elo curve and the Elo update. |
| `src/matchmaking.js` | Matchmakers. Each takes the pool and the RNG and returns pairs. `fair` pairs by rating, `random` ignores it, `eomm` picks the pairing that keeps expected quits lowest within groups of nearby players. |
| `src/churn.js` | The chance a player quits after a game, from the run of results it leaves them on (`streakChurn`), and expected quits per game read off histories. The simulator carries quits out only when given `leave`. |
| `src/sim.js` | `simulate(options)`: builds the pool, runs the rounds, returns every player's history. Options include a `floor` on the rating, a visible-rank `ladder`, players who join (`joins`), leave (`leave`) or play only some rounds (`activity`), and an `observe` callback that sees the pool after every round. |
| `src/ranks.js` | Rank names over points: League's and For Honor's tiers and divisions, `rankName` ("Gold II"), `tierOf`, and `tierScale`, which turns ratings into points when the tiers are uneven. A scenario's `ranks` lays them over the `ladder.js` points (a hidden rating) or over a points ladder's own points. |
| `src/ladder.js` | A visible rank (points, like RR or LP) on top of the rating: floored at 0, no top, pulled toward where the rating says it should be. It never changes the rating or the matchmaking. `startAtZero` puts everyone at 0 whatever their rating (League's 2027 visible reset). `perLoss` makes a loss cost a different amount from what a win pays; the rank then settles (perGame - perLoss) / (2 x pull) points above where the rating puts it. |
| `src/points.js` | A fixed-points ladder with no hidden rating, used as `simulate({ system })`: set gains and losses by rank, a streak bonus, demotion protection at each rank's floor. `FOR_HONOR_DUEL` holds For Honor's Season 0 Duel numbers. `drift` and `standStill` give the exact average move inside a rank. |
| `src/stats.js` | Reads histories: win rate after a streak, the share of a season spent below the starting rating, longest losing streaks, how far ratings sit from true skill. |
| `scripts/run.js` | Runs scenario files and prints what happened; `--out` writes the reports. `npm run scenario -- file.json`. |
| `web/index.html` | The browser page: the settings form (each field names its setting with `data-path`) and the empty report. |
| `web/app.js` | The page's logic. Keeps the scenario as given (only what differs from the defaults), mirrors it into the form, the JSON box and the link, starts a worker for each change, and draws the report. |
| `web/worker.js` | Plays a scenario off the main thread. Sends 60 frames (a fixed sample of players: skill, rating, shown rank, group; and how well ratings sort the whole pool), then the report. |
| `web/charts.js` | Small SVG helpers: a chart at its box's real width, scales, ticks, gridlines, one shared tooltip, redraw on resize. |
| `web/style.css` | The page's look, light and dark. |
| `scripts/serve.js` | A static server for the page (`npm run page`), since browsers won't load modules from `file://`. |
| `examples/` | Scenario files, one folder per question; `npm run numbers` writes each folder's reports to `results/<folder>.json`. `streaks/`: the fair matchmaker's loser's queue under Elo K 32 and 16. `eomm/`: EOMM against the fair matchmaker with the same groups. `shapes/`: five skill shapes with the same mean and spread. `systems/`: the rating systems from a fresh start and on a settled pool. `population/`: smurfs and weaker newcomers joining under each system, quitting, and part-time players. `ranks/`: League's ranks over a settled season, and smurfs climbing them. `resets/`: five ways to start everyone at the bottom (or the middle), then with grinders and casuals mixed. `floors/`: a floor on the rating against one on the visible rank, over 2,000 rounds. `top/`: whether the scale stretch stops, and who holds the top 1% over an act. `learning/`: learning curves, and frozen players while the base improves, read by share of the pool. `games/`: eight real games' ladders, each with an `about` saying what is sourced and what is assumed. |
| `scripts/results.js` | `npm run numbers`: reruns every folder in `examples/` and the detection test. `npm run numbers -- resets` reruns one folder. |
| `scripts/caught.js` | Whether one player could tell two matchmakers apart from their own games: plays a baseline scenario and a suspect one and reports, by history length, the share of the suspect's players past the line only 5% of the baseline's cross. Writes `results/caught.json` for EOMM. |
| `data/` | `ladders.json`: how 16 games handle the bottom, the top and resets, with sources. `distributions.json`: published rank distributions, marked official or tracker, and sources saying player bases improve. |
| `docs/` | `findings.md`: every example's tables, with the folder each came from. `math.md`: the random walk under the streak numbers. `page.png`: the README's picture of the page. |
| `test/` | `node --test`. The walk numbers are checked against brute force over all paths for small n; the simulator is checked against the walk where they must agree. `test/presets.test.js` checks that published shares come back out of a run, that a band of the rating follows it exactly, and that every game preset cites only sources in `data/`. `test/report.test.js` checks the report's coin against the exact walk, and its weakest-tenth, floor and rank counts against recounts from the histories. |

## Decisions

- **A scenario is data, not code.** Settings are plain JSON so a scenario can be saved, diffed, put in a
  link or shipped as a preset, and the browser page can build one from form fields. Unknown settings are
  errors, so a typo can't silently fall back to a default.
- **Every experiment is a folder of scenario files.** The report measures what the first one-off scripts
  measured by hand: time spent below the starting rating next to what an exact coin gives over the same
  games, how far ratings wander from skill (the leash), how far the scale has stretched, how many players
  held the top 1%, who sits on a floor or at 0 points, a points ladder's stand-still win rates, and how
  improving and frozen players fare. So a question is JSON in `examples/`, its numbers are a file in
  `results/`, and the page can open it. The one exception compares two scenarios instead of describing one,
  whether a player can tell two matchmakers apart, and is `scripts/caught.js`, which takes two scenario
  files.
- **Every rating system uses Elo's units.** Glicko-2 already does (its internal scale is 400 / ln 10). OpenSkill's
  defaults (mu 25, sigma 25/3, beta 25/6, tau 25/300) are rescaled so that beta puts two exactly-known
  players on Elo's curve; its update is unchanged by a change of units, so this is the same system. That
  way a matchmaker window or a rating floor means the same thing whichever system is running.
- **"Settled" uncertainty is worked out, not picked.** When a scenario starts everyone at their true skill,
  Glicko-2 and OpenSkill start them at the uncertainty a player reaches after many games against equal
  opponents (`settledDeviation` iterates one game's update until it stops moving): an RD of about 60 and a
  sigma of about 43. New players get the systems' usual starting values.
- **A round is a Glicko-2 rating period.** A player plays at most one game a round, so each game is its
  own period, and a round sat out is a period with no games: RD grows by the volatility (Glickman's step
  6), capped at a new player's 350 as Glicko-1 and Lichess do. The simulator calls the system's `idle` for
  everyone in the pool who didn't play. OpenSkill has no such step (the libraries leave time away to the
  game), so it has no `idle`.
- **Joiners are new players; regulars keep their settled state.** `init(p, joining)` gives joiners the
  system's new-player uncertainty (and FIDE's K 40 for 30 games) whatever the starting pool got. Their first
  rating is where the scenario says a new player starts (`rating.start` when it's a number, otherwise the
  starting pool's average skill), because a real system can't see a newcomer's skill. Fractional
  `perRound` is spread by whole players (0.25 is one every fourth round), not drawn at random, so two
  scenarios with the same streams get the same arrivals.
- **Ranks are a view, not a rule.** A scenario's `ranks` adds the `ladder.js` points over a hidden rating
  and names them; the ladder draws no random numbers and the matchmaker never reads it, so a season with
  ranks plays exactly the same games as one without (a test checks this). Their default place on the
  skill scale is League's (Iron IV 0 at the 2nd percentile, Master at the 99.1st, on a normal spread:
  2.054 sd below and 2.366 sd above the average), worked out from the scenario's own skill mean and sd.
  "Shown where their skill belongs" uses the same 100 rating points as a rating being placed, turned into
  points (211 LP with the defaults), so the two can be compared; a division would be a stricter test.
- **Groups are compared by what they did, not by a summary of the pool.** With joins, the report follows
  each group (`population.cohorts`): rating minus skill after 0, 10, 25... games (counting only players who
  got that far), games until a rating first comes within 100 of skill, quits per 1,000 games, and win rate
  and lopsided games (400+ skill points apart) against each other group, read from each game's opponent.
- **Skill shapes share a mean and sd.** Comparing a normal pool with a uniform one of a different spread
  would mostly measure the spread. Scaling every shape to the same mean and sd leaves only the shape.
  Poisson is the exception that keeps its character: whole-number levels, so many players tie.
- **Ties in skill are split by pool order.** Tenths of skill are equal-sized even when many players share a
  level, and the top-1% check counts players on the boundary level by the share of it that fits in the top
  1%, which is what breaking ties at random gives on average.

- **Plain JavaScript modules, no build step, no dependencies.** The same files run under `node` and in the
  browser page, and GitHub Pages can serve the repo as it is. Types are in JSDoc comments.
- **True skill is fixed by default.** Real players improve and tilt. Leaving that out of the main runs means
  any streakiness there comes from the matchmaker and the rating system alone. `learning`, `world` and
  `frozen` turn improvement on, and draw from the generator only when they're used, so the runs without
  them give the same numbers as before.
- **The walk module is exact, not simulated.** It is the baseline: what a perfectly fair coin does. The
  simulator is then compared to it, so a difference means the rating system did something.
- **Ratings start at true skill, and results are quoted for the middle half of the pool.** When a matchmaker
  pairs equals, a game between them says nothing about how far apart the rating scale should be, so the
  scale slowly stretches: top ratings drift up and bottom ones down, run after run (with a 10-point window
  the fitted slope of rating on skill reached 1.34 after 300 rounds; a random matchmaker stayed at 1.03).
  A wider window holds the scale in place but makes matches lopsided. So `simulate({ calibrated: true })`
  starts everyone at their true skill, the fair matchmaker's window defaults to 50 points (paired players
  end up 47 rating points apart in the median game, the report's `matchGap`), and `stats.middleHalf` keeps the players between the 25th and 75th
  percentile of skill, where the stretch is small. Across windows of 25 to 150 points, the win rate after 5
  or more wins stayed between 46.4% and 47.5% at K = 32.
- **The stretch is real model behaviour, not a bug.** A separate NumPy implementation gives the same thing.
  Pairing players by true skill gives no stretch, and pairing by rating does: near the top, the players
  rated as high as you are more often weaker players who are overrated than stronger players who are
  underrated (there are more weaker players), so you beat them more than the ratings expect and your
  rating climbs. The bottom mirrors it. With a 50-point window the slope of rating on skill kept growing
  (3.4 after 8,000 rounds). With a 150-point window it settled at 1.2. `examples/top/` has the runs and
  every report's `ratingSlope` tracks it.
- **EOMM works inside the fair matchmaker's groups.** Finding the best pairing of a whole pool is a
  minimum-weight perfect matching, too slow to run on 10,000 players every round in plain JavaScript. So
  `eomm` sorts by rating with the same noise as `fair`, cuts the order into groups of 8 and tries all 105
  pairings of each group. `fair` is the first of those pairings, so the two differ only in what EOMM
  changes, and with a churn model that ignores results they are the same (a test checks this). The
  matchmaker estimates win chances from ratings, since it can't see true skill. The paper's churn model was
  fitted to EA's data and its full text couldn't be read for this; `streakChurn`'s shape (losing streaks
  make people quit) is an assumption.
- **Resets use the same simulator.** `ratingStart` starts everyone at one rating, `system` swaps Elo for
  another update rule (`points.js`), and `activity` gives each player a chance of playing each round, so
  some grind and some barely play. For Honor's matchmaker isn't documented; the runs
  match on its points, and its Master and Grandmaster rule ("5 to 20 based on player skill") is a flat 12.5
  here, so numbers for those ranks mean little.
- **League LP is placed on the skill scale by hand.** Iron IV 0 is the 2nd percentile of skill and Master
  0 the 99.1st, with 400 LP a tier. With skill spread normally that puts 7.7 / 13.7 / 22.2 / 24.5 / 18.4 / 9.4 /
  3.2 / 0.9% of players from Iron to Master+, close to the tracker sample in `data/distributions.json`.
- **Ratings and ranks are separate.** Games show a rank (LP, RR, SR) that moves in fixed-ish steps and is
  pulled toward the hidden rating. `ladder.js` is that layer. The games don't publish their formulas, so
  it copies the structure (a floor at 0, no top, bigger gains when the rating is above the rank), not their
  numbers.
- **Tiers can sit where a game's published shares put them.** `ranks.shares` gives the share of players in
  each tier, and each tier starts at the skill that share of the pool lies below (`skillQuantile`: exact for
  normal, uniform and lognormal spreads, otherwise read off 50,000 seeded draws). So a pool rated exactly at
  its skill splits the way the game says its players do, and the report's "by skill" column is the published
  one. The lowest tier has no lower edge, so its 0 sits one tier-width below the next tier's start. Each
  tier's points are spread evenly over its ratings (`tierScale`), so a narrow tier moves more LP per rating
  point. Evenly spaced tiers keep the straight line they had before,
  so no old result moves.
- **A rank can be a band of the rating.** With `shown: "rating"` there is no LP layer: the rank is read off
  the rating, as Rocket League and CS2 show it. LP settings are then an error, and the report leaves out what
  only a layer has (how far ranks lag ratings).
- **A game preset says what it assumed.** No game publishes its rating formula, so the presets run Glicko-2,
  1 vs 1, and say so. Each preset's `about` lists what comes from a source and what is assumed, and cites
  only sources in `data/`, which a test checks. `normalize` passes `about` through and the simulator ignores
  it.

- **The page is a view of the scenario format, not a second simulator.** It imports `src/scenario.js` and
  runs `runScenario` unchanged, so a season on the page and the same JSON in `scripts/run.js` give the same
  report. The form only edits a scenario object; anything it has no field for goes in the JSON box.
- **The link is the scenario.** The address holds the scenario as given, as base64 JSON after `#s=`, with
  every setting the defaults already have dropped (a setting is dropped when normalizing without it gives the
  same result). Runs are seeded, so a link replays the same season. Links stay short, and a link made today
  still means the same season as long as the defaults don't change.
- **A change ends a season still playing.** A season can take a few seconds, and the simulator has no pause
  point, so a newer change ends the running worker and starts a fresh one rather than queueing behind it. The previous report stays on
  screen, faded, until the new season's first frame arrives.
- **The picture draws a sample, the numbers use everyone.** The dots are every k-th player by id (at most
  about 1,600), the same people in every frame, so the slider shows them moving. Sorting over time is
  computed on the whole pool in the worker; everything else comes from the report.
- **A preset's name stays only while its settings do.** The menu shows a preset, and its notes, while the
  scenario with defaults filled in is the preset's own; any change makes them the reader's own settings, and
  changing it back brings the preset back. The link then carries the preset's name after the settings
  (`&p=`), only so the notes come back; the settings alone still say which season it is.

## Running

```bash
npm test            # node --test
npm run numbers     # every scenario in examples/ and the detection test; writes results/
npm run scenario -- examples/shapes/poisson.json   # one or more scenario files
npm run page        # the browser page at http://localhost:8123/web/
```
