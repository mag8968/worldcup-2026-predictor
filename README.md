# World Cup 2026 Forecast

My simple vibe-coding project with OpenAI Codex. A static World Cup 2026 predictor that combines user score predictions, official FIFA results, and an adaptive rule-based model to project group standings and the knockout bracket.

## What It Does

- Calculates all 12 group tables.
- Selects the 24 automatic qualifiers and 8 best third-place teams.
- Builds the Round of 32 through the final.
- Grades predictions after actual results arrive.
- Pulls official results from FIFA's public calendar endpoint through `worldcup_model.py`.
- Updates future projections using completed-match deviations from the original prediction.
- Shows completed-match prediction review with exact/right-margin/right-result/wrong tags.
- Shows Monte Carlo champion probabilities.
- Reprojects teams through match 104 after actual scores or updated predictions.
- Calibrates team strength from a broad 10,000-match FIFA history sample plus team-specific recent match history, with newer games weighted more heavily.

## Project Files

- `index.html` - GitHub Pages entry point.
- `worldcup-2026-predictor.html` - compatibility copy of the static page shell.
- `worldcup_styles.css` - visual styling.
- `worldcup_app.js` - frontend state, bracket, rendering, and grading logic.
- `worldcup_model.py` - model data, official FIFA score updater, and data exporter.
- `worldcup_model_data.js` - generated data file consumed by the browser.
- `MODEL.md` - model formula and limitations.
- `CODE_REVIEW.md` - current code review notes.
- `.github/workflows/checks.yml` - syntax and render smoke checks.
- `.github/workflows/refresh-official-scores.yml` - daily official-score refresh.

## Run Locally

Open `index.html` in a browser.

To refresh official scores:

```bash
python3 worldcup_model.py --refresh --history-limit 10000 --team-history-per-team 60
```

If direct Python network access is blocked, download the FIFA feed with `curl` and regenerate from the local file:

```bash
curl -L 'https://api.fifa.com/api/v3/calendar/matches?language=en&count=500&idCompetition=17&idSeason=285023' -o fifa_matches.json
python3 worldcup_model.py --official-json fifa_matches.json --history-limit 10000 --team-history-per-team 60
```

Reload the browser after regenerating `worldcup_model_data.js`.

## Official Score Updates

The `Auto Predict` button tries to refresh official scores before filling predictions, but only once per browser per day. This avoids repeatedly calling FIFA's API. If the browser blocks direct `file://` API calls, use the Python updater or the GitHub Action.

Completed matches are reviewed even when the prediction inputs are blank. In that case the app grades the generated model baseline, so official results can immediately show whether the model was exact, right on goal difference, right only on result, or wrong.

The scheduled GitHub Action runs once per day, regenerates `worldcup_model_data.js` with official scores and historical calibration, and commits only when generated data changed.

## Data Source

Official scores are fetched from FIFA's public calendar endpoint:

`https://api.fifa.com/api/v3/calendar/matches?language=en&count=500&idCompetition=17&idSeason=285023`
