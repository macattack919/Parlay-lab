// Paper-betting engine v1. Decisions are hypothetical and intentionally versioned.
export const ENGINE_VERSION = "paper-v1-provisional";
export const DEFAULT_CONFIG = {
  minProbability: 0.68, minEdge: 0.08, minOdds: -250, maxOdds: 180,
  stakeUnits: 1, maxOpenBets: 30, maxBetsPerGame: 2, allowFallbackProjection: false,
  // Provisional residual standard deviations; replace with out-of-sample calibration.
  sigma: { ncaa: 10.5, nba: 12.5 }
};
export function americanToImpliedProbability(american) {
  const price = Number(american);
  if (!Number.isFinite(price) || price === 0) return null;
  return price > 0 ? 100 / (price + 100) : Math.abs(price) / (Math.abs(price) + 100);
}
export function normalCdf(z) {
  if (!Number.isFinite(z)) return z === Infinity ? 1 : z === -Infinity ? 0 : null;
  const sign = z < 0 ? -1 : 1, x = Math.abs(z) / Math.sqrt(2), t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-x*x);
  return 0.5 * (1 + sign * erf);
}
export function evaluatePaperCandidates({ games = [], markets = [], config = {} }) {
  const settings = { ...DEFAULT_CONFIG, ...config, sigma: { ...DEFAULT_CONFIG.sigma, ...(config.sigma || {}) } };
  const gameById = new Map(games.filter(g => g && g.id).map(g => [String(g.id), g]));
  const candidates = [];
  for (const market of markets) {
    if (!market || market.live !== true || market.marketType !== "game_total" || market.lineType !== "main" || (market.period && market.period !== "full") ||
        !["over","under"].includes(String(market.side).toLowerCase())) continue;
    if (!["fanduel","draftkings"].includes(String(market.bookmaker).toLowerCase())) continue;
    const game = gameById.get(String(market.eventId));
    if (!game || game.error || game.state !== "in") continue;
    const projection = game.projection || game.projectionTotal;
    const projectedTotal = Number(projection?.total);
    if (!Number.isFinite(projectedTotal) || projectedTotal <= 0) continue;
    if (!settings.allowFallbackProjection && projection?.method !== "possessions_efficiency") continue;
    const line = Number(market.line), price = Number(market.price);
    if (!Number.isFinite(line) || !Number.isFinite(price) || price === 0 || price < settings.minOdds || price > settings.maxOdds) continue;
    const league = String(game.league || market.league || "ncaa").toLowerCase();
    const sigma = Number(settings.sigma[league]);
    if (!(sigma > 0)) continue;
    const z = (line - projectedTotal) / sigma, side = String(market.side).toLowerCase();
    const probability = side === "over" ? 1 - normalCdf(z) : normalCdf(z);
    const impliedProbability = americanToImpliedProbability(price), edge = probability - impliedProbability;
    candidates.push({
      league, eventId: String(market.eventId), matchup: String(game.matchup || market.matchup || "Basketball game"),
      marketType: "game_total", marketKey: "totals", lineType: "main", side, line, price,
      bookmaker: String(market.bookmaker).toLowerCase(), projectedTotal,
      currentTotal: Number(projection.currentTotal ?? ((game.home?.score || 0) + (game.away?.score || 0))),
      probability: Number(probability.toFixed(4)), impliedProbability: Number(impliedProbability.toFixed(4)),
      edge: Number(edge.toFixed(4)), sigma, method: projection.method, period: Number(game.period) || null,
      clock: String(game.clock || ""), homeScore: Number(game.home?.score) || 0, awayScore: Number(game.away?.score) || 0,
      modelVersion: ENGINE_VERSION,
      decisionKey: [league, market.eventId, "game_total"].join(":"),
      qualifies: probability >= settings.minProbability && edge >= settings.minEdge,
      reason: probability < settings.minProbability ? "probability_below_threshold" : edge < settings.minEdge ? "edge_below_threshold" : "qualified"
    });
  }
  candidates.sort((a,b) => b.edge - a.edge);
  const bestByDecision = new Map();
  for (const item of candidates) {
    const old = bestByDecision.get(item.decisionKey);
    if (!old || item.edge > old.edge) bestByDecision.set(item.decisionKey, item);
  }
  return {
    engineVersion: ENGINE_VERSION,
    config: { minProbability: settings.minProbability, minEdge: settings.minEdge, stakeUnits: settings.stakeUnits },
    evaluated: candidates.length, qualified: [...bestByDecision.values()].filter(x => x.qualifies),
    rejected: candidates.filter(x => !x.qualifies),
    note: "Probabilities use provisional normal-error assumptions and are not calibrated. Paper results are not validated performance."
  };
}
export function gradePaperBet({ side, line, finalTotal, price, stakeUnits = 1 }) {
  const s=String(side).toLowerCase(), l=Number(line), total=Number(finalTotal), odds=Number(price), stake=Number(stakeUnits);
  if (!["over","under"].includes(s) || ![l,total,odds,stake].every(Number.isFinite) || odds===0 || stake<=0) throw new Error("Invalid paper bet settlement inputs.");
  if (total===l) return { result:"push", profitUnits:0 };
  const won=s==="over" ? total>l : total<l;
  const profitUnits=won ? (odds>0 ? stake*odds/100 : stake*100/Math.abs(odds)) : -stake;
  return { result:won?"win":"loss", profitUnits:Number(profitUnits.toFixed(4)) };
}