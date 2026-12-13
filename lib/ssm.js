function clockSeconds(clock) {
  const match = String(clock || "").trim().match(/^(\d+):(\d{1,2})$/);
  if (!match) return null;
  const minutes = Number(match[1]), seconds = Number(match[2]);
  return seconds <= 59 ? minutes * 60 + seconds : null;
}
function elapsedSeconds(period, clock) {
  const p = Number(period), remaining = clockSeconds(clock);
  if (!Number.isFinite(p) || p < 1 || remaining === null) return null;
  if (p <= 2) return (p - 1) * 1200 + (1200 - remaining);
  return 2400 + (p - 3) * 300 + (300 - remaining);
}
const finite = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const round = value => value === null ? null : Math.round(value * 100) / 100;

/** Simultaneous Scoring Maximum: current-game play-by-play only. */
export function evaluateSSM({
  plays = [], homeTeamId, awayTeamId, homeScore, awayScore,
  period, clock, remainingMinutes
} = {}) {
  const elapsed = elapsedSeconds(period, clock);
  const remaining = finite(remainingMinutes);
  const home = finite(homeScore), away = finite(awayScore);
  if (elapsed === null || elapsed < 360 || remaining === null || remaining <= 0 ||
      home === null || away === null || homeTeamId == null || awayTeamId == null) {
    return { detected: false, status: "INSUFFICIENT_DATA", reason: "Need six minutes of current-game play-by-play and a valid clock." };
  }
  const events = (Array.isArray(plays) ? plays : []).map(play => ({
    teamId: play?.teamId == null ? null : String(play.teamId),
    elapsed: elapsedSeconds(play?.period, play?.clock),
    points: finite(play?.points)
  })).filter(play => play.teamId !== null && play.elapsed !== null &&
    play.elapsed <= elapsed && play.elapsed > 0 && play.points !== null && play.points > 0);

  const rateFor = teamId => {
    const teamEvents = events.filter(play => play.teamId === String(teamId));
    const recentPoints = teamEvents.filter(play => play.elapsed > elapsed - 180)
      .reduce((sum, play) => sum + play.points, 0);
    const priorEvents = teamEvents.filter(play => play.elapsed <= elapsed - 180);
    const priorPoints = priorEvents.reduce((sum, play) => sum + play.points, 0);
    const priorMinutes = Math.max(0, (elapsed - 180) / 60);
    const recentRate = recentPoints / 3;
    const priorRate = priorMinutes > 0 ? priorPoints / priorMinutes : 0;
    let priorPeakRate = 0;
    for (let end = 180; end <= elapsed - 180; end += 60) {
      const windowPoints = teamEvents.filter(play => play.elapsed > end - 180 && play.elapsed <= end)
        .reduce((sum, play) => sum + play.points, 0);
      priorPeakRate = Math.max(priorPeakRate, windowPoints / 3);
    }
    const increase = recentRate - priorRate;
    const peak = recentPoints >= 3 && recentRate >= priorPeakRate + 0.25 && increase >= 0.5;
    return { recentPoints, priorPoints, recentRate: round(recentRate), priorRate: round(priorRate), priorPeakRate: round(priorPeakRate), increase: round(increase), peak };
  };
  const homeRate = rateFor(homeTeamId), awayRate = rateFor(awayTeamId);
  const detected = homeRate.peak && awayRate.peak;
  if (!detected) return {
    detected: false, status: "NO_SIMULTANEOUS_PEAK", windowMinutes: 3,
    home: homeRate, away: awayRate, elapsedMinutes: round(elapsed / 60), remainingMinutes: round(remaining)
  };

  const currentTotal = home + away;
  const peakRate = homeRate.recentRate + awayRate.recentRate;
  const regressedRate =
    (homeRate.recentRate * 0.35 + homeRate.priorRate * 0.65) +
    (awayRate.recentRate * 0.35 + awayRate.priorRate * 0.65);
  const peakProjection = currentTotal + peakRate * remaining;
  const regressionProjection = currentTotal + regressedRate * remaining;
  const regressionGap = peakProjection - regressionProjection;
  return {
    detected: true, status: regressionGap >= 3 ? "UNDER_WATCH" : "DETECTED",
    windowMinutes: 3, currentTotal, home: homeRate, away: awayRate,
    combinedRecentPointsPerMinute: round(peakRate),
    combinedPriorPointsPerMinute: round(homeRate.priorRate + awayRate.priorRate),
    peakProjection: round(peakProjection), regressionProjection: round(regressionProjection),
    regressionGap: round(regressionGap), elapsedMinutes: round(elapsed / 60),
    remainingMinutes: round(remaining),
    method: "Current-game only: latest 3-minute scoring maximum blended 35% with the earlier-game average at 65%."
  };
}
