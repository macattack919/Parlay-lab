import { neon } from "@neondatabase/serverless";

let client;
let schemaReady;

function getSql() {
  const url = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("Neon is not configured. DATABASE_URL is missing.");
  if (!client) client = neon(url);
  return client;
}

export async function ensureResearchSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const sql = getSql();
    await sql`
      CREATE TABLE IF NOT EXISTS live_total_snapshots (
        id BIGSERIAL PRIMARY KEY,
        game_id TEXT NOT NULL,
        matchup TEXT NOT NULL,
        checkpoint_minutes INTEGER NOT NULL,
        bookmaker TEXT NOT NULL,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        period INTEGER,
        clock TEXT,
        remaining_minutes NUMERIC,
        home_score INTEGER,
        away_score INTEGER,
        live_total NUMERIC,
        market_line NUMERIC NOT NULL,
        over_price NUMERIC,
        under_price NUMERIC,
        projected_total NUMERIC NOT NULL,
        model_edge NUMERIC NOT NULL,
        projected_remaining_possessions NUMERIC,
        possessions_per_minute NUMERIC,
        home_ppp NUMERIC,
        away_ppp NUMERIC,
        home_team_fouls INTEGER,
        away_team_fouls INTEGER,
        home_bonus TEXT,
        away_bonus TEXT,
        home_timeouts INTEGER,
        away_timeouts INTEGER,
        data_quality JSONB NOT NULL DEFAULT '{}'::jsonb,
        final_total INTEGER,
        final_home_score INTEGER,
        final_away_score INTEGER,
        graded_at TIMESTAMPTZ,
        UNIQUE (game_id, checkpoint_minutes, bookmaker)
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS live_total_snapshots_graded_idx ON live_total_snapshots (graded_at)`;
    await sql`CREATE INDEX IF NOT EXISTS live_total_snapshots_game_idx ON live_total_snapshots (game_id)`;
  })().catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

export async function saveSnapshots(snapshots) {
  await ensureResearchSchema();
  const sql = getSql();
  let inserted = 0;
  for (const item of snapshots) {
    const rows = await sql`
      INSERT INTO live_total_snapshots (
        game_id, matchup, checkpoint_minutes, bookmaker, period, clock,
        remaining_minutes, home_score, away_score, live_total, market_line,
        over_price, under_price, projected_total, model_edge,
        projected_remaining_possessions, possessions_per_minute, home_ppp, away_ppp,
        home_team_fouls, away_team_fouls, home_bonus, away_bonus,
        home_timeouts, away_timeouts, data_quality
      ) VALUES (
        ${item.gameId}, ${item.matchup}, ${item.checkpointMinutes}, ${item.bookmaker},
        ${item.period}, ${item.clock}, ${item.remainingMinutes},
        ${item.homeScore}, ${item.awayScore}, ${item.liveTotal}, ${item.marketLine},
        ${item.overPrice}, ${item.underPrice}, ${item.projectedTotal}, ${item.modelEdge},
        ${item.projectedRemainingPossessions}, ${item.possessionsPerMinute},
        ${item.homePPP}, ${item.awayPPP}, ${item.homeTeamFouls}, ${item.awayTeamFouls},
        ${item.homeBonus}, ${item.awayBonus}, ${item.homeTimeouts}, ${item.awayTimeouts},
        ${JSON.stringify(item.dataQuality || {})}::jsonb
      )
      ON CONFLICT (game_id, checkpoint_minutes, bookmaker) DO NOTHING
      RETURNING id
    `;
    inserted += rows.length;
  }
  return { inserted, received: snapshots.length };
}

export async function gradeCompletedGames(games) {
  await ensureResearchSchema();
  const sql = getSql();
  let graded = 0;
  for (const game of games) {
    const rows = await sql`
      UPDATE live_total_snapshots
      SET final_total = ${game.finalTotal},
          final_home_score = ${game.homeScore},
          final_away_score = ${game.awayScore},
          graded_at = NOW()
      WHERE game_id = ${game.gameId} AND graded_at IS NULL
      RETURNING id
    `;
    graded += rows.length;
  }
  return { graded };
}

export async function getResearchStats() {
  await ensureResearchSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT game_id, matchup, checkpoint_minutes, bookmaker, market_line,
           projected_total, model_edge, final_total,
           ABS(projected_total - final_total) AS projection_error
    FROM live_total_snapshots
    WHERE graded_at IS NOT NULL AND final_total IS NOT NULL
    ORDER BY graded_at DESC
    LIMIT 10000
  `;
  const thresholds = [2, 3, 4, 5, 6];
  const summarize = side => thresholds.map(threshold => {
    const eligible = rows.filter(row => side === "OVER"
      ? Number(row.model_edge) >= threshold
      : Number(row.model_edge) <= -threshold);
    const wins = eligible.filter(row => side === "OVER"
      ? Number(row.final_total) > Number(row.market_line)
      : Number(row.final_total) < Number(row.market_line));
    const pushes = eligible.filter(row => Number(row.final_total) === Number(row.market_line));
    const decided = eligible.length - pushes.length;
    return {
      threshold, samples: eligible.length, wins: wins.length, pushes: pushes.length,
      accuracy: decided ? Math.round(wins.length / decided * 1000) / 10 : null,
      averageProjectionError: eligible.length
        ? Math.round(eligible.reduce((sum, row) => sum + Number(row.projection_error), 0) / eligible.length * 10) / 10
        : null
    };
  });
  const distinctGames = new Set(rows.map(row => row.game_id)).size;
  const meanError = rows.length
    ? Math.round(rows.reduce((sum, row) => sum + Number(row.projection_error), 0) / rows.length * 10) / 10
    : null;
  return {
    sampleCount: rows.length,
    gameCount: distinctGames,
    gradedCount: rows.length,
    averageProjectionError: meanError,
    over: summarize("OVER"),
    under: summarize("UNDER"),
    latestGradedAt: rows[0] ? null : null
  };
}

export async function getResearchStatus() {
  await ensureResearchSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE graded_at IS NOT NULL)::int AS graded,
           COUNT(*) FILTER (WHERE graded_at IS NULL)::int AS pending,
           COUNT(DISTINCT game_id)::int AS games,
           MAX(captured_at) AS last_capture
    FROM live_total_snapshots
  `;
  return rows[0] || { total: 0, graded: 0, pending: 0, games: 0, last_capture: null };
}
