import { capture, grade, marketCapture, marketStatus, stats } from "../lib/research-routes.js";
import { captureGameFlow, gameFlowStatus } from "../lib/game-flow-routes.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || "").toLowerCase();
  if (action === "capture") return capture(req, res);
  if (action === "grade") return grade(req, res);
  if (action === "market-capture") return marketCapture(req, res);
  if (action === "market-status") return marketStatus(req, res);
  if (action === "stats") return stats(req, res);
  if (action === "game-flow-capture") return captureGameFlow(req, res);
  if (action === "game-flow-status") return gameFlowStatus(req, res);
  return res.status(404).json({ error: "Unknown research action." });
}
