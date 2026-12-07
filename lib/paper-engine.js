import { fetchLiveGames } from "./paper-live.js";
import { evaluateLiveSignals } from "./live-signals.js";
import { addBet,acquireLock,ensurePaperSchema,finishRun,getOpenBets,readPaperStatus,releaseLock,settleBet,startRun } from "./paper-db.js";

function normalizeEvents(body){
 const events=Array.isArray(body)?body:(body.events||body.data||[]);
 return events.map(event=>({id:String(event.id),bookmakers:(event.bookmakers||[])
  .filter(book=>["fanduel","draftkings"].includes(String(book.key||"").toLowerCase()))
  .map(book=>({key:String(book.key).toLowerCase(),title:book.title||book.key,markets:(book.markets||[])
   .filter(market=>market.key==="totals"&&(!market.period||market.period==="full")&&market.line_type!=="alternate")
   .map(market=>({team:market.team||null,outcomes:(market.outcomes||[]).map(o=>({name:String(o.name).toUpperCase(),point:o.point==null?null:Number(o.point),price:o.price==null?null:Number(o.price)}))}))}))
 })).filter(event=>event.bookmakers.length);
}
function gameLines(events,gameId){
 const event=events.find(item=>String(item.id)===String(gameId));if(!event)return[];
 const lines=[];
 for(const book of event.bookmakers)for(const market of book.markets){
  if(market.team)continue;
  const over=market.outcomes.find(o=>o.name==="OVER"&&o.point!==null&&Number.isInteger(o.price));
  const under=market.outcomes.find(o=>o.name==="UNDER"&&o.point!==null&&Number.isInteger(o.price));
  if(over&&under&&over.point===under.point)lines.push({bookmaker:book.key,bookTitle:book.title,line:over.point,overOdds:over.price,underOdds:under.price});
 }
 return lines;
}
async function fetchOdds(){
 const key=process.env.PROPLINE_API_KEY;if(!key)throw new Error("PROPLINE_API_KEY is missing");
 const url=new URL("https://api.prop-line.com/v1/sports/basketball_ncaab/odds");url.searchParams.set("markets","totals");url.searchParams.set("bookmakers","fanduel,draftkings");
 const response=await fetch(url,{headers:{"X-API-Key":key,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body?.message||"PropLine HTTP "+response.status);
 return {updated:new Date().toISOString(),events:normalizeEvents(body)};
}
export async function runPaperEngine(){
 await ensurePaperSchema();if(!await acquireLock())return{skipped:true,reason:"Concurrent execution lock held"};
 let runId=null;
 try{
  runId=await startRun();
  const [feed,odds]=await Promise.all([fetchLiveGames(),fetchOdds()]);
  let signalsEvaluated=0,betsInserted=0,betsSettled=0;
  const openBets=await getOpenBets();
  for(const bet of openBets){
   const event=feed.completed.find(item=>String(item.id)===String(bet.game_id));if(!event)continue;
   const competitors=event.competitions?.[0]?.competitors||[];
   const home=competitors.find(team=>team.homeAway==="home"),away=competitors.find(team=>team.homeAway==="away");
   if(home&&away&&Number.isFinite(Number(home.score))&&Number.isFinite(Number(away.score))&&await settleBet(bet,Number(home.score),Number(away.score)))betsSettled++;
  }
  for(const game of feed.games){
   for(const line of gameLines(odds.events,game.id)){
    const candidates=evaluateLiveSignals({game,marketLine:line.line,projection:game.projection,marketUpdatedAt:odds.updated});
    signalsEvaluated+=candidates.length;
    for(const signal of candidates){
     const price=signal.pick==="OVER"?line.overOdds:line.underOdds;if(!Number.isInteger(price)||price===0)continue;
     if(await addBet({gameId:game.id,signalId:signal.id,bookmaker:line.bookmaker,marketKey:"game_total",pick:signal.pick,line:line.line,odds:price,matchup:game.matchup,period:game.period,clock:game.clock,homeScore:game.home.score,awayScore:game.away.score,currentTotal:game.home.score+game.away.score,projectedTotal:signal.projectedTotal,modelEdge:signal.modelEdge,marketAgeSeconds:signal.marketAgeSeconds,metadata:{label:signal.label,remainingMinutes:signal.remainingMinutes,neededPpm:signal.neededPpm,marketSource:"PropLine"}}))betsInserted++;
    }
   }
  }
  await finishRun(runId,{status:"SUCCESS",liveGames:feed.games.length,signalsEvaluated,betsInserted,betsSettled});
  return{ok:true,liveGames:feed.games.length,signalsEvaluated,betsInserted,betsSettled,status:await readPaperStatus()};
 }catch(error){
  if(runId)await finishRun(runId,{status:"ERROR",error:error.message});throw error;
 }finally{await releaseLock();}
}
