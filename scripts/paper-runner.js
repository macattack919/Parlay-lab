const baseUrl = (process.env.PAPER_APP_URL || "https://parlay-lab-phi.vercel.app").replace(/\/$/, "");
const secret = process.env.PAPER_ENGINE_SECRET || "";
if (secret.length < 32) throw new Error("PAPER_ENGINE_SECRET must be configured as a GitHub Actions secret (32+ characters).");
async function request(path, options = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    ...options, headers: { Accept:"application/json", ...(options.body?{"Content-Type":"application/json"}:{}), ...(options.headers||{}) },
    signal: AbortSignal.timeout(45000)
  });
  const text=await response.text(); let data;
  try { data=text?JSON.parse(text):{}; } catch { throw new Error(`Non-JSON response from ${path} (HTTP ${response.status}).`); }
  if(!response.ok) throw new Error(`${path} returned HTTP ${response.status}: ${data.error||"request failed"}`);
  return data;
}
async function verifyWriteProtection(action) {
  const response=await fetch(new URL(`/api/paper-router?action=${action}`,baseUrl),{
    method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:"{}",signal:AbortSignal.timeout(20000)
  });
  const body=await response.json().catch(()=>({}));
  if(response.status!==401) throw new Error(`Security check failed for ${action}: expected HTTP 401 without credentials, received HTTP ${response.status} (${body.error||"no error message"}).`);
}
await verifyWriteProtection("evaluate"); await verifyWriteProtection("settle");
console.log("Security smoke tests passed: unauthenticated evaluate and settle POSTs both returned HTTP 401.");
const [scoreboard,openStatus]=await Promise.all([
  request("/api/scores"),request("/api/paper-router?action=status&status=open&limit=200")
]);
if(String(scoreboard.league||"").toLowerCase()!=="ncaa") throw new Error("Scoreboard league guard failed: expected NCAA data.");
const openBets=Array.isArray(openStatus.bets)?openStatus.bets:[], games=Array.isArray(scoreboard.games)?scoreboard.games:[];
const finalGames=games.filter(game=>String(game.state||"").toLowerCase()==="post"||/^final\b/i.test(String(game.status||"").trim()));
let settledCount=0;
for(const bet of openBets){
  if(String(bet.league).toLowerCase()!=="ncaa") continue;
  const finalGame=finalGames.find(game=>String(game.id)===String(bet.event_id));
  if(!finalGame) continue;
  const homeScore=Number(finalGame.home?.score),awayScore=Number(finalGame.away?.score);
  if(!Number.isFinite(homeScore)||!Number.isFinite(awayScore)) continue;
  const result=await request("/api/paper-router?action=settle",{
    method:"POST",headers:{Authorization:`Bearer ${secret}`},
    body:JSON.stringify({eventId:String(finalGame.id),finalTotal:homeScore+awayScore})
  });
  settledCount+=Number(result.settled||0);
}
const liveCount=Number(scoreboard.liveCount||games.filter(game=>game.state==="in").length);
let evaluationSummary={skipped:true,league:"ncaa",reason:"No live NCAA games on ESPN scoreboard."};
if(liveCount>0){
  const [liveData,oddsData]=await Promise.all([request("/api/live"),request("/api/odds")]);
  if(String(liveData.league||"").toLowerCase()!=="ncaa"||String(oddsData.sport||"")!=="basketball_ncaab")
    throw new Error("League guard failed: live data and odds must both be NCAA men's basketball.");
  const liveGames=(liveData.games||[]).filter(game=>game&&!game.error&&game.state==="in"&&game.league==="ncaa"&&game.projection);
  const liveOddsEvents=oddsData.events||[];
  const evaluation=await request("/api/paper-router?action=evaluate",{
    method:"POST",headers:{Authorization:`Bearer ${secret}`},
    body:JSON.stringify({games:liveGames,oddsEvents:liveOddsEvents})
  });
  evaluationSummary={skipped:false,league:"ncaa",liveGames:liveGames.length,liveOddsEvents:liveOddsEvents.length,
    evaluated:evaluation.evaluation?.evaluated??0,qualified:evaluation.evaluation?.qualifiedCount??0,watch:evaluation.evaluation?.watchCount??0,
    diagnostics:evaluation.evaluation?.diagnostics??null,
    inserted:evaluation.saved?.inserted??0,duplicates:evaluation.saved?.duplicates??0,
    openBets:evaluation.status?.open_bets??null,breakdown:evaluation.breakdown??[]};
}
console.log(JSON.stringify({ok:true,league:"ncaa",timestamp:new Date().toISOString(),security:"passed",settledCount,evaluation:evaluationSummary},null,2));