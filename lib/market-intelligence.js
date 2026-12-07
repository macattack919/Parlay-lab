export const SUPPORTED_BOOKS = new Set(["fanduel", "draftkings"]);
export const NBA_MARKETS = ["totals", "player_points", "player_rebounds", "player_assists"];

export function americanToImpliedProbability(price) {
  const value = Number(price);
  if (!Number.isFinite(value) || value === 0) return null;
  return value > 0 ? 100 / (value + 100) : Math.abs(value) / (Math.abs(value) + 100);
}

export function americanToDecimal(price) {
  const value = Number(price);
  if (!Number.isFinite(value) || value === 0) return null;
  return value > 0 ? 1 + value / 100 : 1 + 100 / Math.abs(value);
}

const clean = value => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

export function normalizeOddsEvents(events, league) {
  const rows = [];
  for (const event of Array.isArray(events) ? events : []) {
    for (const book of event.bookmakers || []) {
      const bookmaker = String(book.key || "").toLowerCase();
      if (!SUPPORTED_BOOKS.has(bookmaker)) continue;
      for (const market of book.markets || []) {
        const marketKey = String(market.key || "");
        const marketType = marketKey === "totals"
          ? (market.team ? "team_total" : "game_total")
          : marketKey.startsWith("player_") ? "player_prop" : "other";
        if (!["game_total", "team_total", "player_prop"].includes(marketType)) continue;
        for (const outcome of market.outcomes || []) {
          const side = String(outcome.name || "").toLowerCase();
          const line = Number(outcome.point);
          const price = Number(outcome.price);
          if (!["over", "under"].includes(side) || !Number.isFinite(line) || !Number.isFinite(price) || price === 0) continue;
          const subject = market.team || outcome.description || null;
          const playerId = outcome.player_id || market.player_id || null;
          rows.push({
            league,
            eventId: String(event.id),
            matchup: (event.away_team || event.awayTeam || "Away") + " at " + (event.home_team || event.homeTeam || "Home"),
            homeTeam: event.home_team || event.homeTeam || null,
            awayTeam: event.away_team || event.awayTeam || null,
            commenceTime: event.commence_time || null,
            live: Boolean(event.live),
            bookmaker,
            bookmakerTitle: book.title || bookmaker,
            marketKey,
            marketType,
            lineType: market.line_type || market.lineType || "main",
            marketDescription: market.description || marketKey,
            subject,
            subjectKey: playerId ? String(playerId) : clean(subject),
            playerId: playerId ? String(playerId) : null,
            period: market.period || "full",
            side,
            line,
            price,
            providerUpdatedAt: outcome.last_update || market.last_update || book.last_update || null,
            bookLink: book.link || null
          });
        }
      }
    }
  }
  return rows;
}

export function compareMarketRows(rows, now = Date.now()) {
  const byExactMarket = new Map();
  const byMarketSide = new Map();
  for (const row of rows || []) {
    const base = [row.league, row.eventId, row.marketKey, row.period, row.lineType || "main", row.subjectKey].join("|");
    const exactKey = [base, row.line].join("|");
    const sideKey = [base, row.side].join("|");
    if (!byExactMarket.has(exactKey)) byExactMarket.set(exactKey, []);
    byExactMarket.get(exactKey).push(row);
    if (!byMarketSide.has(sideKey)) byMarketSide.set(sideKey, []);
    byMarketSide.get(sideKey).push(row);
  }

  const priceDiscrepancies = [];
  const arbitrageCandidates = [];
  for (const [key, group] of byExactMarket) {
    const bySide = { over: [], under: [] };
    for (const row of group) bySide[row.side].push(row);
    for (const side of ["over", "under"]) {
      const offers = bySide[side];
      for (let i = 0; i < offers.length; i++) {
        for (let j = i + 1; j < offers.length; j++) {
          if (offers[i].bookmaker === offers[j].bookmaker) continue;
          const difference = Math.abs(offers[i].price - offers[j].price);
          if (difference >= 10) {
            priceDiscrepancies.push({
              key, side, line: offers[i].line,
              market: offers[i].marketDescription, matchup: offers[i].matchup,
              subject: offers[i].subject, league: offers[i].league,
              books: [offers[i], offers[j]], priceDifference: difference
            });
          }
        }
      }
    }
    for (const over of bySide.over) {
      for (const under of bySide.under) {
        if (over.bookmaker === under.bookmaker) continue;
        const overProb = americanToImpliedProbability(over.price);
        const underProb = americanToImpliedProbability(under.price);
        if (overProb === null || underProb === null) continue;
        const combinedProbability = overProb + underProb;
        if (combinedProbability < 1) {
          arbitrageCandidates.push({
            key, league: over.league, matchup: over.matchup,
            market: over.marketDescription, subject: over.subject, line: over.line,
            over, under, combinedProbability,
            theoreticalHold: 1 - combinedProbability,
            overDecimal: americanToDecimal(over.price),
            underDecimal: americanToDecimal(under.price)
          });
        }
      }
    }
  }

  const lineMismatches = [];
  for (const [key, group] of byMarketSide) {
    const fanduel = group.filter(row => row.bookmaker === "fanduel");
    const draftkings = group.filter(row => row.bookmaker === "draftkings");
    for (const fd of fanduel) {
      for (const dk of draftkings) {
        if (fd.line !== dk.line) {
          lineMismatches.push({
            key, league: fd.league, matchup: fd.matchup,
            market: fd.marketDescription, subject: fd.subject, side: fd.side,
            fanduelLine: fd.line, draftkingsLine: dk.line,
            difference: Math.abs(fd.line - dk.line),
            fanduel: fd, draftkings: dk
          });
        }
      }
    }
  }

  const staleLiveQuotes = (rows || []).flatMap(row => {
    if (!row.live || !row.providerUpdatedAt) return [];
    const updatedAt = Date.parse(row.providerUpdatedAt);
    if (!Number.isFinite(updatedAt)) return [];
    const ageSeconds = Math.max(0, Math.round((now - updatedAt) / 1000));
    return ageSeconds > 180 ? [{ ...row, ageSeconds, staleThresholdSeconds: 180 }] : [];
  }).sort((a, b) => b.ageSeconds - a.ageSeconds);

  priceDiscrepancies.sort((a, b) => b.priceDifference - a.priceDifference);
  arbitrageCandidates.sort((a, b) => b.theoreticalHold - a.theoreticalHold);
  lineMismatches.sort((a, b) => b.difference - a.difference);
  return {
    rowCount: (rows || []).length,
    priceDiscrepancies,
    arbitrageCandidates,
    lineMismatches,
    staleLiveQuotes
  };
}
