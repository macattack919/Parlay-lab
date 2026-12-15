import { buildLiveContext, buildScoreboardStatus } from "../lib/live-context.js";
import { projectLiveTotal, projectHalfTeamTotals, evaluateLateGameOverPotential } from "../lib/total-model.js";
import { evaluateSSM } from "../lib/ssm.js";
import { buildScoringWindows, buildScoringPaceTimeline } from "../lib/scoring-windows.js";

const SITE_BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball";
const CORE_BASE = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball";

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

function getPlayerStats(summary, teamId) {
  const team = (summary?.boxscore?.players || []).find(item => String(item.team?.id) === String(teamId));
  if (!team) return [];
  const players = [];
  for (const group of team.statistics || []) {
    const names = group.names || group.labels || [];
    for (const athlete of group.athletes || []) {
      const stats = {};
      (athlete.stats || []).forEach((value, index) => { if (names[index]) stats[names[index]] = value; });
      players.push({
        id: athlete.athlete?.id || athlete.id || null,
        name: athlete.athlete?.displayName || athlete.athlete?.shortName || athlete.athlete?.fullName || athlete.name || "Unknown player",
        starter: athlete.starter ?? null,
        active: athlete.active ?? null,
        stats
      });
    }
  }
  return players;
}
function buildLineup(players, plays, teamId, period) {
  const roster = players || [];
  const starters = roster.filter(player => (player.starter === true || String(player.starter).toLowerCase() === "true") && player.id);
  const playerIds = new Set(roster.map(player => String(player.id)));
  const onCourt = new Set(starters.map(player => String(player.id)));
  const orderedPlays = [...(plays || [])].sort((a,b) => (Number(a.sequenceNumber ?? a.sequence) || 0) - (Number(b.sequenceNumber ?? b.sequence) || 0));
  let substitutionsApplied = 0, substitutionsUnresolved = 0, substitutionsDetected = 0;
  for (const play of orderedPlays) {
    if (!/substitut|enters the game|leaves the game/i.test(play.text || "")) continue;
    if (play.team?.id && String(play.team.id) !== String(teamId)) continue;
    substitutionsDetected++;
    const participants = (play.participants || []).map(p => ({
      id: String(p.athlete?.id || p.id || ""),
      role: String(p.type?.text || p.type?.name || p.role || "").toLowerCase()
    })).filter(p => p.id && playerIds.has(p.id));
    const entering = participants.find(p => /in|enter|substitut.*in/.test(p.role));
    const leaving = participants.find(p => /out|leave|substitut.*out/.test(p.role));
    if (entering && leaving && entering.id !== leaving.id) {
      onCourt.delete(leaving.id); onCourt.add(entering.id); substitutionsApplied++;
    } else substitutionsUnresolved++;
  }
  const missingSubstitutionEvidence = Number(period) >= 2 && substitutionsApplied < 2;
  const valid = starters.length === 5 && onCourt.size === 5 && substitutionsUnresolved === 0 && !missingSubstitutionEvidence;
  return {
    available: valid,
    status: starters.length !== 5 ? "starting-five-unconfirmed" : missingSubstitutionEvidence ? "insufficient-substitution-evidence" : substitutionsUnresolved ? "substitutions-unconfirmed" : onCourt.size === 5 ? "live-lineup-tracked" : "lineup-unconfirmed",
    starterCount: starters.length, substitutionsDetected, substitutionsApplied, substitutionsUnresolved, missingSubstitutionEvidence,
    starters: starters.map(p => String(p.id)), onCourt: valid ? [...onCourt] : []
  };
}
function lineupData(summary, plays, homeId, awayId, period) {
  const homePlayers = getPlayerStats(summary, homeId), awayPlayers = getPlayerStats(summary, awayId);
  const home = buildLineup(homePlayers, plays, homeId, period), away = buildLineup(awayPlayers, plays, awayId, period);
  return {
    homePlayers, awayPlayers,
    lineupTracking: {
      available: home.available && away.available,
      status: home.available && away.available ? "live-lineup-tracked" : "lineup-unconfirmed",
      source: "ESPN live box-score starter flags + structured substitution events",
      home, away,
      confidence: home.available && away.available ? "starter-flags-and-structured-substitution-events" : "unconfirmed"
    }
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

export default async function handler(req, res) {
  try {
    const dateParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    const part = type => dateParts.find(item => item.type === type)?.value || "";
    const today = `${part("year")}${part("month")}${part("day")}`;
    const date = String(req.query?.date || today).replace(/[^0-9]/g, "");
    if (!/^\d{8}$/.test(date)) return res.status(400).json({ error: "Invalid date. Use YYYYMMDD." });

    const refreshToken = Date.now();
    // ESPN may index late-evening Eastern games under the next UTC calendar
    // date. Query both dates and keep only games ESPN currently marks live.
    const nextDateObj = new Date(Date.UTC(
      Number(date.slice(0,4)), Number(date.slice(4,6))-1, Number(date.slice(6,8))+1
    ));
    const nextDate = `${nextDateObj.getUTCFullYear()}${String(nextDateObj.getUTCMonth()+1).padStart(2,"0")}${String(nextDateObj.getUTCDate()).padStart(2,"0")}`;
    const scoreboardResults = await Promise.all([
      getJson(`${SITE_BASE}/scoreboard?${new URLSearchParams({ dates: date, limit: "500", groups: "50", _ts: String(refreshToken) })}`),
      getJson(`${SITE_BASE}/scoreboard?${new URLSearchParams({ dates: nextDate, limit: "500", groups: "50", _ts: String(refreshToken) })}`)
    ]);
    const allEvents = new Map();
    scoreboardResults.forEach(scoreboard => (scoreboard.events || []).forEach(event => {
      if (event?.id) allEvents.set(String(event.id), event);
    }));
    const liveEvents = [...allEvents.values()].filter(event => event.status?.type?.state === "in");

    const games = await mapLimit(liveEvents, 5, async event => {
      const id = String(event.id);
      const competitors = event.competitions?.[0]?.competitors || [];
      const homeComp = competitors.find(team => team.homeAway === "home");
      const awayComp = competitors.find(team => team.homeAway === "away");
      if (!homeComp || !awayComp) return { id, error: "Missing home/away scoreboard teams." };

      const [summary, situation] = await Promise.all([
        getJson(`${SITE_BASE}/summary?event=${encodeURIComponent(id)}&_ts=${refreshToken}`),
        getJson(`${CORE_BASE}/events/${encodeURIComponent(id)}/competitions/${encodeURIComponent(id)}/situation?lang=en&region=us&_ts=${refreshToken}`).catch(() => null)
      ]);
      const plays = (summary.plays || []).map(mapPlay);
      const homeStats = mapStats(summary, homeComp.id);
      const awayStats = mapStats(summary, awayComp.id);
      const period = num(event.status?.period) || 0;
      const lineups = lineupData(summary, summary.plays || [], homeComp.id, awayComp.id, period);
      const home = { id: String(homeComp.id), name: homeComp.team?.location || homeComp.team?.displayName || homeComp.team?.name || "Home", score: num(homeComp.score) ?? 0, stats: homeStats };
      const away = { id: String(awayComp.id), name: awayComp.team?.location || awayComp.team?.displayName || awayComp.team?.name || "Away", score: num(awayComp.score) ?? 0, stats: awayStats };
      const clock = event.status?.displayClock || "";
      const homeSituation = situation ? situationTeam(situation.homeTimeouts, situation.homeFouls) : null;
      const awaySituation = situation ? situationTeam(situation.awayTimeouts, situation.awayFouls) : null;
      const context = buildLiveContext({
        plays, homeTeamId: home.id, awayTeamId: away.id,
        homeScore: home.score, awayScore: away.score, period, clock, league: "ncaa"
      });
      context.ssm = evaluateSSM({
        plays, homeTeamId: home.id, awayTeamId: away.id,
        homeScore: home.score, awayScore: away.score, period, clock,
        remainingMinutes: context.remainingMinutes
      });
      context.scoringWindows = buildScoringWindows({
        plays, homeTeamId: home.id, awayTeamId: away.id, period, clock
      });
      context.scoringPaceTimeline = buildScoringPaceTimeline({
        plays, homeTeamId: home.id, awayTeamId: away.id, period, clock
      });
      const scoreboardStatus = situation ? buildScoreboardStatus({
        league: "ncaa", period, home: homeSituation, away: awaySituation
      }) : null;
      const clockMatch = String(clock).match(/^(\d+):(\d{1,2})$/);
      const clockSeconds = clockMatch ? Number(clockMatch[1]) * 60 + Number(clockMatch[2]) : null;
      const remainingMinutes = context.remainingMinutes ?? (clockSeconds === null ? null :
        period > 2 ? clockSeconds / 60 : ((2 - period) * 20 + clockSeconds / 60));
      const projection = projectLiveTotal({
        league: "ncaa", state: "in", period, clock,
        periodLengthSeconds: 1200, regulationPeriods: 2, home, away
      });
      const halfProjection = projectHalfTeamTotals({
        league: "ncaa", state: "in", period, clock,
        periodLengthSeconds: 1200, regulationPeriods: 2,
        home, away, scoringEvents: plays.filter(play => play.scoringPlay)
      });
      const homeBonus = scoreboardStatus?.home?.bonus;
      const awayBonus = scoreboardStatus?.away?.bonus;
      const lateGameOverPotential = evaluateLateGameOverPotential({
        league: "ncaa", state: "in", period, regulationPeriods: 2, remainingMinutes,
        homeScore: home.score, awayScore: away.score,
        homeTeamId: home.id, awayTeamId: away.id,
        possessionTeamId: context.possession?.teamId,
        homeOffense: homeBonus ? { label: homeBonus === "DB" ? "DOUBLE BONUS" : "BONUS", tone: "up" } : null,
        awayOffense: awayBonus ? { label: awayBonus === "DB" ? "DOUBLE BONUS" : "BONUS", tone: "up" } : null,
        homeTimeouts: scoreboardStatus?.home?.timeouts?.remaining,
        awayTimeouts: scoreboardStatus?.away?.timeouts?.remaining
      });
      return {
        id, league: "ncaa", state: "in", matchup: `${away.name} at ${home.name}`,
        status: event.status?.type?.shortDetail || event.status?.type?.description || "LIVE",
        period, clock, home, away, updated: new Date().toISOString(),
        homePlayers: lineups.homePlayers, awayPlayers: lineups.awayPlayers,
        lineupTracking: lineups.lineupTracking,
        context, scoreboardStatus, projection, halfProjection, lateGameOverPotential,
        dataQuality: {
          boxScoreAvailable: Object.keys(homeStats).length > 0 && Object.keys(awayStats).length > 0,
          playByPlayAvailable: plays.length > 0,
          situationAvailable: !!situation,
          possessionSource: context.possession?.source || "unavailable",
          possessionConfidence: context.possession?.confidence || "unknown"
        }
      };
    });

    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({
      source: "ESPN + GFI live model", league: "ncaa", updated: new Date().toISOString(),
      liveCount: liveEvents.length, successfulCount: games.filter(game => !game.error).length, games
    });
  } catch (error) {
    return res.status(502).json({ error: "Live intelligence request failed.", details: error.message });
  }
}
