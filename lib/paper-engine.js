import { fetchLiveGames } from "./paper-live.js";
import { evaluateLiveSignals } from "./live-signals.js";
import { addBet,acquireLock,ensurePaperSchema,finishRun,getOpenBets,readPaperStatus,releaseLock,settleBet,startRun } from "./paper-db.js";
function toDecimal(american) {
  const a = Number(american);
  if (!Number.isFinite(a) || a === 0) return null;
  return a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a);
}
function toAmerican(decimal) {
  if (!(decimal > 1)) return null;
  return decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
}
function legFrom(event, book, market, outcome) {
  return {
    eventId: event.id,
    matchup: (event.awayTeam || event.away_team || "Away") + " at " + (event.homeTeam || event.home_team || "Home"),
    team: market.team || null,
    market: market.team ? "Team total under" : "Game total over",
    side: outcome.name,
    point: outcome.point ?? null,
    price: Number(outcome.price),
    bookKey: book.key,
    bookTitle: book.title || book.key,
    bookLink: book.link || null,
    lineType: market.line_type || "main",
    live: Boolean(event.live)
  };
}
function buildOpportunities(events) {
  const byBook = new Map();
  for (const event of events) {
    for (const book of (event.bookmakers || [])) {
      if (!["fanduel","draftkings"].includes(String(book.key||"").toLowerCase())) continue;
      if (!byBook.has(book.key)) byBook.set(book.key, { title: book.title || book.key, under: [], over: [] });
      const bucket = byBook.get(book.key);
      for (const market of (book.markets || [])) {
        if (market.key !== "totals" || (market.period && market.period !== "full") || market.lineType === "alternate") continue;
        for (const outcome of (market.outcomes || [])) {
          const side = String(outcome.name || "").toLowerCase();
          const price = Number(outcome.price);
          if (!Number.isFinite(price) || price > -400 || price < -600) continue;
          const leg = legFrom(event, book, market, outcome);
          if (market.team && side === "under") bucket.under.push(leg);
          if (!market.team && side === "over") bucket.over.push(leg);
        }
      }
    }
  }
  const combinations = [];
  let examined = 0;
  for (const [bookKey, bucket] of byBook) {
    for (let i=0;i<bucket.under.length;i++) {
      for (let j=i+1;j<bucket.under.length;j++) {
        if(bucket.under[i].eventId===bucket.under[j].eventId)continue;
        for(const over of bucket.over) {
          if(over.eventId===bucket.under[i].eventId||over.eventId===bucket.under[j].eventId)continue;
          if(++examined>50000)break;
          const legs=[bucket.under[i],bucket.under[j],over];
          const decimal=legs.reduce((product,leg)=>product*toDecimal(leg.price),1);
          combinations.push({bookKey,bookTitle:bucket.title,legs,baseAmerican:toAmerican(decimal),decimal:Number(decimal.toFixed(4))});
        }
        if(examined>50000)break;
      }
      if(examined>50000)break;
    }
    if(examined>50000)break;
  }
  combinations.sort((a,b)=>Math.abs(a.baseAmerican-125)-Math.abs(b.baseAmerican-125));
  return {threeLegOpportunities:combinations.slice(0,50),combinationsExamined:examined};
}

async function fetchOdds(){const key=process.env.PROPLINE_API_KEY;if(!key)throw new Error("PROPLINE_API_KEY is missing");const url=new URL("https://api.prop-line.com/v1/sports/basketball_ncaab/odds");url.searchParams.set("markets","totals");url.searchParams.set("bookmakers","fanduel,draftkings");const r=await fetch(url,{headers:{"X-API-Key":key,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)});const body=await r.json().catch(()=>({}));if(!r.ok)throw new Error(body?.message||"PropLine HTTP "+r.status);return{updated:new Date().toISOString(),events:normalizeEvents(body)};}
function toDecimal(american) {
  const a = Number(american);
  if (!Number.isFinite(a) || a === 0) return null;
  return a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a);
}
function toAmerican(decimal) {
  if (!(decimal > 1)) return null;
  return decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
}
function legFrom(event, book, market, outcome) {
  return {
    eventId: event.id,
    matchup: (event.awayTeam || event.away_team || "Away") + " at " + (event.homeTeam || event.home_team || "Home"),
    team: market.team || null,
    market: market.team ? "Team total under" : "Game total over",
    side: outcome.name,
    point: outcome.point ?? null,
    price: Number(outcome.price),
    bookKey: book.key,
    bookTitle: book.title || book.key,
    bookLink: book.link || null,
    lineType: market.line_type || "main",
    live: Boolean(event.live)
  };
}

function normalizeEvents(body){const events=Array.isArray(body)?body:(body.events||body.data||[]);return events.map(event=>({id:String(event.id),bookmakers:(event.bookmakers||[]).filter(b=>["fanduel","draftkings"].includes(String(b.key||"").toLowerCase())).map(book=>({key:String(book.key).toLowerCase(),title:book.title||book.key,markets:(book.markets||[]).filter(m=>m.key==="totals"&&(!m.period||m.period==="full")&&m.line_type!=="alternate").map(m=>({team:m.team||null,outcomes:(m.outcomes||[]).map(o=>({name:String(o.name).toUpperCase(),point:o.point==null?null:Number(o.point),price:o.price==null?null:Number(o.price)}))}))}))})).filter(e=>e.bookmakers.length);}
function gameLines(event,gameId){const e=event.find(x=>String(x.id)===String(gameId));if(!e)return[];const out=[];for(const b of e.bookmakers)for(const m of b.markets){if(m.team)continue;const over=m.outcomes.find(x=>x.name==="OVER"&&x.point!==null),under=m.outcomes.find(x=>x.name==="UNDER"&&x.point!==null);if(over&&under&&over.point===under.point)out.push({bookmaker:b.key,bookTitle:b.title,line:over.point,overOdds:over.price,underOdds:under.price});}return out;}
export async function runPaperEngine(){await ensurePaperSchema();if(!await acquireLock())return{skipped:true,reason:"Concurrent execution lock held"};let runId=null;try{runId=await startRun();const [feed,odds]=await Promise.all([fetchLiveGames(),fetchOdds()]);let signals=0,inserted=0,settled=0;const pending=await getOpenBets();for(const bet of pending){const ev=feed.completed.find(x=>String(x.id)===String(bet.game_id));if(!ev)continue;const c=ev.competitions?.[0]?.competitors||[],h=c.find(x=>x.homeAway==="home"),a=c.find(x=>x.homeAway==="away");if(h&&a&&Number.isFinite(Number(h.score))&&Number.isFinite(Number(a.score))&&await settleBet(bet,Number(h.score),Number(a.score)))settled++;}
 for(const game of feed.games){const lines=gameLines(odds.events,game.id);for(const line of lines){const candidates=evaluateLiveSignals({game,marketLine:line.line,projection:game.projection,marketUpdatedAt:odds.updated});signals+=candidates.length;for(const signal of candidates){const oddsValue=signal.pick==="OVER"?line.overOdds:line.underOdds;if(!Number.isInteger(oddsValue)||oddsValue===0)continue;if(await addBet({gameId:game.id,signalId:signal.id,bookmaker:line.bookmaker,marketKey:"game_total",pick:signal.pick,line:line.line,odds:oddsValue,matchup:game.matchup,period:game.period,clock:game.clock,homeScore:game.home.score,awayScore:game.away.score,currentTotal:game.home.score+game.away.score,projectedTotal:signal.projectedTotal,modelEdge:signal.modelEdge,marketAgeSeconds:signal.marketAgeSeconds,metadata:{label:signal.label,remainingMinutes:signal.remainingMinutes,neededPpm:signal.neededPpm,marketSource:"PropLine"}}))inserted++;}}}
 await finishRun(runId,{status:"SUCCESS",liveGames:feed.games.length,signalsEvaluated:signals,betsInserted:inserted,betsSettled:settled});return{ok:true,liveGames:feed.games.length,signalsEvaluated:signals,betsInserted:inserted,betsSettled:settled,status:await readPaperStatus()};
 }catch(error){if(runId)await finishRun(runId,{status:"ERROR",error:error.message});throw error;}finally{await releaseLock();}}
