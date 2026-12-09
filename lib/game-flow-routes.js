import { buildGameFlowSnapshot } from "./game-flow-metrics.js";
import { saveGameFlowSnapshots, getGameFlowResearchStatus } from "./game-flow-db.js";

const number = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

function seasonFor(dateValue) {
  const date = dateValue && Number.isFinite(Date.parse(dateValue)) ? new Date(dateValue) : new Date();
  const year = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 6 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

function normalizeGame(game) {
  const metrics = buildGameFlowSnapshot(game);
  const home = metrics.home, away = metrics.away;
  const flow = game.flow || {};
  return {
    gameId: String(game.id),
    season: seasonFor(game.date),
    gameDate: game.date && Number.isFinite(Date.parse(game.date)) ? new Date(game.date).toISOString() : null,
    matchup: String(game.matchup || "NCAA game").slice(0, 180),
    homeTeamId: game.home?.id ? String(game.home.id) : null,
    homeTeam: String(game.home?.name || "Home").slice(0, 100),
    awayTeamId: game.away?.id ? String(game.away.id) : null,
    awayTeam: String(game.away?.name || "Away").slice(0, 100),
    gameState: String(game.state || "in"),
    period: number(game.period),
    clock: String(game.clock || "").slice(0, 12),
    elapsedMinutes: metrics.elapsedMinutes,
    remainingMinutes: metrics.remainingMinutes,
    homeScore: number(game.home?.score),
    awayScore: number(game.away?.score),
    totalScore: metrics.totalScore,
    scoreMargin: metrics.scoreMargin,
    homePossessions: home.estimatedPossessions,
    awayPossessions: away.estimatedPossessions,
    combinedPossessions: metrics.estimatedPossessions,
    estimatedPacePer40: metrics.estimatedPacePer40,
    homePPP: home.pointsPerPossession,
    awayPPP: away.pointsPerPossession,
    combinedPPP: metrics.combinedPointsPerPossession,
    homeEfgPct: home.effectiveFieldGoalPct,
    awayEfgPct: away.effectiveFieldGoalPct,
    homeThreePointAttemptRate: home.threePointAttemptRate,
    awayThreePointAttemptRate: away.threePointAttemptRate,
    homeFreeThrowRate: home.freeThrowRate,
    awayFreeThrowRate: away.freeThrowRate,
    homeTurnoverRate: home.turnoverRate,
    awayTurnoverRate: away.turnoverRate,
    homeOffensiveRebounds: home.offensiveRebounds,
    awayOffensiveRebounds: away.offensiveRebounds,
    homeTurnovers: home.turnovers,
    awayTurnovers: away.turnovers,
    homePointsOffTurnovers: home.pointsOffTurnovers,
    awayPointsOffTurnovers: away.pointsOffTurnovers,
    homeSecondChancePoints: home.secondChancePoints,
    awaySecondChancePoints: away.secondChancePoints,
    homeFastBreakPoints: home.fastBreakPoints,
    awayFastBreakPoints: away.fastBreakPoints,
    homeLastFivePoints: number(flow.homeLastFivePoints),
    awayLastFivePoints: number(flow.awayLastFivePoints),
    currentRunTeamId: flow.currentScoringRunTeamId ? String(flow.currentScoringRunTeamId) : null,
    currentRunPoints: number(flow.currentScoringRunPoints),
    longestUnansweredRunPoints: number(flow.longestUnansweredRunPoints),
    homeScoringDroughtMinutes: number(flow.homeScoringDroughtMinutes),
    awayScoringDroughtMinutes: number(flow.awayScoringDroughtMinutes),
    liveProjectedTotal: number(game.projection?.total),
    liveMarketTotal: number(game.marketTotal),
    sourceQuality: game.dataQuality || {},
    rawMetrics: { home, away, flow, projection: game.projection || {}, scoreboardStatus: game.scoreboardStatus || {} }
  };
}

export async function captureGameFlow(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    const incoming = Array.isArray(req.body?.games) ? req.body.games.slice(0, 100) : [];
    const valid = incoming.filter(game =>
      game && String(game.id || "").length > 0 && String(game.id || "").length <= 80 &&
      game.home && game.away && String(game.state || "in") === "in"
    ).map(normalizeGame);
    const result = await saveGameFlowSnapshots(valid);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    return res.status(500).json({ error: "Could not save NCAA game-flow research.", details: error.message });
  }
}

export async function gameFlowStatus(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  try {
    const status = await getGameFlowResearchStatus();
    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({ ok: true, status, updated: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: "Could not load NCAA game-flow research status.", details: error.message });
  }
}
