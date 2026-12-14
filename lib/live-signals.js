import { evaluateTripleDipperSignal } from "./total-model.js";

const finite = value => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const round2 = value => value === null ? null : Math.round(value * 100) / 100;

export function evaluateLiveSignals({ game, marketLine, projection, marketUpdatedAt, now = Date.now() }) {
  if (!game || !projection || !finite(marketLine)) return [];
  const period = finite(game.period);
  const home = finite(game.home?.score);
  const away = finite(game.away?.score);
  const currentTotal = home === null || away === null ? null : home + away;
  const elapsed = finite(projection.elapsedMinutes);
  const remaining = finite(projection.remainingMinutes);
  const projectedTotal = finite(projection.total);
  if (currentTotal === null || elapsed === null || remaining === null || remaining <= 0) return [];

  const updatedAt = marketUpdatedAt ? Date.parse(marketUpdatedAt) : NaN;
  const ageSeconds = Number.isFinite(updatedAt) ? Math.max(0, (now - updatedAt) / 1000) : null;
  const marketFresh = ageSeconds !== null && ageSeconds <= 360;
  if (!marketFresh) return [];

  const neededPpm = (Number(marketLine) - currentTotal) / remaining;
  const actualPpm = elapsed > 0 ? currentTotal / elapsed : null;
  const gapPpm = actualPpm === null ? null : neededPpm - actualPpm;
  const edge = projectedTotal === null ? null : projectedTotal - Number(marketLine);
  const direction = edge !== null && edge <= -5 ? "UNDER" : edge !== null && edge >= 5 ? "OVER" : null;
  const common = {
    gameId: String(game.id),
    matchup: game.matchup || "NCAA matchup",
    period,
    clock: game.clock || "",
    currentTotal,
    marketLine: Number(marketLine),
    marketAgeSeconds: Math.round(ageSeconds),
    elapsedMinutes: round2(elapsed),
    remainingMinutes: round2(remaining),
    neededPpm: round2(neededPpm),
    actualPpm: round2(actualPpm),
    gapPpm: round2(gapPpm),
    projectedTotal: round2(projectedTotal),
    modelEdge: round2(edge)
  };

  const signals = [];
  const ssm = game.context?.ssm;
  if (ssm?.detected) {
    const regressionEdge = round2(Number(marketLine) - Number(ssm.regressionProjection));
    const status = regressionEdge !== null && regressionEdge >= 5 && Number(ssm.regressionGap) >= 3
      ? "UNDER_SIGNAL"
      : Number(ssm.regressionGap) >= 3 ? "UNDER_WATCH" : "DETECTED";
    signals.push({
      id: "ssm",
      label: status === "UNDER_SIGNAL" ? "SSM UNDER SIGNAL" : status === "UNDER_WATCH" ? "SSM UNDER WATCH" : "SSM DETECTED",
      pick: status === "UNDER_SIGNAL" ? "UNDER" : "WATCH",
      ssmStatus: status,
      homeRecentPpm: ssm.home?.recentRate ?? null,
      homePriorPpm: ssm.home?.priorRate ?? null,
      homePriorMaxPpm: ssm.home?.priorPeakRate ?? null,
      awayRecentPpm: ssm.away?.recentRate ?? null,
      awayPriorPpm: ssm.away?.priorRate ?? null,
      awayPriorMaxPpm: ssm.away?.priorPeakRate ?? null,
      peakProjection: ssm.peakProjection ?? null,
      regressionProjection: ssm.regressionProjection ?? null,
      regressionGap: ssm.regressionGap ?? null,
      regressionEdge,
      ...common
    });
  }

  // These two performance segments include both sides in TTLU's published aggregate.
  // Preserve direction; only a clear model direction is eligible for an actionable alert.
  if (neededPpm >= 5 && neededPpm < 5.5 && direction) {
    signals.push({ id: "pace_5_5", label: "5.0–5.5 PPM pace window", pick: direction, ...common });
  }
  if (remaining >= 8 && remaining < 12 && direction) {
    signals.push({ id: "time_8_12", label: "8–12 minutes remaining", pick: direction, ...common });
  }

  // Reuse Parlay Lab's separately tested Triple Dipper evaluator so its
  // published thresholds remain consistent across the app and signal monitor.
  const triple = evaluateTripleDipperSignal({
    league: "ncaa",
    state: "in",
    period,
    regulationPeriods: 2,
    elapsedMinutes: elapsed,
    remainingMinutes: remaining,
    homeScore: home,
    awayScore: away,
    liveLine: Number(marketLine)
  });
  if (triple.status === "TRIPLE_DIPPER_UNDER") {
    signals.push({
      id: "triple_dipper",
      label: "TTLU Triple Dipper",
      pick: "UNDER",
      scoreMargin: triple.scoreMargin ?? Math.abs(home - away),
      ...common
    });
  }
  // The user wants no full-game total signals displayed before the final
  // five minutes. During 5:00–2:01, show a neutral watch-only observation.
  // Directional UNDER/OVER calls are reserved for the final two minutes.
  if (remaining > 5) return [];
  if (remaining > 2) {
    const watchSignals = signals.map(signal => ({
      ...signal,
      label: "WATCH WINDOW · " + signal.label,
      pick: "WATCH",
      actionable: false
    }));
    if (direction) watchSignals.unshift({
      id: "late_game_total",
      label: "LATE-GAME TOTAL · WATCH",
      pick: "WATCH",
      actionable: false,
      ...common
    });
    return watchSignals;
  }
  const finalSignals = signals.map(signal => ({ ...signal, actionable: true }));
  if (direction) finalSignals.unshift({
    id: "late_game_total",
    label: "LATE-GAME " + direction + " SIGNAL",
    pick: direction,
    actionable: true,
    ...common
  });
  return finalSignals;
}

export function signalOverlapIds(signals) {
  return [...new Set((signals || []).map(signal => signal.id))];
}
