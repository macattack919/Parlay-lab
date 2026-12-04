import { getResearchStats, getResearchStatus } from "../../lib/research-db.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  try {
    const [stats, status] = await Promise.all([getResearchStats(), getResearchStatus()]);
    res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res.status(200).json({ ok: true, stats, status, updated: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: "Could not load model research.", details: error.message });
  }
}
