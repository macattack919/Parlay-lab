import { neon } from "@neondatabase/serverless";
let client, schemaReady;
function getSql() {
  const url=process.env.DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
  if(!url) throw new Error("Neon is not configured. DATABASE_URL is missing.");
  if(!client) client=neon(url);
  return client;
}
export async function ensurePaperSchema() {
  if(schemaReady) return schemaReady;
  schemaReady=(async()=>{
    const sql=getSql();
    await sql`CREATE TABLE IF NOT EXISTS paper_bets (
      id BIGSERIAL PRIMARY KEY, decision_key TEXT NOT NULL UNIQUE, engine_version TEXT NOT NULL,
      league TEXT NOT NULL, event_id TEXT NOT NULL, matchup TEXT NOT NULL, market_type TEXT NOT NULL,
      market_period TEXT NOT NULL DEFAULT 'full', line_type TEXT NOT NULL DEFAULT 'main',
      side TEXT NOT NULL, line NUMERIC NOT NULL, price INTEGER NOT NULL, bookmaker TEXT NOT NULL,
      projected_total NUMERIC NOT NULL, current_total NUMERIC, model_probability NUMERIC NOT NULL,
      implied_probability NUMERIC NOT NULL, edge NUMERIC NOT NULL, model_sigma NUMERIC, model_method TEXT,
      period INTEGER, clock TEXT, home_score INTEGER, away_score INTEGER,
      stake_units NUMERIC NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'open', result TEXT,
      final_total NUMERIC, profit_units NUMERIC, entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      settled_at TIMESTAMPTZ, raw_decision JSONB NOT NULL DEFAULT '{}'::jsonb
    )`;
    await sql`ALTER TABLE paper_bets ADD COLUMN IF NOT EXISTS market_period TEXT NOT NULL DEFAULT 'full'`;
    await sql`ALTER TABLE paper_bets ADD COLUMN IF NOT EXISTS line_type TEXT NOT NULL DEFAULT 'main'`;
    await sql`CREATE TABLE IF NOT EXISTS paper_observations (
      id BIGSERIAL PRIMARY KEY, league TEXT NOT NULL DEFAULT 'ncaa', observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      live_games INTEGER NOT NULL DEFAULT 0, odds_events INTEGER NOT NULL DEFAULT 0, market_rows INTEGER NOT NULL DEFAULT 0,
      evaluated_candidates INTEGER NOT NULL DEFAULT 0, strong_signals INTEGER NOT NULL DEFAULT 0, watch_signals INTEGER NOT NULL DEFAULT 0,
      paper_bets_inserted INTEGER NOT NULL DEFAULT 0, diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb, snapshot JSONB NOT NULL DEFAULT '{}'::jsonb
    )`;
    await sql`CREATE INDEX IF NOT EXISTS paper_observations_time_idx ON paper_observations(observed_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS paper_bets_status_idx ON paper_bets(status,entered_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS paper_bets_league_idx ON paper_bets(league,entered_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS paper_bets_event_idx ON paper_bets(event_id,entered_at DESC)`;
  })().catch(error=>{schemaReady=null;throw error;});
  return schemaReady;
}
export async function recordPaperObservation({games=[],oddsEvents=[],evaluation=null,saved=null}={}) {
  await ensurePaperSchema(); const sql=getSql();
  const marketRows=(oddsEvents||[]).reduce((n,event)=>n+(event.bookmakers||[]).reduce((m,book)=>m+(book.markets||[]).reduce((k,market)=>k+(market.outcomes||[]).length,0),0),0);
  const diagnostics=evaluation?.diagnostics||{};
  const [row]=await sql`INSERT INTO paper_observations(league,live_games,odds_events,market_rows,evaluated_candidates,strong_signals,watch_signals,paper_bets_inserted,diagnostics,snapshot)
    VALUES('ncaa',${games.length},${oddsEvents.length},${marketRows},${Number(evaluation?.evaluated||0)},${Number(evaluation?.qualifiedCount||0)},${Number(evaluation?.watchCount||0)},${Number(saved?.inserted||0)},${JSON.stringify(diagnostics)}::jsonb,
    ${JSON.stringify({games,oddsEvents,evaluation:evaluation?{engineVersion:evaluation.engineVersion,config:evaluation.config,diagnostics:evaluation.diagnostics,qualified:evaluation.qualified,rejected:evaluation.rejected}:null})}::jsonb) RETURNING id,observed_at`;
  return {id:row.id,observedAt:row.observed_at,liveGames:games.length,oddsEvents:oddsEvents.length,marketRows};
}
export async function getPaperObservationStatus(limit=100) {
  await ensurePaperSchema(); const sql=getSql();
  return await sql`SELECT id,observed_at,live_games,odds_events,market_rows,evaluated_candidates,strong_signals,watch_signals,paper_bets_inserted,diagnostics
    FROM paper_observations WHERE league='ncaa' ORDER BY observed_at DESC LIMIT ${limit}`;
}
export async function insertPaperBets(candidates, stakeUnits=1) {
  await ensurePaperSchema();
  if(!candidates.length) return {inserted:0,duplicates:0};
  const sql=getSql();
  const rows=await sql`
    INSERT INTO paper_bets(decision_key,engine_version,league,event_id,matchup,market_type,market_period,line_type,side,line,price,bookmaker,
      projected_total,current_total,model_probability,implied_probability,edge,model_sigma,model_method,period,clock,
      home_score,away_score,stake_units,raw_decision)
    SELECT x.decision_key,x.model_version,x.league,x.event_id,x.matchup,x.market_type,x.market_period,x.line_type,x.side,x.line,x.price,x.bookmaker,
      x.projected_total,x.current_total,x.probability,x.implied_probability,x.edge,x.sigma,x.method,x.period,x.clock,
      x.home_score,x.away_score,${Number(stakeUnits)},item
    FROM jsonb_array_elements(${JSON.stringify(candidates)}::jsonb) AS elements(item)
    CROSS JOIN LATERAL jsonb_to_record(elements.item) AS x(
      decision_key text,model_version text,league text,event_id text,matchup text,market_type text,market_period text,line_type text,side text,
      line numeric,price integer,bookmaker text,projected_total numeric,current_total numeric,probability numeric,
      implied_probability numeric,edge numeric,sigma numeric,method text,period integer,clock text,home_score integer,away_score integer
    )
    ON CONFLICT(decision_key) DO NOTHING RETURNING id
  `;
  return {inserted:rows.length,duplicates:candidates.length-rows.length};
}
export async function getPaperBetStatus() {
  await ensurePaperSchema(); const sql=getSql();
  const [s]=await sql`SELECT COUNT(*)::int total_bets,COUNT(*) FILTER(WHERE status='open')::int open_bets,
    COUNT(*) FILTER(WHERE status='settled')::int settled_bets,COUNT(*) FILTER(WHERE result='win')::int wins,
    COUNT(*) FILTER(WHERE result='loss')::int losses,COUNT(*) FILTER(WHERE result='push')::int pushes,
    COALESCE(SUM(profit_units) FILTER(WHERE status='settled'),0)::numeric net_units,
    COALESCE(SUM(stake_units) FILTER(WHERE status='settled'),0)::numeric settled_stakes,MAX(entered_at) last_entry
    FROM paper_bets WHERE league='ncaa'`;
  const decided=Number(s.wins)+Number(s.losses);
  return {...s,league:"ncaa",win_rate:decided?Number(s.wins)/decided:null,
    roi:Number(s.settled_stakes)>0?Number(s.net_units)/Number(s.settled_stakes):null,
    bankroll_units:100+Number(s.net_units)};
}
export async function getPaperBetBreakdown() {
  await ensurePaperSchema(); const sql=getSql();
  return await sql`SELECT league,market_type,market_period,side,status,
    COUNT(*)::int bets,COUNT(*) FILTER(WHERE result='win')::int wins,
    COUNT(*) FILTER(WHERE result='loss')::int losses,COUNT(*) FILTER(WHERE result='push')::int pushes,
    COALESCE(SUM(profit_units) FILTER(WHERE status='settled'),0)::numeric net_units,
    COALESCE(SUM(stake_units) FILTER(WHERE status='settled'),0)::numeric settled_stakes
    FROM paper_bets WHERE league='ncaa'
    GROUP BY league,market_type,market_period,side,status
    ORDER BY market_type,market_period,side,status`;
}
export async function listPaperBets(status=null,limit=100) {
  await ensurePaperSchema(); const sql=getSql();
  return status
    ? await sql`SELECT * FROM paper_bets WHERE league='ncaa' AND status=${status} ORDER BY entered_at DESC LIMIT ${limit}`
    : await sql`SELECT * FROM paper_bets WHERE league='ncaa' ORDER BY entered_at DESC LIMIT ${limit}`;
}
export async function settlePaperBets(settlements) {
  await ensurePaperSchema(); const sql=getSql();
  const rows=await sql`
    WITH incoming AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(settlements)}::jsonb) AS x(
      id bigint,result text,final_total numeric,profit_units numeric))
    UPDATE paper_bets b SET status='settled',result=i.result,final_total=i.final_total,
      profit_units=i.profit_units,settled_at=NOW()
    FROM incoming i WHERE b.id=i.id AND b.status='open' AND b.league='ncaa' AND i.result IN('win','loss','push') RETURNING b.id
  `;
  return {settled:rows.length};
}