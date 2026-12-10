// NCAA men's basketball paper-betting engine. Decisions are hypothetical and versioned.
export const ENGINE_VERSION = "paper-v2-ncaa";
export const DEFAULT_CONFIG = {
  league: "ncaa", minProbability: 0.68, minEdge: 0.08, minOdds: -250, maxOdds: 180,
  stakeUnits: 1, maxOpenBets: 30, maxBetsPerGame: 2, allowFallbackProjection: false,
  // Provisional residual standard deviation; replace with out-of-sample calibration.
  sigma: { ncaa: 10.5 }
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
function normalizeTeamName(value) {
  return String(value || "").toLowerCase()
    .replace(/\\bse\\b/g, "southeast")
    .replace(/\\bne\\b/g, "northeast")
    .replace(/\\bnw\\b/g, "northwest")
    .replace(/\\bsw\\b/g, "southwest")
    .replace(/\\bmt\\b/g, "mount")
    .replace(/\\bft\\b/g, "fort")
    .replace(/\\bst\\b/g, "state")
    .replace(/\\buniv(?:ersity)?\\b/g, "university")
    .replace(/\\b(redhawks|bulldogs|tigers|eagles|wildcats|cougars|panthers|bears|lions|hawks|warriors|rams|raiders|spartans|bruins|trojans|cardinals|knights|pirates|rebels|huskies|terrapins|terps|aggies|mustangs|cowboys|cowgirls|buffaloes|buffs|sooners|longhorns|jayhawks|cyclones|hoosiers|boilermakers|badgers|gophers|buckeyes|nittany lions|wolverines|fighting illini|hawkeyes|cornhuskers|volunteers|commodores|crimson tide|razorbacks|gators|seminoles|hurricanes|yellow jackets|wolfpack|blue devils|tar heels|demon deacons|cavaliers|hokies|orange|orange men|friars|hoyas|musketeers|bluejays|shockers|flyers|explorers|billikens|ramblers|broncos|falcons|matadors|anteaters|gaels|toreros|dons|pilots|beavers|ducks|utes|sun devils|wildcats|lobos|aggies|minutemen|retrievers|terriers|peacocks|jaguars|rattlers|hornets|bison|rangers|skyhawks|lumberjacks|bearkats|roadrunners|miners|mean green|thunderbirds|vandals|grizzlies|bobcats|mountaineers|colonials|spiders|tribe|phoenix|penguins|flames|leopards|bison|crusaders|orange wave)\\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}
function teamNamesMatch(a, b) {
  const left = normalizeTeamName(a), right = normalizeTeamName(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (Math.min(left.length, right.length) >= 5 &&
      (left.startsWith(right) || right.startsWith(left))) return true;
  // Allow common feed variations such as "SE Missouri State" vs "Southeast Missouri State".
  const aTokens = new Set(String(a || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\\s+/).filter(t => t.length > 2));
  const bTokens = new Set(String(b || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\\s+/).filter(t => t.length > 2));
  const shared = [...aTokens].filter(token => bTokens.has(token)).length;
  const smaller = Math.min(aTokens.size, bTokens.size);
  return smaller >= 2 && shared >= smaller - 1;
}
function findGameForMarket(market, gameById, games) {
  const byId = gameById.get(String(market.eventId));
  if (byId) return byId;
  const home = market.homeTeam, away = market.awayTeam;
  if (!home || !away) return null;
  const matches = games.filter(game =>
    teamNamesMatch(home, game.home?.name) &&
    teamNamesMatch(away, game.away?.name)
  );
  return matches.length === 1 ? matches[0] : null;
}
export function evaluatePaperCandidates({ games = [], markets = [], config = {} }) {
  const settings = { ...DEFAULT_CONFIG, ...config, league: "ncaa", sigma: { ...DEFAULT_CONFIG.sigma, ...(config.sigma || {}) } };
  const gameById = new Map(games.filter(g => g && g.id && String(g.league || "").toLowerCase() === "ncaa").map(g => [String(g.id), g]));
  const candidates = [];
  const diagnostics = {
    inputMarkets: markets.length, eligibleMarketRows: 0,
    matchedByEventId: 0, matchedByTeams: 0, unmatchedMarkets: 0, unsupportedBookmaker: 0,
    notLive: 0, nonGameTotal: 0, nonMainOrNonFull: 0, wrongLeagueOrSide: 0,
    matchedGamesNotLive: 0, missingProjection: 0, unsupportedProjectionMethod: 0,
    invalidLineOrPrice: 0, outsideOddsRange: 0, evaluatedCandidates: 0
  };
  for (const market of markets) {
    if (!market) continue;
    const marketPeriod = String(market.period || "full").toLowerCase();
    if (market.live !== true) { diagnostics.notLive++; continue; }
    if (market.marketType !== "game_total") { diagnostics.nonGameTotal++; continue; }
    if (market.lineType !== "main" || marketPeriod !== "full") { diagnostics.nonMainOrNonFull++; continue; }
    if ((market.league && String(market.league).toLowerCase() !== "ncaa") ||
        !["over","under"].includes(String(market.side).toLowerCase())) { diagnostics.wrongLeagueOrSide++; continue; }
    diagnostics.eligibleMarketRows++;
    if (!["fanduel","draftkings"].includes(String(market.bookmaker).toLowerCase())) { diagnostics.unsupportedBookmaker++; continue; }
    const game = findGameForMarket(market, gameById, games);
    if (!game) { diagnostics.unmatchedMarkets++; continue; }
    if (String(game.id) === String(market.eventId)) diagnostics.matchedByEventId++;
    else diagnostics.matchedByTeams++;
    if (game.error || game.state !== "in") { diagnostics.matchedGamesNotLive++; continue; }
    const projection = game.projection || game.projectionTotal;
    const projectedTotal = Number(projection?.total);
    if (!Number.isFinite(projectedTotal) || projectedTotal <= 0) { diagnostics.missingProjection++; continue; }
    if (!settings.allowFallbackProjection && projection?.method !== "possessions_efficiency") { diagnostics.unsupportedProjectionMethod++; continue; }
    const line = Number(market.line), price = Number(market.price);
    if (!Number.isFinite(line) || !Number.isFinite(price) || price === 0) { diagnostics.invalidLineOrPrice++; continue; }
    if (price < settings.minOdds || price > settings.maxOdds) { diagnostics.outsideOddsRange++; continue; }
    diagnostics.evaluatedCandidates++;
    const sigma = Number(settings.sigma.ncaa);
    if (!(sigma > 0)) continue;
    const z = (line - projectedTotal) / sigma, side = String(market.side).toLowerCase();
    const probability = side === "over" ? 1 - normalCdf(z) : normalCdf(z);
    const impliedProbability = americanToImpliedProbability(price), edge = probability - impliedProbability;
    candidates.push({
      league: "ncaa", eventId: String(game.id), matchup: String(game.matchup || market.matchup || "Basketball game"),
      marketType: "game_total", marketPeriod, lineType: "main", side, line, price,
      bookmaker: String(market.bookmaker).toLowerCase(), projectedTotal,
      currentTotal: Number(projection.currentTotal ?? ((game.home?.score || 0) + (game.away?.score || 0))),
      probability: Number(probability.toFixed(4)), impliedProbability: Number(impliedProbability.toFixed(4)),
      edge: Number(edge.toFixed(4)), sigma, method: projection.method, period: Number(game.period) || null,
      clock: String(game.clock || ""), homeScore: Number(game.home?.score) || 0, awayScore: Number(game.away?.score) || 0,
      modelVersion: ENGINE_VERSION, eventMatch: String(game.id) === String(market.eventId) ? "event_id" : "team_names",
      decisionKey: ["ncaa", game.id, "game_total"].join(":"),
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
    engineVersion: ENGINE_VERSION, league: "ncaa", marketPeriods: ["full"],
    config: { minProbability: settings.minProbability, minEdge: settings.minEdge, stakeUnits: settings.stakeUnits },
    evaluated: candidates.length, diagnostics, qualified: [...bestByDecision.values()].filter(x => x.qualifies),
    rejected: candidates.filter(x => !x.qualifies),
    note: "NCAA men's full-game main totals only. Probabilities use provisional normal-error assumptions and are not calibrated."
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