function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function mapStats(summary, teamId) {
  const team = (summary?.boxscore?.teams || []).find(item => String(item.team?.id) === String(teamId));
  const stats = {};
  (team?.statistics || []).forEach(stat => {
    const value = stat.displayValue ?? stat.value ?? null;
    [stat.name, stat.label, stat.abbreviation, stat.displayName].filter(Boolean)
      .forEach(key => { stats[String(key).toLowerCase()] = value; });
  });
  return stats;
}
function mapPlay(play) {
  const participants = Array.isArray(play.participants) ? play.participants.map(p => ({
    id: p.athlete?.id || p.id || null,
    name: p.athlete?.displayName || p.athlete?.shortName || p.displayName || p.name || null,
    role: p.type?.text || p.type?.name || p.role || p.type || ""
  })) : [];
  return {
    sequence: num(play.sequenceNumber ?? play.sequence),
    period: num(play.period?.number) || 0,
    clock: play.clock?.displayValue || "",
    homeScore: num(play.homeScore), awayScore: num(play.awayScore),
    teamId: play.team?.id || null, teamName: play.team?.displayName || null,
    possessionTeamId: play.possession?.team?.id || play.possession?.teamId || null,
    scoringPlay: !!play.scoringPlay, points: num(play.scoreValue),
    type: play.type?.text || play.type?.name || null,
    typeText: play.type?.text || play.type?.name || "",
    participants, description: play.text || ""
  };
}
function situationTeam(timeouts, fouls) {
  return {
    timeouts: { used: num(timeouts?.timeoutsCurrent), remaining: num(timeouts?.timeoutsRemainingCurrent) },
    fouls: {
      teamFouls: num(fouls?.teamFouls),
      teamFoulsCurrent: num(fouls?.teamFoulsCurrent),
      foulsToGive: num(fouls?.foulsToGive),
      bonusState: fouls?.bonusState ?? null
    }
  };
}
async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json", "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error(`ESPN request failed (${response.status})`);
  return response.json();
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try { out[index] = await fn(items[index]); } catch (error) { out[index] = { error: error.message }; }
    }
  }));
  return out;
}

export async function fetchLiveGames(){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const p=t=>parts.find(x=>x.type===t)?.value||"";const date=p("year")+p("month")+p("day");
 const score=await getJson("https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?"+new URLSearchParams({dates:date,limit:"500",groups:"50"}));
 const events=score.events||[];const live=events.filter(e=>e.status?.type?.state==="in");const completed=events.filter(e=>e.status?.type?.completed);
 const games=await mapLimit(live,5,async event=>{const id=String(event.id),teams=event.competitions?.[0]?.competitors||[],h=teams.find(t=>t.homeAway==="home"),a=teams.find(t=>t.homeAway==="away");if(!h||!a)throw new Error("Missing competitor data");const [summary,situation]=await Promise.all([getJson("https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event="+encodeURIComponent(id)),getJson("https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball/events/"+encodeURIComponent(id)+"/competitions/"+encodeURIComponent(id)+"/situation?lang=en&region=us").catch(()=>null)]);
 const home={id:String(h.id),name:h.team?.location||h.team?.displayName||"Home",score:num(h.score)||0,stats:mapStats(summary,h.id)},away={id:String(a.id),name:a.team?.location||a.team?.displayName||"Away",score:num(a.score)||0,stats:mapStats(summary,a.id)},period=num(event.status?.period)||0,clock=event.status?.displayClock||"",plays=(summary.plays||[]).map(mapPlay),context=buildLiveContext({plays,homeTeamId:home.id,awayTeamId:away.id,homeScore:home.score,awayScore:away.score,period,clock,league:"ncaa"}),situationStatus=situation?buildScoreboardStatus({league:"ncaa",period,home:situationTeam(situation.homeTimeouts,situation.homeFouls),away:situationTeam(situation.awayTimeouts,situation.awayFouls)}):null;
 const rawProjection=projectLiveTotal({league:"ncaa",state:"in",period,clock,periodLengthSeconds:1200,regulationPeriods:2,home,away});
 const clockMatch=String(clock).match(/^(\\d+):(\\d{1,2})$/);
 const remaining=clockMatch?(period>2?(Number(clockMatch[1])*60+Number(clockMatch[2]))/60:((2-period)*20+Number(clockMatch[1])+Number(clockMatch[2])/60)):null;
 const elapsed=remaining===null?null:40-remaining;
 const projectedTotal=Number(rawProjection?.total??rawProjection?.projectedTotal??rawProjection?.finalTotal);
 const projection={...rawProjection,total:Number.isFinite(projectedTotal)?projectedTotal:null,elapsedMinutes:rawProjection.elapsedMinutes??elapsed,remainingMinutes:rawProjection.remainingMinutes??remaining};
 return{id,matchup:away.name+" at "+home.name,period,clock,home,away,projection,dataQuality:{playByPlayAvailable:plays.length>0,situationAvailable:!!situation},context,situationStatus};});
 return{games,completed};
}
import { buildLiveContext,buildScoreboardStatus } from "./live-context.js";
import { projectLiveTotal } from "./total-model.js";
