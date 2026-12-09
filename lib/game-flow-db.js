import { neon } from "@neondatabase/serverless";

let client;
let schemaReady;

function getSql() {
  const url = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("Neon is not configured. DATABASE_URL is missing.");
  if (!client) client = neon(url);
  return client;
}

export async function ensureGameFlowSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const sql = getSql();
    await sql`
      CREATE TABLE IF NOT EXISTS ncaa_research_games (
        game_id TEXT PRIMARY KEY,
        season TEXT,
        game_date TIMESTAMPTZ,
        matchup TEXT NOT NULL,
        home_team_id TEXT,
        home_team TEXT,
        away_team_id TEXT,
        away_team TEXT,
        game_state TEXT,
        final_home_score INTEGER,
        final_away_score INTEGER,
        final_total INTEGER,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS ncaa_game_flow_snapshots (
        id BIGSERIAL PRIMARY KEY,
        game_id TEXT NOT NULL REFERENCES ncaa_research_games(game_id) ON DELETE CASCADE,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        capture_bucket BIGINT,
        period INTEGER,
        clock TEXT,
        elapsed_minutes NUMERIC,
        remaining_minutes NUMERIC,
        home_score INTEGER,
        away_score INTEGER,
        total_score INTEGER,
        score_margin INTEGER,
        home_estimated_possessions NUMERIC,
        away_estimated_possessions NUMERIC,
        combined_estimated_possessions NUMERIC,
        estimated_pace_per_40 NUMERIC,
        home_ppp NUMERIC,
        away_ppp NUMERIC,
        combined_ppp NUMERIC,
        home_efg_pct NUMERIC,
        away_efg_pct NUMERIC,
        home_three_point_attempt_rate NUMERIC,
        away_three_point_attempt_rate NUMERIC,
        home_free_throw_rate NUMERIC,
        away_free_throw_rate NUMERIC,
        home_turnover_rate NUMERIC,
        away_turnover_rate NUMERIC,
        home_offensive_rebounds INTEGER,
        away_offensive_rebounds INTEGER,
        home_turnovers INTEGER,
        away_turnovers INTEGER,
        home_points_off_turnovers INTEGER,
        away_points_off_turnovers INTEGER,
        home_second_chance_points INTEGER,
        away_second_chance_points INTEGER,
        home_fast_break_points INTEGER,
        away_fast_break_points INTEGER,
        home_last_five_points INTEGER,
        away_last_five_points INTEGER,
        current_run_team_id TEXT,
        current_run_points INTEGER,
        longest_unanswered_run_points INTEGER,
        home_scoring_drought_minutes NUMERIC,
        away_scoring_drought_minutes NUMERIC,
        live_projected_total NUMERIC,
        live_market_total NUMERIC,
        source_quality JSONB NOT NULL DEFAULT '{}'::jsonb,
        raw_metrics JSONB NOT NULL DEFAULT '{}'::jsonb
      )
    `;
    await sql`ALTER TABLE ncaa_game_flow_snapshots ADD COLUMN IF NOT EXISTS capture_bucket BIGINT`;
    await sql`UPDATE ncaa_game_flow_snapshots SET capture_bucket = FLOOR(EXTRACT(EPOCH FROM captured_at) / 120)::bigint WHERE capture_bucket IS NULL`;
    await sql`ALTER TABLE ncaa_game_flow_snapshots ALTER COLUMN capture_bucket SET NOT NULL`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS ncaa_game_flow_game_bucket_uidx ON ncaa_game_flow_snapshots (game_id, capture_bucket)`;
    await sql`CREATE INDEX IF NOT EXISTS ncaa_game_flow_game_time_idx ON ncaa_game_flow_snapshots (game_id, captured_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS ncaa_game_flow_capture_idx ON ncaa_game_flow_snapshots (captured_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS ncaa_research_games_date_idx ON ncaa_research_games (game_date DESC)`;
  })().catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

export async function saveGameFlowSnapshots(snapshots) {
  await ensureGameFlowSchema();
  if (!snapshots.length) return { inserted: 0, throttled: 0, received: 0 };
  const sql = getSql();
  let inserted = 0;
  let throttled = 0;
  for (const item of snapshots) {
    await sql`
      INSERT INTO ncaa_research_games (
        game_id, season, game_date, matchup, home_team_id, home_team,
        away_team_id, away_team, game_state, last_seen_at
      ) VALUES (
        ${item.gameId}, ${item.season}, ${item.gameDate}, ${item.matchup},
        ${item.homeTeamId}, ${item.homeTeam}, ${item.awayTeamId}, ${item.awayTeam},
        ${item.gameState || "in"}, NOW()
      )
      ON CONFLICT (game_id) DO UPDATE SET
        matchup = EXCLUDED.matchup,
        home_team_id = COALESCE(EXCLUDED.home_team_id, ncaa_research_games.home_team_id),
        home_team = COALESCE(EXCLUDED.home_team, ncaa_research_games.home_team),
        away_team_id = COALESCE(EXCLUDED.away_team_id, ncaa_research_games.away_team_id),
        away_team = COALESCE(EXCLUDED.away_team, ncaa_research_games.away_team),
        game_state = EXCLUDED.game_state,
        last_seen_at = NOW()
    `;
    const rows = await sql`
      INSERT INTO ncaa_game_flow_snapshots (
        game_id, capture_bucket, period, clock, elapsed_minutes, remaining_minutes,
        home_score, away_score, total_score, score_margin,
        home_estimated_possessions, away_estimated_possessions, combined_estimated_possessions,
        estimated_pace_per_40, home_ppp, away_ppp, combined_ppp,
        home_efg_pct, away_efg_pct, home_three_point_attempt_rate, away_three_point_attempt_rate,
        home_free_throw_rate, away_free_throw_rate, home_turnover_rate, away_turnover_rate,
        home_offensive_rebounds, away_offensive_rebounds, home_turnovers, away_turnovers,
        home_points_off_turnovers, away_points_off_turnovers, home_second_chance_points, away_second_chance_points,
        home_fast_break_points, away_fast_break_points, home_last_five_points, away_last_five_points,
        current_run_team_id, current_run_points, longest_unanswered_run_points,
        home_scoring_drought_minutes, away_scoring_drought_minutes,
        live_projected_total, live_market_total, source_quality, raw_metrics
      )
      SELECT
        ${item.gameId}, FLOOR(EXTRACT(EPOCH FROM NOW()) / 120)::bigint, ${item.period}, ${item.clock}, ${item.elapsedMinutes}, ${item.remainingMinutes},
        ${item.homeScore}, ${item.awayScore}, ${item.totalScore}, ${item.scoreMargin},
        ${item.homePossessions}, ${item.awayPossessions}, ${item.combinedPossessions},
        ${item.estimatedPacePer40}, ${item.homePPP}, ${item.awayPPP}, ${item.combinedPPP},
        ${item.homeEfgPct}, ${item.awayEfgPct}, ${item.homeThreePointAttemptRate}, ${item.awayThreePointAttemptRate},
        ${item.homeFreeThrowRate}, ${item.awayFreeThrowRate}, ${item.homeTurnoverRate}, ${item.awayTurnoverRate},
        ${item.homeOffensiveRebounds}, ${item.awayOffensiveRebounds}, ${item.homeTurnovers}, ${item.awayTurnovers},
        ${item.homePointsOffTurnovers}, ${item.awayPointsOffTurnovers}, ${item.homeSecondChancePoints}, ${item.awaySecondChancePoints},
        ${item.homeFastBreakPoints}, ${item.awayFastBreakPoints}, ${item.homeLastFivePoints}, ${item.awayLastFivePoints},
        ${item.currentRunTeamId}, ${item.currentRunPoints}, ${item.longestUnansweredRunPoints},
        ${item.homeScoringDroughtMinutes}, ${item.awayScoringDroughtMinutes},
        ${item.liveProjectedTotal}, ${item.liveMarketTotal}, ${JSON.stringify(item.sourceQuality || {})}::jsonb,
        ${JSON.stringify(item.rawMetrics || {})}::jsonb
      WHERE NOT EXISTS (
        SELECT 1 FROM ncaa_game_flow_snapshots prior
        WHERE prior.game_id = ${item.gameId}
          AND prior.captured_at > NOW() - INTERVAL '2 minutes'
      )
      ON CONFLICT (game_id, capture_bucket) DO NOTHING
      RETURNING id
    `;
    if (rows.length) inserted += rows.length;
    else throttled++;
  }
  return { inserted, throttled, received: snapshots.length };
}

export async function getGameFlowResearchStatus() {
  await ensureGameFlowSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT
      (SELECT COUNT(*)::int FROM ncaa_research_games) AS games,
      (SELECT COUNT(*)::int FROM ncaa_game_flow_snapshots) AS snapshots,
      (SELECT COUNT(DISTINCT game_id)::int FROM ncaa_game_flow_snapshots) AS games_with_flow,
      (SELECT MAX(captured_at) FROM ncaa_game_flow_snapshots) AS last_capture,
      (SELECT COUNT(*)::int FROM ncaa_research_games WHERE completed_at IS NOT NULL) AS completed_games
  `;
  return rows[0] || { games: 0, snapshots: 0, games_with_flow: 0, last_capture: null, completed_games: 0 };
}

export async function gradeGameFlowGames(games) {
  await ensureGameFlowSchema();
  const sql = getSql();
  let graded = 0;
  for (const game of games) {
    const rows = await sql`
      UPDATE ncaa_research_games
      SET game_state = 'post',
          final_home_score = ${game.homeScore},
          final_away_score = ${game.awayScore},
          final_total = ${game.finalTotal},
          completed_at = COALESCE(completed_at, NOW()),
          last_seen_at = NOW()
      WHERE game_id = ${game.gameId}
      RETURNING game_id
    `;
    graded += rows.length;
  }
  return { graded };
}
