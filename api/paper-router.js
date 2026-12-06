import { evaluate, settle, status } from "../lib/paper-routes.js";

export default async function handler(req, res) {
  const action = String(req.query?.action || "").toLowerCase();
  if (action === "evaluate") return evaluate(req, res);
  if (action === "settle") return settle(req, res);
  if (action === "status") return status(req, res);
  return res.status(404).json({ error: "Unknown paper-betting action." });
}
