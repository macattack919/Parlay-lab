import { timingSafeEqual } from "node:crypto";

const MIN_SECRET_LENGTH = 32;

export function authorizePaperEngine(req, res) {
  const secret = String(process.env.PAPER_ENGINE_SECRET || "");
  if (secret.length < MIN_SECRET_LENGTH) {
    res.setHeader("Cache-Control", "no-store");
    res.status(503).json({
      error: "Paper engine is disabled until PAPER_ENGINE_SECRET is configured with at least 32 characters."
    });
    return false;
  }

  const authorization = req.headers?.authorization || req.headers?.Authorization || "";
  const supplied = String(authorization).startsWith("Bearer ")
    ? String(authorization).slice(7)
    : "";
  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);

  const valid = suppliedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(suppliedBuffer, expectedBuffer);

  if (!valid) {
    res.setHeader("Cache-Control", "no-store");
    res.status(401).json({ error: "Unauthorized paper-engine request." });
    return false;
  }

  return true;
}
