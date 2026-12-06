import { saveSnapshots } from "../research-db.js";

const number = value => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;

export async function capture(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    const snapshots = Array.isArray(req.body?.snapshots) ? req.body.snapshots.slice(0, 100) : [];
    const valid = snapshots.filter(item =>
      item && String(item.gameId || "").length <= 40 &&
      ["fanduel", "draftkings"].includes(String(item.bookmaker || "").toLowerCase()) &&
      [10, 6, 4, 3, 2].includes(Number(item.checkpointMinutes)) &&
      number(item.marketLine) !== null && number(item.projectedTotal) !== null
    ).map(item => ({
      gameId: String(item.gameId),
      matchup: String(item.matchup || "NCAA game").slice(0, 160),
      checkpointMinutes: Number(item.checkpointMinutes),
      bookmaker: String(item.bookmaker).toLowerCase(),
      period: number(item.period), clock: String(item.clock || "").slice(0, 12),
      remainingMinutes: number(item.remainingMinutes),
      homeScore: number(item.homeScore), awayScore: number(item.awayScore),
      liveTotal: number(item.liveTotal), marketLine: number(item.marketLine),
      overPrice: number(item.overPrice), underPrice: number(item.underPrice),
      projectedTotal: number(item.projectedTotal),
      modelEdge: number(item.projectedTotal) - number(item.marketLine),
      projectedRemainingPossessions: number(item.projectedRemainingPossessions),
      possessionsPerMinute: number(item.possessionsPerMinute),
      homePPP: number(item.homePPP), awayPPP: number(item.awayPPP),
      homeTeamFouls: number(item.homeTeamFouls), awayTeamFouls: number(item.awayTeamFouls),
      homeBonus: item.homeBonus ? String(item.homeBonus).slice(0, 20) : null,
      awayBonus: item.awayBonus ? String(item.awayBonus).slice(0, 20) : null,
      homeTimeouts: number(item.homeTimeouts), awayTimeouts: number(item.awayTimeouts),
      dataQuality: item.dataQuality && typeof item.dataQuality === "object" ? item.dataQuality : {}
    }));
    const result = await saveSnapshots(valid);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    return res.status(500).json({ error: "Could not save research snapshots.", details: error.message });
  }
}

import { gradeCompletedGames } from "../research-db.js";

const number = value => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;

export async function grade(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    const games = (Array.isArray(req.body?.games) ? req.body.games : []).slice(0, 100)
      .filter(game => game && String(game.gameId || "").length <= 40 &&
        number(game.homeScore) !== null && number(game.awayScore) !== null)
      .map(game => ({
        gameId: String(game.gameId),
        homeScore: number(game.homeScore),
        awayScore: number(game.awayScore),
        finalTotal: number(game.homeScore) + number(game.awayScore)
      }));
    const result = await gradeCompletedGames(games);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    return res.status(500).json({ error: "Could not grade completed games.", details: error.message });
  }
}

import { saveMarketSnapshots, saveMarketAvailability } from "../market-research-db.js";

const number = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const allowedMarkets = new Set(["totals", "player_points", "player_rebounds", "player_assists"]);

export async function marketCapture(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    const incoming = Array.isArray(req.body?.snapshots) ? req.body.snapshots.slice(0, 2500) : [];
    const availabilityIncoming = Array.isArray(req.body?.availability) ? req.body.availability.slice(0, 5000) : [];
    const snapshots = incoming.filter(item =>
      item &&
      ["nba", "ncaa"].includes(String(item.league || "").toLowerCase()) &&
      String(item.eventId || "").length > 0 && String(item.eventId || "").length <= 80 &&
      ["fanduel", "draftkings"].includes(String(item.bookmaker || "").toLowerCase()) &&
      allowedMarkets.has(String(item.marketKey || "")) &&
      ["game_total", "team_total", "player_prop"].includes(String(item.marketType || "")) &&
      ["over", "under"].includes(String(item.side || "").toLowerCase()) &&
      number(item.line) !== null && number(item.price) !== null && number(item.price) !== 0
    ).map(item => {
      const providerTime = item.providerUpdatedAt && Number.isFinite(Date.parse(item.providerUpdatedAt))
        ? new Date(item.providerUpdatedAt).toISOString()
        : null;
      return {
        league: String(item.league).toLowerCase(),
        eventId: String(item.eventId),
        matchup: String(item.matchup || "Basketball game").slice(0, 180),
        marketKey: String(item.marketKey),
        marketType: String(item.marketType),
        lineType: String(item.lineType || "main").slice(0, 24),
        subject: item.subject ? String(item.subject).slice(0, 120) : null,
        subjectKey: String(item.subjectKey || item.playerId || item.subject || "").slice(0, 140),
        playerId: item.playerId ? String(item.playerId).slice(0, 80) : null,
        period: String(item.period || "full").slice(0, 20),
        bookmaker: String(item.bookmaker).toLowerCase(),
        side: String(item.side).toLowerCase(),
        line: number(item.line),
        price: Math.round(number(item.price)),
        live: Boolean(item.live),
        providerUpdatedAt: providerTime
      };
    });
    const availability = availabilityIncoming.filter(item =>
      item &&
      ["nba", "ncaa"].includes(String(item.league || "").toLowerCase()) &&
      String(item.eventId || "").length > 0 && String(item.eventId || "").length <= 80 &&
      ["fanduel", "draftkings"].includes(String(item.bookmaker || "").toLowerCase()) &&
      allowedMarkets.has(String(item.marketKey || "")) &&
      typeof item.bookmakerReturned === "boolean" &&
      (item.marketReturned === null || typeof item.marketReturned === "boolean")
    ).map(item => ({
      league: String(item.league).toLowerCase(),
      eventId: String(item.eventId),
      matchup: String(item.matchup || "Basketball game").slice(0, 180),
      bookmaker: String(item.bookmaker).toLowerCase(),
      marketKey: String(item.marketKey),
      bookmakerReturned: item.bookmakerReturned,
      marketReturned: item.bookmakerReturned ? item.marketReturned : null
    }));
    const saved = await saveMarketSnapshots(snapshots);
    const availabilitySaved = await saveMarketAvailability(availability);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, ...saved, availabilitySaved: availabilitySaved.received });
  } catch (error) {
    return res.status(500).json({ error: "Could not save market snapshots.", details: error.message });
  }
}

import { getMarketResearchStatus } from "../market-research-db.js";

export async function marketStatus(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  try {
    const status = await getMarketResearchStatus();
    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({ ok: true, status, updated: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: "Could not load market research status.", details: error.message });
  }
}

import { getResearchStats, getResearchStatus } from "../research-db.js";

export async function stats(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  try {
    const [stats, status] = await Promise.all([getResearchStats(), getResearchStatus()]);
    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({ ok: true, stats, status, updated: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: "Could not load model research.", details: error.message });
  }
}

