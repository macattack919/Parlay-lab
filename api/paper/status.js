import { getPaperBetStatus, listPaperBets } from "../../lib/paper-betting-db.js";
export default async function handler(req,res) {
  if(req.method!=="GET") return res.status(405).json({error:"Use GET."});
  try {
    const status=await getPaperBetStatus();
    const limit=Math.min(200,Math.max(1,Number(req.query?.limit)||100));
    const bets=await listPaperBets(req.query?.status==="open"?"open":null,limit);
    res.setHeader("Cache-Control","no-store");
    return res.status(200).json({ok:true,status,bets,updated:new Date().toISOString()});
  } catch(error) {
    return res.status(500).json({error:"Could not load paper-betting results.",details:error.message});
  }
}