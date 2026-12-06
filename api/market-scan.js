import { normalizeOddsEvents, compareMarketRows, NBA_MARKETS } from "../lib/market-intelligence.js";

const BOOKMAKERS = "fanduel,draftkings";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const apiKey = process.env.PROPLINE_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "PropLine is not configured. Add PROPLINE_API_KEY in Vercel Environment Variables." });

  try {
    const url = new URL("https://api.prop-line.com/v1/sports/basketball_nba/odds");
    url.searchParams.set("markets", NBA_MARKETS.join(","));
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
    const rows = normalizeOddsEvents(events, "nba");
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
      league: "nba",
      sportKey: "basketball_nba",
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
