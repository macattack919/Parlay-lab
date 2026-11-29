import { buildTeamTotalPrediction } from "../lib/team-total-model.js";

const SITE_BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball";
const STANDINGS_BASE = "https://site.api.espn.com/apis/v2/sports/basketball/mens-college-basketball";

function numeric(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json", "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error(`ESPN request failed (${response.status})`);
  return response.json();
}

function flattenStandings(payload) {
  const teams = new Map();
  const visit = node => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.team?.id && Array.isArray(node.stats)) {
      const stats = Object.fromEntries(node.stats.map(stat => [String(stat.name || "").toLowerCase(), numeric(stat.value ?? stat.displayValue)]));
      const wins = stats.wins ?? 0;
      const losses = stats.losses ?? 0;
      const gamesPlayed = wins + losses;
      const pointsFor = stats.pointsfor;
      const pointsAgainst = stats.pointsagainst;
      if (gamesPlayed > 0 && pointsFor !== null && pointsAgainst !== null) {
        teams.set(String(node.team.id), {
          id: String(node.team.id),
          name: node.team.displayName || node.team.name || "Team",
          gamesPlayed,
          pointsPerGame: pointsFor / gamesPlayed,
          pointsAllowedPerGame: pointsAgainst / gamesPlayed
        });
      }
    }
    Object.values(node).forEach(visit);
  };
  visit(payload);
  return teams;
}

function mapEvents(payload) {
  return (payload.events || []).map(event => {
    const competitors = event.competitions?.[0]?.competitors || [];
    const home = competitors.find(team => team.homeAway === "home");
    const away = competitors.find(team => team.homeAway === "away");
    const mapTeam = item => ({
      id: item?.team?.id ? String(item.team.id) : null,
      name: item?.team?.location || item?.team?.shortDisplayName || item?.team?.displayName || "Team"
    });
    return {
      id: String(event.id),
      date: event.date,
      status: event.status?.type?.description || "Scheduled",
      state: event.status?.type?.state || "pre",
      home: mapTeam(home),
      away: mapTeam(away)
    };
  }).filter(game => game.home.id && game.away.id);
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

    const season = Number(req.query?.season) || (new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear());
    const [scoreboard, standings] = await Promise.all([
      getJson(`${SITE_BASE}/scoreboard?${new URLSearchParams({ dates: date, limit: "500", groups: "50" })}`),
      getJson(`${STANDINGS_BASE}/standings?season=${season}`)
    ]);
    const teamStats = flattenStandings(standings);
    const games = mapEvents(scoreboard).filter(game => game.state !== "post").map(game => {
      const homeStats = teamStats.get(game.home.id);
      const awayStats = teamStats.get(game.away.id);
      const prediction = buildTeamTotalPrediction({
        league: "ncaa",
        state: "pregame",
        home: { ...homeStats, ...game.home },
        away: { ...awayStats, ...game.away }
      });
      return {
        ...game,
        prediction,
        dataQuality: {
          homeStatsAvailable: !!homeStats,
          awayStatsAvailable: !!awayStats,
          homeGamesPlayed: homeStats?.gamesPlayed ?? 0,
          awayGamesPlayed: awayStats?.gamesPlayed ?? 0
        }
      };
    });

    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({
      source: "ESPN scoreboard + standings",
      league: "ncaa",
      season,
      date,
      updated: new Date().toISOString(),
      teamStatsCount: teamStats.size,
      games
    });
  } catch (error) {
    return res.status(502).json({ error: "Pregame team-total predictions unavailable.", details: error.message });
  }
}
