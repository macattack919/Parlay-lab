import { neon } from "@neondatabase/serverless";

let client;
let schemaReady;

function getSql() {
  const url = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("Neon is not configured. DATABASE_URL is missing.");
  if (!client) client = neon(url);
  return client;
}

export async function ensureMarketResearchSchema() {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const sql = getSql();
    await sql`
      CREATE TABLE IF NOT EXISTS market_odds_snapshots (
        id BIGSERIAL PRIMARY KEY,
        league TEXT NOT NULL,
        event_id TEXT NOT NULL,
        matchup TEXT NOT NULL,
        market_key TEXT NOT NULL,
        market_type TEXT NOT NULL,
        line_type TEXT NOT NULL DEFAULT 'main',
        subject TEXT,
        subject_key TEXT NOT NULL DEFAULT '',
        player_id TEXT,
        period TEXT NOT NULL DEFAULT 'full',
        bookmaker TEXT NOT NULL,
        side TEXT NOT NULL,
        line NUMERIC NOT NULL,
        price INTEGER NOT NULL,
        is_live BOOLEAN NOT NULL DEFAULT FALSE,
        provider_updated_at TIMESTAMPTZ,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`ALTER TABLE market_odds_snapshots ADD COLUMN IF NOT EXISTS line_type TEXT NOT NULL DEFAULT 'main'`;
    await sql`
      CREATE TABLE IF NOT EXISTS market_availability_snapshots (
        id BIGSERIAL PRIMARY KEY,
        league TEXT NOT NULL,
        event_id TEXT NOT NULL,
        matchup TEXT NOT NULL,
        bookmaker TEXT NOT NULL,
        market_key TEXT NOT NULL,
        bookmaker_returned BOOLEAN NOT NULL,
        market_returned BOOLEAN,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS market_odds_snapshots_event_idx ON market_odds_snapshots (league, event_id, captured_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS market_odds_snapshots_market_idx ON market_odds_snapshots (league, market_key, subject_key, captured_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS market_odds_snapshots_book_idx ON market_odds_snapshots (bookmaker, captured_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS market_availability_event_idx ON market_availability_snapshots (league, event_id, captured_at DESC)`;
  })().catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

export async function saveMarketSnapshots(snapshots) {
  await ensureMarketResearchSchema();
  if (!snapshots.length) return { inserted: 0, unchanged: 0, received: 0 };
  const sql = getSql();
  const insertedRows = await sql`
    WITH incoming AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(snapshots)}::jsonb) AS x(
        league text, event_id text, matchup text, market_key text, market_type text,
        line_type text, subject text, subject_key text, player_id text, period text,
        bookmaker text, side text, line numeric, price integer, live boolean,
        provider_updated_at timestamptz
      )
    ),
    eligible AS (
      SELECT incoming.*
      FROM incoming
      LEFT JOIN LATERAL (
        SELECT s.line, s.price, s.captured_at
        FROM market_odds_snapshots s
        WHERE s.league = incoming.league
          AND s.event_id = incoming.event_id
          AND s.market_key = incoming.market_key
          AND s.subject_key = incoming.subject_key
          AND s.period = incoming.period
          AND s.line_type = incoming.line_type
          AND s.bookmaker = incoming.bookmaker
          AND s.side = incoming.side
          AND (incoming.line_type <> 'alternate' OR s.line = incoming.line)
        ORDER BY s.captured_at DESC
        LIMIT 1
      ) prior ON TRUE
      WHERE prior.captured_at IS NULL
         OR prior.line IS DISTINCT FROM incoming.line
         OR prior.price IS DISTINCT FROM incoming.price
         OR prior.captured_at <= NOW() - INTERVAL '3 minutes'
    )
    INSERT INTO market_odds_snapshots (
      league, event_id, matchup, market_key, market_type, line_type, subject, subject_key,
      player_id, period, bookmaker, side, line, price, is_live, provider_updated_at
    )
    SELECT league, event_id, matchup, market_key, market_type, line_type, subject, subject_key,
           player_id, period, bookmaker, side, line, price, live, provider_updated_at
    FROM eligible
    RETURNING id
  `;
  return {
    inserted: insertedRows.length,
    unchanged: Math.max(0, snapshots.length - insertedRows.length),
    received: snapshots.length
  };
}

export async function saveMarketAvailability(availability) {
  await ensureMarketResearchSchema();
  if (!availability.length) return { received: 0 };
  const sql = getSql();
  const rows = await sql`
    INSERT INTO market_availability_snapshots (
      league, event_id, matchup, bookmaker, market_key,
      bookmaker_returned, market_returned
    )
    SELECT league, event_id, matchup, bookmaker, market_key,
           bookmaker_returned, market_returned
    FROM jsonb_to_recordset(${JSON.stringify(availability)}::jsonb) AS x(
      league text, event_id text, matchup text, bookmaker text, market_key text,
      bookmaker_returned boolean, market_returned boolean
    )
    RETURNING id
  `;
  return { received: rows.length };
}

export async function getMarketResearchStatus() {
  await ensureMarketResearchSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT COUNT(*)::int AS snapshots,
           COUNT(DISTINCT league || ':' || event_id)::int AS games,
           COUNT(*) FILTER (WHERE league = 'nba')::int AS nba_snapshots,
           COUNT(*) FILTER (WHERE league = 'ncaa')::int AS ncaa_snapshots,
           MAX(captured_at) AS last_capture,
           COUNT(DISTINCT bookmaker)::int AS books
    FROM market_odds_snapshots
  `;
  const availabilityRows = await sql`SELECT COUNT(*)::int AS availability_checks FROM market_availability_snapshots`;
  return {
    ...(rows[0] || { snapshots: 0, games: 0, nba_snapshots: 0, ncaa_snapshots: 0, last_capture: null, books: 0 }),
    availability_checks: availabilityRows[0]?.availability_checks || 0
  };
}
