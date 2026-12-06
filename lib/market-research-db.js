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
    await sql\`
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
    \`;
    await sql\`ALTER TABLE market_odds_snapshots ADD COLUMN IF NOT EXISTS line_type TEXT NOT NULL DEFAULT 'main'\`;
    await sql\`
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
    \`;
    await sql\`CREATE INDEX IF NOT EXISTS market_odds_snapshots_event_idx ON market_odds_snapshots (league, event_id, captured_at DESC)\`;
    await sql\`CREATE INDEX IF NOT EXISTS market_odds_snapshots_market_idx ON market_odds_snapshots (league, market_key, subject_key, captured_at DESC)\`;
    await sql\`CREATE INDEX IF NOT EXISTS market_odds_snapshots_book_idx ON market_odds_snapshots (bookmaker, captured_at DESC)\`;
    await sql\`CREATE INDEX IF NOT EXISTS market_availability_event_idx ON market_availability_snapshots (league, event_id, captured_at DESC)\`;
  })().catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

export async function saveMarketSnapshots(snapshots) {
  await ensureMarketResearchSchema();
  const sql = getSql();
  let inserted = 0;
  let unchanged = 0;
  for (const item of snapshots) {
    const prior = await sql\`
      SELECT line, price, captured_at
      FROM market_odds_snapshots
      WHERE league = \${item.league}
        AND event_id = \${item.eventId}
        AND market_key = \${item.marketKey}
        AND subject_key = \${item.subjectKey}
        AND period = \${item.period}
        AND line_type = \${item.lineType}
        AND bookmaker = \${item.bookmaker}
        AND side = \${item.side}
      ORDER BY captured_at DESC
      LIMIT 1
    \`;
    const last = prior[0];
    const changed = !last || Number(last.line) !== Number(item.line) || Number(last.price) !== Number(item.price);
    const elapsed = last ? (Date.now() - new Date(last.captured_at).getTime()) / 60000 : Infinity;
    if (!changed && elapsed < 3) {
      unchanged++;
      continue;
    }
    await sql\`
      INSERT INTO market_odds_snapshots (
        league, event_id, matchup, market_key, market_type, line_type, subject, subject_key,
        player_id, period, bookmaker, side, line, price, is_live, provider_updated_at
      ) VALUES (
        \${item.league}, \${item.eventId}, \${item.matchup}, \${item.marketKey},
        \${item.marketType}, \${item.lineType}, \${item.subject}, \${item.subjectKey}, \${item.playerId},
        \${item.period}, \${item.bookmaker}, \${item.side}, \${item.line}, \${item.price},
        \${item.live}, \${item.providerUpdatedAt}
      )
    \`;
    inserted++;
  }
  return { inserted, unchanged, received: snapshots.length };
}

export async function saveMarketAvailability(availability) {
  await ensureMarketResearchSchema();
  const sql = getSql();
  for (const item of availability) {
    await sql\`
      INSERT INTO market_availability_snapshots (
        league, event_id, matchup, bookmaker, market_key,
        bookmaker_returned, market_returned
      ) VALUES (
        \${item.league}, \${item.eventId}, \${item.matchup}, \${item.bookmaker},
        \${item.marketKey}, \${item.bookmakerReturned}, \${item.marketReturned}
      )
    \`;
  }
  return { received: availability.length };
}

export async function getMarketResearchStatus() {
  await ensureMarketResearchSchema();
  const sql = getSql();
  const rows = await sql\`
    SELECT COUNT(*)::int AS snapshots,
           COUNT(DISTINCT league || ':' || event_id)::int AS games,
           COUNT(*) FILTER (WHERE league = 'nba')::int AS nba_snapshots,
           COUNT(*) FILTER (WHERE league = 'ncaa')::int AS ncaa_snapshots,
           MAX(captured_at) AS last_capture,
           COUNT(DISTINCT bookmaker)::int AS books
    FROM market_odds_snapshots
  \`;
  const availabilityRows = await sql\`SELECT COUNT(*)::int AS availability_checks FROM market_availability_snapshots\`;
  return {
    ...(rows[0] || { snapshots: 0, games: 0, nba_snapshots: 0, ncaa_snapshots: 0, last_capture: null, books: 0 }),
    availability_checks: availabilityRows[0]?.availability_checks || 0
  };
}
