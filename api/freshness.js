export default async function handler(req, res) {
  try {
    const response = await fetch("https://api.prop-line.com/v1/freshness", {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error || data?.message || `PropLine freshness returned HTTP ${response.status}`
      });
    }
    res.setHeader("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Vercel-CDN-Cache-Control", "no-store");
    return res.status(200).json(data);
  } catch (error) {
    return res.status(502).json({
      error: "Could not retrieve PropLine book freshness.",
      details: error.message
    });
  }
}
