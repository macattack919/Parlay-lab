import { gradePaperBet } from "../../lib/paper-betting-engine.js";
import { listPaperBets, settlePaperBets } from "../../lib/paper-betting-db.js";
export default async function handler(req,res) {
  if(req.method!=="POST") return res.status(405).json({error:"Use POST."});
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
    return res.status(200).json({ok:true,matched:matched.length,...saved});
  } catch(error) {
    return res.status(500).json({error:"Paper-bet settlement failed.",details:error.message});
  }
}