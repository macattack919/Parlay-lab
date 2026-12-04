import { gradeCompletedGames } from "../../lib/research-db.js";

const number = value => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;

export default async function handler(req, res) {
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
