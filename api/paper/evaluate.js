import { evaluatePaperCandidates } from "../../lib/paper-betting-engine.js";
import { normalizeOddsEvents } from "../../lib/market-intelligence.js";
import { insertPaperBets, getPaperBetStatus } from "../../lib/paper-betting-db.js";
export default async function handler(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Use POST."});
  try {
    const games=Array.isArray(req.body?.games)?req.body.games.slice(0,100):[];
    const markets=Array.isArray(req.body?.markets)?req.body.markets.slice(0,2000):
      normalizeOddsEvents(Array.isArray(req.body?.oddsEvents)?req.body.oddsEvents:[],"ncaa").slice(0,2000);
    const config=req.body?.config&&typeof req.body.config==="object"?req.body.config:{};
    const evaluation=evaluatePaperCandidates({games,markets,config});
    const stake=Number(config.stakeUnits)>0?Math.min(5,Number(config.stakeUnits)):1;
    const before=await getPaperBetStatus();
    const openCapacity=Math.max(0,30-Number(before.open_bets||0));
    const toInsert=evaluation.qualified.slice(0,openCapacity);
    const saved=await insertPaperBets(toInsert,stake);
    const status=await getPaperBetStatus();
    res.setHeader("Cache-Control","no-store");
    return res.status(200).json({ok:true,evaluation:{...evaluation,qualifiedCount:evaluation.qualified.length,
      qualified:evaluation.qualified.map(({decisionKey,...item})=>item)},saved,status});
  } catch(error) {
    return res.status(500).json({error:"Paper-bet evaluation failed.",details:error.message});
  }
}