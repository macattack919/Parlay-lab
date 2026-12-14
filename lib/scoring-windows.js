function clockSeconds(clock) {
  const match = String(clock || "").trim().match(/^(\d+):(\d{1,2})$/);
  if (!match) return null;
  const minutes = Number(match[1]), seconds = Number(match[2]);
  return seconds <= 59 ? minutes * 60 + seconds : null;
}
function elapsedSeconds(period, clock) {
  const p = Number(period), left = clockSeconds(clock);
  if (!Number.isFinite(p) || p < 1 || left === null) return null;
  if (p <= 2) return (p - 1) * 1200 + (1200 - left);
  return 2400 + (p - 3) * 300 + (300 - left);
}
const numeric = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

/** Rolling current-game scoring totals from live NCAA play-by-play. */
export function buildScoringWindows({ plays = [], period, clock, homeTeamId, awayTeamId } = {}) {
  const now = elapsedSeconds(period, clock);
  if (now === null || homeTeamId == null || awayTeamId == null) return null;
  const mapped = (Array.isArray(plays) ? plays : []).map(play => ({
    elapsed: elapsedSeconds(play?.period, play?.clock),
    teamId: play?.teamId == null ? null : String(play.teamId),
    points: numeric(play?.points),
    scoringPlay: play?.scoringPlay === true
  })).filter(play => play.elapsed !== null && play.elapsed <= now && play.elapsed > 0 &&
    play.teamId !== null && play.points !== null && play.points > 0 && play.scoringPlay);
  const window = minutes => {
    const start = now - minutes * 60;
    const recent = mapped.filter(play => play.elapsed > start);
    const home = recent.filter(play => play.teamId === String(homeTeamId)).reduce((sum, play) => sum + play.points, 0);
    const away = recent.filter(play => play.teamId === String(awayTeamId)).reduce((sum, play) => sum + play.points, 0);
    return { minutes, home, away, total: home + away };
  };
  return { fiveMinutes: window(5), threeMinutes: window(3) };
}
