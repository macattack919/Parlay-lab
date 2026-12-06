import { getMarketResearchStatus } from "../../lib/market-research-db.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  try {
    const status = await getMarketResearchStatus();
    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({ ok: true, status, updated: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: "Could not load market research status.", details: error.message });
  }
}
