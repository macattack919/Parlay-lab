const asNumber = value => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace(/[%$,]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
};

const keyOf = value => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function findStat(stats, aliases) {
  if (!stats || typeof stats !== "object") return null;
  const entries = Object.entries(stats);
  for (const alias of aliases) {
    const target = keyOf(alias);
    const match = entries.find(([key]) => keyOf(key) === target);
    if (match) {
      const value = asNumber(match[1]);
      if (value !== null) return value;
    }
  }
  return null;
}

function findSplit(stats, aliases) {
  if (!stats || typeof stats !== "object") return { made: null, attempts: null };
  for (const alias of aliases) {
    const target = keyOf(alias);
    const match = Object.entries(stats).find(([key]) => keyOf(key) === target);
    if (!match) continue;
    const text = String(match[1] ?? "");
    const split = text.match(/(\d+)\s*[-/]\s*(\d+)/);
    if (split) return { made: Number(split[1]), attempts: Number(split[2]) };
  }
  return { made: null, attempts: null };
}

export function normalizeTeamBox(stats = {}, score = null) {
  const fg = findSplit(stats, ["fieldGoals", "fieldGoal", "fg"]);
  const three = findSplit(stats, ["threePointFieldGoals", "threePointers", "3pt"]);
  const ft = findSplit(stats, ["freeThrows", "freeThrow", "ft"]);
  const fieldGoalsMade = findStat(stats, ["fieldGoalsMade", "fgm"]) ?? fg.made;
  const fieldGoalAttempts = findStat(stats, ["fieldGoalAttempts", "fga"]) ?? fg.attempts;
  const threePointFieldGoalsMade = findStat(stats, ["threePointFieldGoalsMade", "threePointersMade", "3pm"]) ?? three.made;
  const threePointFieldGoalAttempts = findStat(stats, ["threePointFieldGoalAttempts", "threePointersAttempted", "3pa"]) ?? three.attempts;
  const freeThrowsMade = findStat(stats, ["freeThrowsMade", "ftm"]) ?? ft.made;
  const freeThrowAttempts = findStat(stats, ["freeThrowAttempts", "fta"]) ?? ft.attempts;
  const box = {
    score: asNumber(score),
    fieldGoalsMade, fieldGoalAttempts, threePointFieldGoalsMade,
    threePointFieldGoalAttempts, freeThrowsMade, freeThrowAttempts,
    offensiveRebounds: findStat(stats, ["offensiveRebounds", "offensiveRebound", "oreb"]),
    defensiveRebounds: findStat(stats, ["defensiveRebounds", "defensiveRebound", "dreb"]),
    totalRebounds: findStat(stats, ["totalRebounds", "rebounds", "reb"]),
    turnovers: findStat(stats, ["turnovers", "turnover", "to"]),
    steals: findStat(stats, ["steals", "stl"]),
    assists: findStat(stats, ["assists", "ast"]),
    blocks: findStat(stats, ["blocks", "blk"]),
    personalFouls: findStat(stats, ["fouls", "personalFouls", "pf"]),
    pointsOffTurnovers: findStat(stats, ["pointsOffTurnovers"]),
    secondChancePoints: findStat(stats, ["secondChancePoints"]),
    fastBreakPoints: findStat(stats, ["fastBreakPoints"])
  };
  const shootingFields = [fieldGoalsMade, fieldGoalAttempts, threePointFieldGoalsMade, threePointFieldGoalAttempts, freeThrowsMade, freeThrowAttempts];
  box.shootingComplete = shootingFields.every(value => value !== null);
  box.estimatedPossessions = [fieldGoalAttempts, freeThrowAttempts, box.offensiveRebounds, box.turnovers].every(value => value !== null)
    ? Math.max(0, fieldGoalAttempts + 0.475 * freeThrowAttempts - box.offensiveRebounds + box.turnovers)
    : null;
  box.effectiveFieldGoalPct = fieldGoalAttempts > 0 && fieldGoalsMade !== null && threePointFieldGoalsMade !== null
    ? 100 * (fieldGoalsMade + 0.5 * threePointFieldGoalsMade) / fieldGoalAttempts : null;
  box.threePointAttemptRate = fieldGoalAttempts > 0 && threePointFieldGoalAttempts !== null
    ? 100 * threePointFieldGoalAttempts / fieldGoalAttempts : null;
  box.freeThrowRate = fieldGoalAttempts > 0 && freeThrowAttempts !== null
    ? freeThrowAttempts / fieldGoalAttempts : null;
  box.turnoverRate = box.estimatedPossessions > 0 && box.turnovers !== null
    ? box.turnovers / box.estimatedPossessions : null;
  box.pointsPerPossession = box.estimatedPossessions > 0 && box.score !== null
    ? box.score / box.estimatedPossessions : null;
  return box;
}

function clockSeconds(clock) {
  const match = String(clock || "").match(/^(\d+):(\d{1,2})$/);
  if (!match || Number(match[2]) > 59) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}


function ncaaElapsedMinutes(period, clock) {
  const p = Number(period);
  const seconds = clockSeconds(clock);
  if (!Number.isInteger(p) || p < 1 || seconds === null) return null;
  if (p <= 2) return (p - 1) * 20 + (20 - seconds / 60);
  return 40 + (p - 3) * 5 + (5 - seconds / 60);
}

function eventKind(play) {
  return String(play?.type || play?.typeText || play?.description || "").toLowerCase();
}

export function summarizePlayFlow({ plays = [], homeTeamId, awayTeamId, period = 1, clock = "" } = {}) {
  const currentPeriod = Number(period);
  const nowClock = clockSeconds(clock);
  const ordered = (Array.isArray(plays) ? plays : []).filter(play => Number(play.period) === currentPeriod);
  const scoreByTeam = new Map([[String(homeTeamId), 0], [String(awayTeamId), 0]]);
  const lastScoreClock = new Map();
  let currentRunTeam = null, currentRunPoints = 0, longestRun = 0;
  let homeLastFivePoints = 0, awayLastFivePoints = 0;
  let turnovers = 0, offensiveRebounds = 0, steals = 0, fouls = 0, threePointAttempts = 0;
  for (const play of ordered) {
    const teamId = play.teamId === null || play.teamId === undefined ? null : String(play.teamId);
    const kind = eventKind(play);
    if (/turnover/.test(kind)) turnovers++;
    if (/offensive rebound/.test(kind)) offensiveRebounds++;
    if (/steal/.test(kind)) steals++;
    if (/foul/.test(kind)) fouls++;
    if (/3-point|three.point|3pt/.test(kind)) threePointAttempts++;
    const points = asNumber(play.points) ?? 0;
    if (play.scoringPlay && points > 0 && teamId) {
      scoreByTeam.set(teamId, (scoreByTeam.get(teamId) || 0) + points);
      const playClock = clockSeconds(play.clock);
      if (playClock !== null) {
        lastScoreClock.set(teamId, playClock);
        if (nowClock !== null && playClock - nowClock <= 300 && playClock >= nowClock) {
          if (teamId === String(homeTeamId)) homeLastFivePoints += points;
          if (teamId === String(awayTeamId)) awayLastFivePoints += points;
        }
      }
      if (currentRunTeam === teamId) currentRunPoints += points;
      else { currentRunTeam = teamId; currentRunPoints = points; }
      longestRun = Math.max(longestRun, currentRunPoints);
    }
  }
  const drought = teamId => {
    const last = lastScoreClock.get(String(teamId));
    return last === undefined || nowClock === null ? null : Math.max(0, Math.round((last - nowClock) / 60 * 10) / 10);
  };
  return {
    currentPeriod: Number.isFinite(currentPeriod) ? currentPeriod : null,
    homeLastFivePoints, awayLastFivePoints,
    currentScoringRunTeamId: currentRunTeam,
    currentScoringRunPoints: currentRunPoints,
    longestUnansweredRunPoints: longestRun,
    homeScoringDroughtMinutes: drought(homeTeamId),
    awayScoringDroughtMinutes: drought(awayTeamId),
    periodTurnovers: turnovers, periodOffensiveRebounds: offensiveRebounds,
    periodSteals: steals, periodFouls: fouls, periodThreePointEvents: threePointAttempts,
    periodPointsByTeam: Object.fromEntries(scoreByTeam)
  };
}

export function buildGameFlowSnapshot(game) {
  const home = normalizeTeamBox(game?.home?.stats, game?.home?.score);
  const away = normalizeTeamBox(game?.away?.stats, game?.away?.score);
  const possessions = home.estimatedPossessions !== null && away.estimatedPossessions !== null
    ? (home.estimatedPossessions + away.estimatedPossessions) / 2 : null;
  const remainingMinutes = asNumber(game?.context?.remainingMinutes ?? game?.projection?.remainingMinutes);
  const elapsed = ncaaElapsedMinutes(game?.period, game?.clock);
  const totalScore = (home.score ?? 0) + (away.score ?? 0);
  return {
    home, away, estimatedPossessions: possessions,
    estimatedPacePer40: possessions !== null && elapsed > 0 ? possessions * 40 / elapsed : null,
    combinedPointsPerPossession: possessions > 0 ? totalScore / possessions : null,
    elapsedMinutes: elapsed, remainingMinutes,
    totalScore, scoreMargin: Math.abs((home.score ?? 0) - (away.score ?? 0))
  };
}
