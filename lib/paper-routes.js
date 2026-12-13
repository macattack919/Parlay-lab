import { evaluatePaperCandidates, gradePaperBet } from "./paper-betting-engine.js";
import { authorizePaperEngine } from "./paper-auth.js";
import { normalizeOddsEvents } from "./market-intelligence.js";
import {
  insertPaperBets, getPaperBetStatus, getPaperBetBreakdown, listPaperBets, settlePaperBets, recordPaperObservation, getPaperObservationStatus
} from "./paper-betting-db.js";

export async function evaluate(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Use POST."});
  if(!authorizePaperEngine(req,res)) return;
  try {
    const games=Array.isArray(req.body?.games)?req.body.games.filter(game=>String(game?.league||"").toLowerCase()==="ncaa").slice(0,100):[];
    const markets=Array.isArray(req.body?.markets)?req.body.markets.filter(market=>!market?.league||String(market.league).toLowerCase()==="ncaa").slice(0,2000):
      normalizeOddsEvents(Array.isArray(req.body?.oddsEvents)?req.body.oddsEvents:[],"ncaa").slice(0,2000);
    const config=req.body?.config&&typeof req.body.config==="object"?req.body.config:{};
    const evaluation=evaluatePaperCandidates({games,markets,config});
    const watch=evaluation.rejected.filter(item=>item.probability>=0.60&&item.edge>=0.03);
    evaluation.watchCount=watch.length;
    evaluation.watch=watch;
    const oddsEvents=Array.isArray(req.body?.oddsEvents)?req.body.oddsEvents:[];
    const stake=Number(config.stakeUnits)>0?Math.min(5,Number(config.stakeUnits)):1;
    const before=await getPaperBetStatus();
    const openCapacity=Math.max(0,30-Number(before.open_bets||0));
    const toInsert=evaluation.qualified.slice(0,openCapacity);
    const saved=await insertPaperBets(toInsert,stake);
    const observation=await recordPaperObservation({games,oddsEvents,evaluation,saved});
    const status=await getPaperBetStatus();
    const breakdown=await getPaperBetBreakdown();
    res.setHeader("Cache-Control","no-store");
    return res.status(200).json({ok:true,league:"ncaa",evaluation:{...evaluation,qualifiedCount:evaluation.qualified.length,
      qualified:evaluation.qualified.map(({decisionKey,...item})=>item),watch,observation},saved,status,breakdown});
  } catch(error) {
    return res.status(500).json({error:"Paper-bet evaluation failed.",details:error.message});
  }
}
export async function settle(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Use POST."});
  if(!authorizePaperEngine(req,res)) return;
  try {
    const eventId=String(req.body?.eventId||""), finalTotal=Number(req.body?.finalTotal);
    if(!eventId||!Number.isFinite(finalTotal)) return res.status(400).json({error:"eventId and finalTotal are required."});
    const open=await listPaperBets("open",500), matched=open.filter(b=>String(b.event_id)===eventId);
    const settlements=matched.map(b=>{
      const grade=gradePaperBet({side:b.side,line:b.line,finalTotal,price:b.price,stakeUnits:b.stake_units});
      return {id:b.id,result:grade.result,finalTotal,profitUnits:grade.profitUnits};
    });
    const saved=await settlePaperBets(settlements);
    res.setHeader("Cache-Control","no-store");
    return res.status(200).json({ok:true,league:"ncaa",matched:matched.length,...saved});
  } catch(error) {
    return res.status(500).json({error:"Paper-bet settlement failed.",details:error.message});
  }
}
export async function status(req,res) {
  if(req.method!=="GET") return res.status(405).json({error:"Use GET."});
  try {
    const [status,breakdown,observations]=await Promise.all([getPaperBetStatus(),getPaperBetBreakdown(),getPaperObservationStatus(100)]);
    const limit=Math.min(200,Math.max(1,Number(req.query?.limit)||100));
    const bets=await listPaperBets(req.query?.status==="open"?"open":null,limit);
    res.setHeader("Cache-Control","no-store");
    return res.status(200).json({ok:true,league:"ncaa",status,breakdown,bets,observations,updated:new Date().toISOString()});
  } catch(error) {
    return res.status(500).json({error:"Could not load paper-betting results.",details:error.message});
  }
}