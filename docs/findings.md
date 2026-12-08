# What the examples find

The scenario files in `examples/` played through, with the numbers read from `results/`, which
`npm run numbers` writes. Each section names its folder, so any table here can be rerun, or opened in the
browser page and changed.

## Same average, same spread, different shape

Five populations with the same mean (1,500) and standard deviation (300), 10,000 players, everything else
at the defaults, over 300 games (`examples/shapes/`):

| | normal | uniform | Poisson, λ = 4 | lognormal, σ = 0.5 | two groups, 20% sitting 3 sd higher |
|---|---|---|---|---|---|
| skewness | 0.00 | 0.00 | 0.51 | 1.61 | 0.66 |
| distinct skill levels | every player | every player | 15 | every player | every player |
| the top 1% by rating who are really top 1% | 83% | 42% | 85% | 91% | 87% |
| the stronger player wins | 60.0% | 59.5% | 57.1% | 59.5% | 59.8% |
| win rate, weakest tenth / strongest tenth | 46.7% / 53.3% | 46.1% / 53.8% | 46.3% / 52.9% | 45.5% / 52.5% | 46.0% / 52.7% |

A uniform pool has no top tail: its top 1% spans about 10 rating points, while a rating wanders about 70
points around true skill (`results/streaks.json`), so the ladder's top 1% is mostly the wrong people. A long
top tail spreads the best players out, and the ladder finds them. With only 15 skill levels in the Poisson pool, many games are between players
of exactly equal skill, so the stronger player wins less often.

## Rating systems

Elo with three K rules, Glicko-2 and OpenSkill, on the same 10,000 players (normal skill), 300 games each
(`examples/systems/`). All three work in the same units: 1,500 in the middle, and a 400-point gap expected to
score about 91%. Glicko-2 matches the worked example in Glickman's paper and OpenSkill the openskill
libraries' first example (`test/ratings.test.js`).

A new game: everyone starts at 1,500 as a new player.

| | Elo, K 16 | Elo, K 32 | Elo, FIDE's K | Glicko-2 | OpenSkill |
|---|---|---|---|---|---|
| how well ratings sort players, after 10 games | 0.864 | 0.867 | 0.868 | 0.889 | 0.882 |
| after 25 games | 0.941 | 0.937 | 0.936 | 0.960 | 0.948 |
| after 100 games | 0.978 | 0.971 | 0.981 | 0.989 | 0.986 |
| the stronger player wins, over the season | 67.1% | 64.8% | 64.9% | 60.8% | 60.7% |
| win the game after exactly 5 losses | 53.0% | 55.5% | 54.1% | 51.8% | 52.6% |

A season in progress: everyone starts rated at their true skill.

| | Elo, K 16 | Elo, K 32 | Elo, FIDE's K | Glicko-2 | OpenSkill |
|---|---|---|---|---|---|
| how well ratings sort players, after 300 games | 0.992 | 0.986 | 0.991 | 0.991 | 0.995 |
| ratings of the 1st and 99th percentile after 300 games (true skill: 815 and 2,187) | 749 and 2,260 | 586 and 2,401 | 718 and 2,271 | 698 and 2,289 | 784 and 2,220 |
| win the game after exactly 5 wins / 5 losses | 48.0% / 51.7% | 46.4% / 53.4% | 47.4% / 52.1% | 47.5% / 52.4% | 48.5% / 51.2% |

Starting fresh, the systems that track how sure they are sort the pool fastest, so fewer games are stomps
while the ladder fills in: the stronger player wins 61% of the season's games under Glicko-2 and OpenSkill,
against 65-67% under Elo. Once settled they act like a fixed K: Glicko-2's uncertainty settles at an RD of
60, where a win between equals moves 10 points (Elo with K = 20.5), and OpenSkill's at 43, where it moves 5
(K = 10). That makes settled OpenSkill the least noisy here: it sorts best, its scale stretches least, and
the loser's-queue pattern is weakest. The cost of a small K is following players whose skill changes,
which the next scenarios measure.

## Smurfs and newcomers

Players can join during a season. Each one is a new player: they start where a new player starts (1,500
here, the regulars' average), with the rating system's new-player uncertainty. In both scenarios below,
10,000 regulars start rated at their true skill and the season is 300 rounds.

Smurfs: two a round, 600 in all, strong players on new accounts (skill 2,100 ± 150, two standard deviations
above the average; `examples/population/smurfs-*.json`).

| | Elo, K 32 | Elo, FIDE's K | Glicko-2 | OpenSkill |
|---|---|---|---|---|
| games until half the smurfs are within 100 points of their skill | 49 | 56 | 10 | 10 |
| a smurf's rating minus skill after 10 games | -470 | -437 | -120 | -130 |
| regulars' win rate against smurfs | 32.6% | 33.5% | 41.1% | 42.6% |
| games between a regular and a smurf with 400+ skill points between them | 14.2% | 11.1% | 2.8% | 3.5% |
| regulars' rating minus skill after 300 rounds | -36 | -21 | -8 | -3 |

A win against an equally rated player is worth K/2 under Elo, 16 points at K 32, so a smurf 600 points under
needs dozens of games to get out of the regulars' way. FIDE's K of 40 for the first 30 games gets them out
of the worst mismatches sooner, then K 20 makes the rest of the climb slow. Glicko-2 and OpenSkill start a
new player very uncertain, so each early win moves them much further and they are placed in about 10 games.
With a fixed K, Elo only moves points between players, so the smurfs' climb comes out of the regulars'
ratings.

Weaker newcomers: 20 a round, 6,000 in all, weaker than the average regular (skill 1,200 ± 250;
`examples/population/newcomers-*.json`).

| | Elo, K 32 | Elo, K 32, newcomers start at 1,200 | Glicko-2 | OpenSkill |
|---|---|---|---|---|
| regulars' rating minus skill after 300 rounds | +110 | +13 | +29 | +12 |
| games until half the newcomers are within 100 points of their skill | 40 | 11 | 3 | 4 |
| newcomers' rating minus skill after 100 games | +73 | -22 | +6 | 0 |
| regulars' win rate against newcomers | 57.1% | 51.9% | 53.8% | 53.6% |

Under Elo every newcomer who starts 300 points too high hands those points to the regulars on the way down.
After one season the whole ladder has inflated: the average rating is still 1,499, the average skill has
fallen to 1,388, and a regular rated 1,600 plays like a 1,490. Even the newcomers stay overrated, because
they are measured against inflated regulars. Under Glicko-2 and OpenSkill an uncertain newcomer's rating
falls fast while the settled regular who beat them gains little, so far fewer points change hands. Starting
newcomers where they really are works under Elo too, when you know where that is.

Players can also leave (`churn.leave`) and play only some rounds (`activity`). Under the assumed quitting
model (0.1% after any game plus 0.1% for each loss in a row; `examples/population/newcomers-quitting.json`),
the overrated newcomers quit 2.4 times per 1,000 games against 1.9 for the regulars. A rating system that
tracks uncertainty also grows it while a player sits rounds out: Glicko-2 grows RD by the player's
volatility for each round they miss (Glickman's step 6), up to a new player's 350
(`examples/population/part-time-glicko2.json`).

## Visible ranks

`ranks` lays tiers and divisions over the rating, the way League shows LP over a hidden MMR. With `{}`,
Iron IV 0 sits at the 2nd percentile of skill and Master at the 99.1st. A win pays about 20 LP, more when
the rating is above the rank, and at most 35 (`src/ladder.js`; Riot doesn't publish its formula, so this
is the shape, not its numbers).

Nobody gets better in these seasons, and the shown ranks spread out anyway. 10,000 players start rated at
their true skill and play 300 rounds (`examples/ranks/league-season-*.json`):

| players shown in | at the start | after 300 rounds, Elo K 32 | Glicko-2 | OpenSkill |
|---|---|---|---|---|
| Iron | 805 | 1,388 | 1,135 | 923 |
| Master | 76 | 352 | 194 | 121 |

This is the scale stretch from "Floors and the top" seen through ranks: when the matchmaker pairs equals,
ratings drift apart at both ends, and ranks follow ratings. Under Elo with K 32, one season puts more than
four times as many players in Master as belong there.

The smurfs from above (two a round), now with League's ranks on top (`examples/ranks/smurfs-*.json`):

| | Elo, K 32 | Glicko-2 | Glicko-2, LP gains up to 70 |
|---|---|---|---|
| games until half the smurfs' ratings are within 100 points of their skill | 49 | 10 | 10 |
| games until half are shown within 211 LP of it (the same 100 rating points) | 61 | 60 | 31 |
| how far below where their skill belongs they are shown after 25 games | 7.7 divisions | 7.4 | 3.2 |

Glicko-2 knows where a smurf belongs about five times sooner than Elo does, but the rank everyone sees gets there
no sooner. A smurf starts 12.8 divisions below where they belong, and at 35 LP a win that is the limit,
not the rating. Doubling the cap and the pull, as the boosted reset below does, halves the wait.

## A fair matchmaker already looks rigged

10,000 players, fixed true skills, Elo with K = 32, every player matched with someone close in rating, a
season of 300 games after 1,000 to settle (`examples/streaks/`). Numbers are for the middle half of the pool,
next to what a fair coin gives over the same 300 games.

| | coin | fair Elo matchmaker |
|---|---|---|
| win the game after exactly 5 wins in a row | 50% | 47.5% |
| win the game after exactly 5 losses in a row | 50% | 52.5% |
| lose 8 or more in a row at least once | 44.2% | 36.0% |
| spend at least 90% of the season below your starting rating | 21.0% | 12.9% |
| spend 40-60% of it below | 13.2% | 18.2% |
| never once back at your starting rating in 300 games | 4.6% | 2.6% |

After a win streak your rating has usually run ahead of your skill. The matchmaker pairs you with players
at your new rating, who are better than you, and you lose more often. It never looks at the streak.

The coin column is the drunk man's walk from Pólya's random-walk problem, and the Elo column is the same
walk on a leash tied to your true skill. [docs/math.md](math.md) has the derivations.

## A matchmaker that does look at streaks

`eomm` chooses who plays whom to keep the total chance that players quit as low as possible, after EOMM
(Chen et al., WWW 2017). Here it works inside the fair matchmaker's groups: players are sorted by rating with
the same noise, cut into groups of 8, and EOMM picks the best of the 105 ways to pair each group, where the
fair matchmaker always takes the first. How likely someone is to quit is assumed, not measured: 2% after a
win, and 1 point more for each loss in a row (`src/churn.js`). Same pool and season as the first table
(`examples/eomm/`). "Wider groups" sorts with three times the noise, which gives EOMM more room.

| | fair | EOMM | fair, wider groups | EOMM, wider groups |
|---|---|---|---|---|
| win the game after exactly 5 wins in a row | 47.5% | 45.5% | 48.2% | 40.0% |
| win the game after exactly 5 losses in a row | 52.5% | 56.7% | 52.0% | 68.8% |
| lose 8 or more in a row at least once | 36.0% | 23.3% | 37.2% | 5.0% |
| the stronger player wins | 57.6% | 57.6% | 67.5% | 66.0% |
| expected quits per 1,000 games | 29.7 | 29.3 | 30.0 | 28.4 |
| opponent's rating minus yours, after 3+ losses in a row | 0 | -53 | +6 | -147 |
| the same after 3+ wins in a row | 0 | +28 | -6 | +74 |

EOMM makes the loser's-queue pattern stronger without deciding any game: every result still comes from the
two players' skills. It hands players on a losing streak an opponent rated below them, and players on a
winning streak get the harder games. In groups that look like ordinary matchmaking that saves about 1% of
quits, and about 5% in the wider groups, under a quitting model that is a guess.

Can one player tell? `scripts/caught.js` takes two scenario files, plays both for 1,000 games, and gives the
share of the second's players whose history crosses a line that only 5% of the first's cross (here, EOMM's
players against the fair matchmaker's: `results/caught.json`). From results alone the statistic is the win rate after a loss minus the win rate
after a win. From opponents' ratings it is how much higher-rated your opponent is after a win than after a
loss.

| games in your history | 50 | 100 | 300 | 1,000 |
|---|---|---|---|---|
| your results, ordinary groups | 9.4% | 10.4% | 15.8% | 29.3% |
| your results, wider groups | 27.1% | 41.9% | 83.3% | 100% |
| your opponents' ratings, ordinary groups | 89.9% | 99.6% | 100% | 100% |

From your results alone, an EOMM that stays inside ordinary-looking matches is hard to catch: after 1,000
games, this test catches 29% of its players. What it can't hide is who it pairs you with. If you can see
your opponents' ratings, or ranks that follow them closely, 50 games are enough to catch it 90% of the
time.

## Floors and the top

Same pool, 2,000 games each, no resets. A floor can go on the number the matchmaker uses, or only on the
rank players see (`examples/floors/`; the visible rank there is RR with 0 at the 2nd percentile of skill and
Immortal 1 at the 99th, Valorant's 2,100 RR apart).

| | no floor | rating floor at the 2nd percentile | rating floor at the 10th percentile | floor on the visible rank only |
|---|---|---|---|---|
| median rating after 2,000 games (started at 1,500) | 1,501 | 1,605 | 1,743 | 1,501 |
| players sitting at the floor | none | 0.6% | 0.8% | 8.1% shown at 0 points |

A loss at the floor costs nothing but the winner still gains, so a floor on the rating adds points to the
pool every time someone at the floor loses, and they work their way up. A floor on the visible rank only
hides how far below it some players are (388 rating points on average by the end).

The top runs away with or without a floor. When the matchmaker pairs players of equal rating, the rating
scale stretches at both ends (`examples/top/`, 2,000 players): with a 50-point window the slope of rating on
skill went from 1 to 3.4 over 8,000 games and was still climbing, with a 150-point window it stopped at 1.2,
and with a random matchmaker it stayed at 1.03. Over a 300-game act among 10,000 players, the rating needed to
be in the top 1% rose from 2,416 to 2,558 with no points added to the pool, 210 different players held one
of its 100 spots at some point, and at each checkpoint 82% to 87% of the 100 were really the best 100.

## Players getting better

Every player improves with the games they play, fast at first and then flattening, and the pool mixes
newcomers with veterans (`examples/learning/curves.json`). Over one 300-game season, with players split into
thirds by how much their own skill rose (the pool's average rose 28 points):

| | improved least | middle third | improved most |
|---|---|---|---|
| skill change | +2 | +13 | +70 |
| rating change | -34 | -18 | +52 |
| win the game after exactly 5 wins | 46.7% | 46.6% | 46.9% |
| win the game after exactly 5 losses | 52.7% | 53.5% | 53.6% |

The third who improved least lost 34 rating points without getting any worse, because everyone else got
better and a rating only measures you against them. The third who improved most still win less after a win
streak: their rating runs ahead of their skill for a few games just like everyone else's.

Then the whole base improves at a steady rate and 20% of players are frozen: they keep playing but don't
improve (`examples/learning/frozen-base-*.json`). The 19 frozen players who started in the top 1% of skill,
by the share of the pool that is now more skilled than them:

| the base improves by, per game | after 300 games | 500 | 1,000 | 1,500 |
|---|---|---|---|---|
| 0 | top 0.5% | 0.5% | 0.5% | 0.5% |
| 0.25 rating points | top 1.0% | 1.5% | 3.6% | 7.8% |
| 0.5 | top 1.7% | 3.6% | 14.6% | 36.5% |
| 1 | top 5.0% | 14.6% | 60.3% | 78.6% |

Their ratings place them within 3 percentage points of these, a little higher while they are falling,
because a rating takes a while to catch up. The rating system never sees the base improving, only who beats
whom.

In Valorant's ranks as a tracker sampled them ([data/distributions.json](../data/distributions.json): Immortal
the top 1.5%, then Ascendant 6.5%, Diamond 13.1%, Platinum 19.3%, Gold 22.4%), a frozen ex-Immortal is still
Immortal if nobody else improves. After 1,500 games of the base improving a quarter of a point a game, 7.8%
of the pool is better than them, which is Ascendant; at half a point a game it is 36.5%, which is Platinum.
So "ex-Immortals are Plat now" needs the rest of the base to have improved by about 750 rating points, 2.5
standard deviations of its own skill spread, or the rank labels to have moved: Riot re-targeted them several
times, and added Ascendant in 2022.

These runs are read by share of the pool rather than through simulated ranks, because over this many rounds
the scale stretch from "Floors and the top" swells the end tiers: with Valorant-style RR over 2,000 rounds
(`examples/floors/rank-floor.json`), 14.3% of the pool is shown in Immortal and 0.8% has the skill for it.

## Everyone starts at the bottom

Five ways to start a season, same 10,000 players and matchmaker, everyone playing every round for 1,000
rounds (`examples/resets/`):

- **visible reset**: League's 2027 Ranked Rush. Everyone's shown rank goes to Iron IV 0 LP (Valorant's Iron
  1 0 RR), the hidden rating is kept.
- **visible reset, boosted**: the same with gains capped at 70 instead of 35 while the rank is far below the
  rating. Riot hasn't said how big its boost is.
- **one number, all at the floor**: Elo, everyone at Iron IV 0 with a floor there.
- **one number, all in the middle**: Elo, everyone at the same rating, no floor. The usual full reset.
- **For Honor**: Duel's Season 0 rules (`src/points.js`): fixed points, everyone at Bronze V 0, matched on
  points. Ubisoft doesn't say what the matchmaker uses.

How well the shown rank sorts players by true skill (rank correlation; 1 is a perfect sort):

| after this many games | 5 | 10 | 25 | 50 | 100 | 200 |
|---|---|---|---|---|---|---|
| visible reset | 0.152 | 0.221 | 0.419 | 0.695 | 0.965 | 0.990 |
| visible reset, boosted | 0.231 | 0.341 | 0.677 | 0.964 | 0.987 | 0.988 |
| one number, all at the floor | 0.705 | 0.804 | 0.891 | 0.928 | 0.952 | 0.966 |
| one number, all in the middle | 0.775 | 0.867 | 0.937 | 0.959 | 0.971 | 0.979 |
| For Honor | 0.754 | 0.846 | 0.932 | 0.955 | 0.962 | 0.968 |

What the games are like:

| | stronger player wins, games 6-10 | games 26-50 | weakest tenth's win rate, games 6-10 | games 26-50 |
|---|---|---|---|---|
| visible reset (either) | 59.4% | 60.7% | 46.9% | 46.0% |
| one number, all at the floor | 79.5% | 74.0% | 13.8% | 20.3% |
| one number, all in the middle | 77.5% | 69.3% | 19.1% | 36.8% |
| For Honor | 77.4% | 68.2% | 17.7% | 37.2% |

The median shown rank (League ranks; For Honor in its own):

| after this many games | 25 | 100 | 200 | 1,000 |
|---|---|---|---|---|
| visible reset | Iron I | Gold IV | Gold IV | Gold III |
| visible reset, boosted | Bronze I | Gold IV | Gold III | Gold III |
| one number, all at the floor | Iron III | Iron II | Bronze IV | Silver IV |
| one number, all in the middle | Gold III | Gold III | Gold III | Gold III |
| For Honor | Bronze III | Silver III | Gold IV | Diamond IV |

Keeping the hidden rating keeps the games fair from the first one, and the price is a shown rank that
says almost nothing for a while: everyone far below their rating climbs at the same capped rate, so for
the first few dozen games the rank counts games played. Half of all players need 87 games to get within a
division of their rating (44 boosted), and half of the strongest tenth 154 (73). Under the same kind of
reset, Ubisoft found Rainbow Six players reached their level by mid-season and then peaked 1-2 divisions
above it. This ladder doesn't overshoot: from game 200 on the average shown rank sits on the rating, and 99%
of players end within a division of it. "Eight real ladders" below finds where Ubisoft's overshoot comes
from.

Starting everyone at the floor of an Elo-like number deflates the whole ladder. Elo only moves points
between players, so the pool starts 615 rating points short and only gets them back when someone at the
floor loses. After 1,000 games it is still 159 short, 1.7% of players are sitting on the floor, and the
median player is shown in Silver.

For Honor's ladder has the opposite problem. A loss costs less than a win pays below Platinum, so the
whole pool climbs with games played. The win rate at which a rank stands still, for a player whose games
are independent (the report's `pointsByTier`, from `points.standStill`; exact inside a rank):

| | Bronze | Silver | Gold | Platinum | Diamond |
|---|---|---|---|---|---|
| a loss costs (a win pays 20) | 5 | 12 | 17 | 20 | 25 |
| stand-still win rate | 19.8% | 36.2% | 43.5% | 47.0% | 51.6% |
| points per game at a 50% win rate | +9.1 | +5.6 | +3.1 | +1.6 | -0.9 |

The +25 for each win after three in a row is worth 1.6 points a game to someone winning half their games,
so even Platinum is uphill for them and they settle near the bottom of Diamond. Ranks there measure games played
as much as skill. Master and Grandmaster gain and lose "5 to 20 based on player skill" by a rule Ubisoft
hasn't published; the simulation uses a flat 12.5, so its numbers for those ranks mean little.

With grinders and casuals mixed (each player's chance of playing a round runs from 1% to 100%; the median
player plays one round in ten; `examples/resets/*-part-time.json`), the share of the visible top 1% who are
really in the top 1%:

| | after 300 rounds | after 1,000 rounds |
|---|---|---|
| no reset | 73% | 71% |
| visible reset | 12% | 35% |
| visible reset, boosted | 29% | 51% |
| For Honor | 34% | 50% |

After 1,000 rounds the visible top 1% under a visible reset had played a median of 389 games, against 100
for the pool. Even with no reset, heavy players hold the top: the top 1% by rating had played a median of
222.

How 16 games handle the bottom, the top and resets, with sources, is in [data/ladders.json](../data/ladders.json),
and published rank distributions are in [data/distributions.json](../data/distributions.json).

## Eight real ladders

`examples/games/` holds presets built from those two files: League of Legends and its Ranked Rush reset,
Valorant, Rainbow Six Siege's Ranked 2.0, Overwatch 2, Rocket League 2v2, Counter-Strike 2 Premier and For
Honor's Duel. Each one's `about` says what comes from a source, what is assumed, and where the sources are,
and a test checks that every source it cites is in `data/`. No game publishes its rating formula, so every
preset but For Honor runs Glicko-2 underneath, 1 vs 1, over the same 10,000 players. The ratings are the
same season in all seven; what differs is the ranks laid over them:

- **where the tiers sit.** Where a game, or a tracker sampling it, publishes the share of players in each
  tier, the tiers are placed so that a pool rated exactly at its skill would split that way (`shares`).
- **what the rank is.** Rocket League and CS2 show the rating itself in bands, and Overwatch is assumed to
  (`shown: "rating"`). League, Valorant and Rainbow Six show points of their own (LP, RR, RP) on top of a
  hidden rating.
- **what a game pays.** Ranked 2.0 pays more for a win than it takes for a loss (`perLoss`).

**The ends fill up.** After 300 rounds, the tier in each game furthest from where skill puts players
(`results/games.json`; tiers holding under 0.5% by skill left out):

| | tier | where skill puts players | shown at the end |
|---|---|---|---|
| League of Legends | Master | 0.8% | 2.0% |
| Valorant | Immortal | 1.3% | 3.1% |
| Rocket League 2v2 | Grand Champion | 1.1% | 2.3% |
| Overwatch 2 | Bronze | 2.4% | 4.2% |
| Counter-Strike 2 Premier | 25,000s | 1.8% | 3.1% |

This is the stretch from "Visible ranks": a matchmaker that pairs equals lets ratings drift apart at both
ends. The published shares are what players are shown, so read the table the other way round: if real
ratings stretch like these, a top tier holds about twice as many players as skill alone would put there.

**Ranked 2.0 settles a division high.** Ubisoft's examples pay a player whose rank matches their skill about
+40 for a win and -30 for a loss, and its findings say players reached their skill's rank around
mid-season, then sat 1 to 2 divisions above it. With those numbers, everyone at Copper V and the hidden
skill kept, the average player's shown rank against where their rating puts it, in divisions:

| round | 1 | 25 | 50 | 100 | 200 | 300 |
|---|---|---|---|---|---|---|
| shown below the rating by | 15.9 | 8.3 | 2.8 | -0.7 | -1.0 | -1.0 |

A win worth 10 more than a loss costs pushes the rank up until the pull toward the rating cancels it, at
(40 - 30) / (2 × 5%) = 100 RP: one division. Ubisoft's numbers alone give the direction; the size comes
from the pull, which is assumed, and a weaker pull would settle higher.
