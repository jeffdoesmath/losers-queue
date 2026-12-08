# The drunk man on a leash

Your rating is a walk on a line. A win steps it one way and a loss steps it the other. If every game were a
fair coin and every result moved you by the same amount, it would be exactly the drunk man's walk on the
road in Pólya's problem: one dimension, steps of ±1, starting at the bar. That walk is the baseline here
(`src/walk.js`), and every number below for it is exact.

Everything comes from one sequence, the chance of being back at the start after n steps:

$$p_n = \frac{1}{2^n}\binom{n}{n/2} \approx \frac{1}{\sqrt{\pi n/2}} \quad (n \text{ even}),\qquad p_n = 0 \quad (n \text{ odd})$$

## Not back yet

Let T be the first step at which the walk is back at the start. Then for every n

$$P(T > 2n) = p_{2n}$$

The chance that he hasn't been back to the bar at all in 2n steps is the same as the chance that he is at
the bar at step 2n. This is in Feller's *An Introduction to Probability Theory and Its Applications*,
vol. 1, chapter III. `test/walk.test.js` checks it against every path up to 14 steps.

For ratings, this means that after 100 coin-flip games, 8.0% of players have not once been back at the
rating they started at. After 300 games it is 4.6%.

## The same sum, twice

The expected number of times he is at the bar is $\sum_n p_n$, and this sum diverges, which is why he is
sure to come home. The expected time until he gets there is

$$E[T] = \sum_{n \ge 0} P(T > n) = 2\sum_{m \ge 0} p_{2m} = \infty$$

since $P(T > 2m+1) = P(T > 2m)$ (he can only be back on even steps). It is the same divergent sum, counted
twice. On a road he is certain to come home, and the expected time until he does is infinite.

## How the time splits

Out of 2n steps, the chance that exactly 2k are spent on the positive side is

$$P(2k \text{ of } 2n \text{ steps above}) = p_{2k}\, p_{2n-2k}$$

(the Chung-Feller theorem, Feller vol. 1, chapter III, with a step counted as above if the walk is above
the start at either end of it). As n grows, the fraction of time above has density
$1/(\pi\sqrt{x(1-x)})$: the arcsine law. It is U-shaped, so an even split is the least likely outcome and
spending nearly all the time on one side is the most likely.

Over a 300-game season of coin flips, 21.0% of players spend at least 90% of the season below where they
started, another 21.0% spend it above, and only 13.2% land between 40% and 60%.

## The leash

A real rating is not a free walk. Elo moves your rating by $K(\text{result} - \text{expected})$. If your
rating sits $e$ points above your true skill, a fair matchmaker pairs you with players rated where you are,
who on average are $e$ points better than you. You win with probability about
$\tfrac12 - \tfrac{\ln 10}{1600}e$, the system expects $\tfrac12$, so the gap shrinks by about
$K \ln 10 / 1600$ of itself per game: 4.6% at K = 32. The walk is tied to your true skill by a leash.

In the simulation the pull is weaker than that estimate (a gap halves in about 28 games at K = 32, not 15),
because the players rated near you are partly off as well.

The leash changes three things.

- He still always comes home, but now in finite expected time. After 300 games 2.6% of players (middle half
  of the pool, K = 32) have not been back at their starting rating, against 4.6% for the coin.
- The U flattens but stays a U. 12.9% spend at least 90% of the season below their start (coin: 21.0%),
  and 18.2% land between 40% and 60% (coin: 13.2%).
- Streaks turn around. After a run of wins your rating is likely ahead of your skill, so the matchmaker
  gives you opponents who are better than you are. The next game is won 47.5% of the time after exactly 5
  wins and 52.5% after exactly 5 losses. With the coin both are 50%.

The last one is the pattern players call loser's queue. In this simulation the matchmaker never looks at
streaks. It only matches on rating, and the rating is the leashed walk.

## Not a bird, unless it drifts

Pólya's walk only fails to come home in three or more dimensions. A rating is one number, so a fair one is
always the man on the road and never the bird.

A drift does in one dimension what the third dimension does. If he steps away from the bar with
probability p and towards it with 1 - p, the chance he ever comes back is

$$P(\text{ever back}) = \sum_{m \ge 1} \frac{1}{2m-1}\binom{2m}{m}\big(p(1-p)\big)^m = 1 - |2p - 1|$$

(`walk.everBack`, checked against brute force and a long partial sum in `test/walk.test.js`). At p = 1/2
it is 1. A player who wins 55% of their games, because they're improving faster than the matchmaker can
follow, has a 10% chance of never being back at the rating they started from. In the learning runs
(`examples/learning/curves.json`), 3.5% of the third of players who improved most never came back to their
starting rating all season, against 2.7% of the third who improved least: the leash still pulls everyone
back, and the drift pulls the improvers away from where they started.

Some ladders build the drift in. In For Honor's ranked mode a win pays 20 points and a loss in Bronze costs
5, so a player who wins half their games moves up 7.5 points a game there on average (9 with the bonus for
win streaks), and every rank below Platinum pays the same way (`points.drift`, and the table in
[findings.md](findings.md#everyone-starts-at-the-bottom)). For that player the drift only turns negative in Diamond, where a loss costs 25.

And when the bar moves instead of the man (the whole player base gets better), a player who stands still
is walked away from: the rating never sees the base improving, only who beats whom.

The simulated numbers are in `results/streaks.json`, and the learning runs' in `results/learning.json`,
written by `npm run numbers`. Every report's `streaks.coin` gives the walk's exact numbers for the same
number of games.
