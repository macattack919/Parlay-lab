import { saveMarketSnapshots, saveMarketAvailability } from "../../lib/market-research-db.js";

const number = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const allowedMarkets = new Set(["totals", "player_points", "player_rebounds", "player_assists"]);

export default async function handler(req, res) {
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
