import { normalizeOddsEvents, compareMarketRows, NBA_MARKETS } from "../lib/market-intelligence.js";

const BOOKMAKERS = "fanduel,draftkings";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const league = String(req.query?.league || "nba").toLowerCase();
  if (!["nba", "ncaa"].includes(league)) {
    return res.status(400).json({ error: "league must be nba or ncaa." });
  }
  const apiKey = process.env.PROPLINE_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "PropLine is not configured. Add PROPLINE_API_KEY in Vercel Environment Variables." });

  try {
    const sportKey = league === "nba" ? "basketball_nba" : "basketball_ncaab";
    const markets = league === "nba" ? NBA_MARKETS.join(",") : "totals";
    const url = new URL(`https://api.prop-line.com/v1/sports/${sportKey}/odds`);
    url.searchParams.set("markets", markets);
    url.searchParams.set("bookmakers", BOOKMAKERS);
    url.searchParams.set("includeLinks", "true");

    const response = await fetch(url, {
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      cache: "no-store"
    });
    const body = await response.json().catch(() => ({}));
    const quota = {
      dailyLimit: response.headers.get("X-Daily-Limit"),
      dailyRemaining: response.headers.get("X-Daily-Remaining"),
      dailyUsed: response.headers.get("X-Daily-Used"),
      rateLimitRemaining: response.headers.get("RateLimit-Remaining")
    };
    if (!response.ok) {
      return res.status(response.status).json({
        error: body?.error || body?.message || `PropLine returned HTTP ${response.status}`,
        details: body,
        quota
      });
    }

    const events = Array.isArray(body) ? body : (body.events || body.data || []);
    const rows = normalizeOddsEvents(events, league);
    const requestedMarkets = markets.split(",");
    const availability = events.flatMap(event => {
      const books = event.bookmakers || [];
      return ["fanduel", "draftkings"].flatMap(bookmaker => {
        const book = books.find(item => String(item.key || "").toLowerCase() === bookmaker);
        return requestedMarkets.map(marketKey => ({
          league,
          eventId: String(event.id),
          matchup: (event.away_team || event.awayTeam || "Away") + " at " + (event.home_team || event.homeTeam || "Home"),
          bookmaker,
          marketKey,
          bookmakerReturned: Boolean(book),
          marketReturned: book ? (book.markets || []).some(item => item.key === marketKey) : null
        }));
      });
    });
    const comparison = compareMarketRows(rows);
    const books = [...new Set(rows.map(row => row.bookmaker))];
    const marketCounts = rows.reduce((counts, row) => {
      counts[row.marketType] = (counts[row.marketType] || 0) + 1;
      return counts;
    }, {});

    res.setHeader("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Vercel-CDN-Cache-Control", "no-store");
    return res.status(200).json({
      source: "PropLine",
      league,
      sportKey,
      requestedMarkets,\n      availability,
      updated: new Date().toISOString(),
      eventCount: events.length,
      books,
      marketCounts,
      quota,
      ...comparison,
      rows
    });
  } catch (error) {
    return res.status(502).json({ error: "Market scan failed.", details: error.message });
  }
}
