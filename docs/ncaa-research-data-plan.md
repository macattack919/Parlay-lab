# NCAA Men's Basketball Research Data Plan

## Scope

- Competition: NCAA Division I men's basketball only.
- Initial historical study window: 2023-24, 2024-25, and 2025-26.
- Prospective sample: 2026-27 games captured by Over/Under Lab.
- Primary outcome: final combined points relative to the closing full-game total.
- Secondary outcomes: first-half and second-half scoring, pace, efficiency, live remaining-points error, and market movement.
- Cost constraint: use public/free data as the default. Do not make a paid data subscription a runtime dependency.

## Source hierarchy

### 1. SportsDataverse / hoopR releases — historical basketball data

Use the published men's college basketball schedule, team box-score, player box-score, and play-by-play releases as the first historical backfill candidate. The project documents prebuilt season releases and broad coverage for men's college basketball play-by-play (2003 and 2006 onward; 2004-05 are absent), team box scores (2003 onward), and schedules (2002 onward).

- Project: https://github.com/sportsdataverse/hoopR
- Data releases: https://github.com/sportsdataverse/sportsdataverse-data/releases
- Data loader documentation: https://hoopr.sportsdataverse.org/reference/load_mbb_pbp.html

The release assets are the preferred historical source because they are published as bulk season files, avoiding one API request per game. Confirm file formats, schemas, source terms, and season completeness before importing. Retain source file/version and import timestamp.

### 2. ESPN public scoreboard and summary endpoints — prospective live data

The app already uses ESPN for NCAA scoreboard, summary, box-score, and play-by-play data. Continue using this feed for live game state and prospective flow snapshots. Store source-quality flags and raw metric payloads so missing or delayed fields can be identified.

### 3. CollegeBasketballData (CBBD) — optional validation and historical market lines

- Data availability: https://api.collegebasketballdata.com/data-availability
- API documentation: https://api.collegebasketballdata.com/

Documented historical betting-line coverage begins in 2013, but provider, opening/closing line, total, and game coverage vary. A free API key is documented with a 1,000-call monthly limit. Use only for targeted line backfill and cross-validation; do not make the initial pipeline depend on it. A missing line must remain missing, not be treated as zero or imputed.

The data-availability page notes that adjusted efficiency begins in 2014, play-by-play coverage has 2004-05 gaps, and substitution/lineup coverage is much more recent than game and box-score coverage. Verify field-level availability before selecting a feature.

### 4. Bart Torvik — supplemental team strength and tempo validation

- https://barttorvik.com/

Use as a secondary reference for adjusted tempo and offensive/defensive ratings when the relevant season data is publicly available. Do not require paid daily-rating history. Our core model should be reproducible from public game-level data and should calculate its own ratings when practical.

## Canonical research tables

- `ncaa_research_games`: one row per ESPN game ID; teams, season, date, state, and final result.
- `ncaa_game_flow_snapshots`: time-stamped in-game observations with score, estimated possessions, pace, PPP, shooting profile, turnover/rebound features, runs, droughts, projection, market total, source quality, and raw metrics.
- `live_total_snapshots`: existing checkpoint-level model-vs-market snapshots; preserve.
- `market_odds_snapshots`: existing sportsbook price/line history; preserve and link by event ID/game ID where a verified crosswalk exists.

## Metric definitions and provenance

- Estimated team possessions from box score: FGA + 0.475 × FTA − offensive rebounds + turnovers. Store the method and source inputs; this is an estimate, not an official possession count.
- Game pace: average of home and away estimated possessions, scaled to 40 regulation minutes using elapsed game time.
- Team PPP: team points divided by that team's estimated possessions.
- Effective FG%: (FGM + 0.5 × 3PM) / FGA.
- Three-point attempt rate: 3PA / FGA.
- Free-throw rate: FTA / FGA.
- Turnover rate: turnovers / estimated possessions.
- Scoring runs and droughts: derived from ordered play-by-play events and game clock. Treat these as descriptive features, not proof of a causal momentum effect.
- Missing source fields remain NULL. Never substitute zero for unavailable statistics.
- Every imported field should retain source name, source season, source game identifier, import timestamp, and a data-quality/completeness indicator.

## Validation rules

1. Standardize NCAA team IDs and ESPN game IDs; do not join on team-name text alone.
2. Deduplicate games and plays using stable source identifiers.
3. Keep regulation and overtime separate in elapsed-time and pace calculations.
4. Keep pregame, live, and postgame observations distinct.
5. Use only information available at prediction time; no postgame or closing-line leakage into pregame/live features.
6. Split model development chronologically: train on 2023-24, validate on 2024-25, hold out 2025-26, then prospectively evaluate 2026-27.
7. Report coverage and missingness by season, conference, source, and feature before model fitting.
8. Compare against simple baselines and sportsbook closing totals; report MAE, RMSE, calibration, and price-aware simulated results.

## First implementation increment

The current branch adds prospective live game-flow capture and a persistent Neon schema. Historical bulk import remains a separate next step after the actual SportsDataverse release schemas and license/terms have been verified. No historical values should be fabricated to fill the database.
