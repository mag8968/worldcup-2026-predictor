# Prediction Model

This project uses an explainable rule-based heuristic plus Monte Carlo simulation. It is not a trained machine-learning model.

## Base Team Strength

Each team starts with four normalized inputs:

- `rank`: current FIFA rank.
- `form`: recent form index.
- `worldCup`: previous World Cup performance index.
- `continental`: continental tournament performance index.

The base score is:

```text
rankScore = clamp(104 - fifaRank, 12, 100)

baseStrength =
  0.42 * rankScore +
  0.22 * recentForm +
  0.20 * worldCupHistory +
  0.16 * continentalPerformance
```

Host teams receive a `+3.5` strength bonus. Knockout matches multiply the strength gap by `1.08`.

## Historical Calibration

`worldcup_model.py` can fetch:

- A broad FIFA calendar sample, for example the previous 10,000 matches.
- Team-specific match history using the official FIFA team IDs for the 48 World Cup teams.

The broad feed includes many club matches, so the model filters it down to completed matches involving teams in this World Cup dataset. Team-specific fetches add more relevant national-team matches.

Newer matches matter more than older matches:

```text
matchWeight = 0.5 ^ (ageInDays / 365)
```

A match played today has weight `1.0`. A match one year old has weight `0.5`. A match two years old has weight `0.25`.

For each team:

```text
weightedPointsPerGame = sum(points * matchWeight) / sum(matchWeight)
weightedGoalsForPerGame = sum(goalsFor * matchWeight) / sum(matchWeight)
weightedGoalsAgainstPerGame = sum(goalsAgainst * matchWeight) / sum(matchWeight)
weightedGoalDifferencePerGame = sum(goalDifference * matchWeight) / sum(matchWeight)

opponentAdjustedGoalDifferencePerGame =
  sum((actualGoalDifference - expectedGoalDifferenceFromBaseStrength) * matchWeight) /
  sum(matchWeight)

historicalAdjustment =
  ((weightedPointsPerGame - 1.35) * 4.0) +
  (weightedGoalDifferencePerGame * 3.0) +
  ((weightedGoalsForPerGame - 1.25) * 0.9) -
  ((weightedGoalsAgainstPerGame - 1.15) * 0.9) +
  (opponentAdjustedGoalDifferencePerGame * 1.5)

historicalAdjustment is capped between -6 and +6.
```

The generated data records how many historical matches were fetched, how many were actually used, and the effective match weight after recency decay.

## Current-Result Adjustment

Completed matches update team strength in two ways.

Live performance adjustment:

```text
liveAdjustment =
  1.8 * actualGoalDifference +
  2.5 for a win
  -2.5 for a loss

liveAdjustment is capped between -10 and +10.
```

Adaptive prediction-error adjustment:

```text
surprise = actualGoalMargin - baselinePredictedGoalMargin

homeTeam += surprise * 1.25
awayTeam -= surprise * 1.25

adaptiveAdjustment is capped between -8 and +8.
```

This means a team is upgraded when it performs better than the model expected, and downgraded when it underperforms. After the first group round, the model becomes stronger because every completed match contributes evidence.

The frontend review panel shows each completed match, the stored prediction used for grading, the actual result, the grade category, the goal-margin error, and the per-match signal used to adjust future predictions.

## Deterministic Score Conversion

The model converts the final strength gap into a scoreline using thresholds:

```text
gap < 5       -> 1-1 in groups, 2-1 in knockouts
gap < 13      -> 2-1
gap < 25      -> 2-0
gap >= 25     -> 3-1 or 3-0
```

## Monte Carlo Simulation

`worldcup_model.py` also runs 10,000 tournament simulations. Completed official scores are fixed. Future matches are sampled with a Poisson goal model:

```text
homeExpectedGoals = clamp(1.25 + strengthGap / 42, 0.25, 3.4)
awayExpectedGoals = clamp(1.05 - strengthGap / 42, 0.25, 3.2)
```

Knockout draws are resolved using a logistic win probability from the strength gap. The frontend displays champion probabilities from these simulations.

## Official Result Refresh

The app has two refresh paths:

- Browser refresh: the `Auto Predict` button tries to fetch official scores at most once per day per browser.
- Repository refresh: `.github/workflows/refresh-official-scores.yml` runs once per day and regenerates `worldcup_model_data.js` with `worldcup_model.py`.

## How To Improve Further

A stronger version would train a probabilistic model using historical international matches:

- Elo or Glicko team ratings.
- Poisson or Dixon-Coles goal model.
- Recency-weighted form.
- Confederation strength calibration.
- Bayesian updates after each match.
- Larger backtesting set for tuning the weights and Poisson parameters.

The current project is intentionally dependency-free and explainable, which makes it easy to publish as a static GitHub Pages app.
