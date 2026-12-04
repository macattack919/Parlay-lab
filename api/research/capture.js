import { saveSnapshots } from "../../lib/research-db.js";

const number = value => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;

export default async function handler(req, res) {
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
