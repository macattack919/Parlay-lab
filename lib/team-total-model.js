const LEAGUE_BASELINES = {
  nba: { pointsPerTeam: 114.3, possessionsPerTeam: 99.4 },
  ncaa: { pointsPerTeam: 73.6, possessionsPerTeam: 67.5 }
};

const finite = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
const number = value => finite(value) ? Number(value) : null;
const round1 = value => Math.round(value * 10) / 10;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function teamProjection(team, opponent, baseline, paceFactor) {
  const offense = number(team?.pointsPerGame);
  const opponentDefense = number(opponent?.pointsAllowedPerGame);
  const games = number(team?.gamesPlayed) ?? 0;
  if (offense === null || opponentDefense === null) return null;

  const matchupEstimate = (offense + opponentDefense) / 2;
  // Early-season team samples are regressed toward the league baseline.
  const reliability = clamp(games / (games + 8), 0.35, 0.88);
  const regressed = matchupEstimate * reliability + baseline.pointsPerTeam * (1 - reliability);
  return {
    points: round1(regressed * paceFactor),
    offensePointsPerGame: offense,
    opponentPointsAllowedPerGame: opponentDefense,
    gamesPlayed: games,
    reliability: round1(reliability),
    paceFactor: round1(paceFactor)
  };
}

function paceAdjustment(home, away, baseline) {
  const homePace = number(home?.possessionsPerGame);
  const awayPace = number(away?.possessionsPerGame);
  if (homePace === null || awayPace === null || baseline.possessionsPerTeam <= 0) return 1;
  return clamp(((homePace + awayPace) / 2) / baseline.possessionsPerTeam, 0.92, 1.08);
}

function marketComparison(projection, line) {
  if (!projection || !finite(line)) return null;
  const edge = round1(projection - Number(line));
  return {
    line: Number(line),
    edge,
    direction: edge > 0 ? "OVER" : edge < 0 ? "UNDER" : "EVEN"
  };
}

/**
 * Shared team-total prediction contract for pregame and live games.
 * Pregame inputs are season-to-date team PPG, opponent PPG allowed, games played,
 * and (when available) possessions per game. Live inputs reuse GFI's independently
 * projected home and away final scores.
 */
export function buildTeamTotalPrediction({
  league = "ncaa",
  state = "pregame",
  home,
  away,
  liveProjection = null,
  market = {}
}) {
  const baseline = LEAGUE_BASELINES[league] || LEAGUE_BASELINES.ncaa;

  if (state === "in") {
    const homePoints = number(liveProjection?.homeProjectedPoints);
    const awayPoints = number(liveProjection?.awayProjectedPoints);
    if (homePoints === null || awayPoints === null) {
      return {
        state, league, status: "WAITING_FOR_LIVE_MODEL",
        home: null, away: null, gameTotal: null,
        note: "Waiting for GFI's independent team projections."
      };
    }
    return {
      state, league, status: "LIVE_PROJECTION",
      home: { teamId: home?.id ?? null, name: home?.name ?? "Home", currentScore: number(home?.score), projectedFinal: round1(homePoints), market: marketComparison(homePoints, market.home) },
      away: { teamId: away?.id ?? null, name: away?.name ?? "Away", currentScore: number(away?.score), projectedFinal: round1(awayPoints), market: marketComparison(awayPoints, market.away) },
      gameTotal: round1(homePoints + awayPoints),
      gameMarket: marketComparison(homePoints + awayPoints, market.game),
      source: "GFI live possession-and-efficiency model",
      method: liveProjection.method ?? "GFI",
      sample: liveProjection.sample ?? "UNKNOWN",
      remainingMinutes: number(liveProjection.remainingMinutes),
      projectedRemainingPossessions: number(liveProjection.projectedRemainingPossessions),
      note: "Home and away scoring are projected independently; combined total is their sum."
    };
  }

  const paceFactor = paceAdjustment(home, away, baseline);
  const homeResult = teamProjection(home, away, baseline, paceFactor);
  const awayResult = teamProjection(away, home, baseline, paceFactor);
  if (!homeResult || !awayResult) {
    return {
      state: "pregame", league, status: "INSUFFICIENT_TEAM_STATS",
      home: null, away: null, gameTotal: null,
      missing: {
        homeOffense: !finite(home?.pointsPerGame),
        homeDefense: !finite(away?.pointsAllowedPerGame),
        awayOffense: !finite(away?.pointsPerGame),
        awayDefense: !finite(home?.pointsAllowedPerGame)
      },
      note: "Pregame predictions require each team's points per game and points allowed per game."
    };
  }

  const homePoints = homeResult.points;
  const awayPoints = awayResult.points;
  return {
    state: "pregame", league, status: "PREGAME_PROJECTION",
    home: { teamId: home?.id ?? null, name: home?.name ?? "Home", projectedFinal: homePoints, components: homeResult, market: marketComparison(homePoints, market.home) },
    away: { teamId: away?.id ?? null, name: away?.name ?? "Away", projectedFinal: awayPoints, components: awayResult, market: marketComparison(awayPoints, market.away) },
    gameTotal: round1(homePoints + awayPoints),
    gameMarket: marketComparison(homePoints + awayPoints, market.game),
    source: "Team offense + opponent defense + pace adjustment",
    paceFactor: round1(paceFactor),
    note: "Pregame baseline is a transparent matchup estimate, not yet a calibrated probability model."
  };
}

export function buildThreeLegCandidates(prediction, marketLegs = []) {
  if (!prediction || !["PREGAME_PROJECTION", "LIVE_PROJECTION"].includes(prediction.status)) return [];
  const projections = [
    { market: "TEAM_TOTAL", team: prediction.home?.name, projection: prediction.home?.projectedFinal, teamId: prediction.home?.teamId },
    { market: "TEAM_TOTAL", team: prediction.away?.name, projection: prediction.away?.projectedFinal, teamId: prediction.away?.teamId },
    { market: "GAME_TOTAL", team: null, projection: prediction.gameTotal, teamId: null }
  ];
  return marketLegs.flatMap(leg => {
    const match = projections.find(item =>
      item.market === leg.market &&
      (item.market === "GAME_TOTAL" || String(item.teamId) === String(leg.teamId))
    );
    if (!match || !finite(match.projection) || !finite(leg.point)) return [];
    const edge = round1(match.projection - Number(leg.point));
    const side = String(leg.side || "").toUpperCase();
    if (side !== "OVER" && side !== "UNDER") return [];
    return [{
      ...leg,
      projection: match.projection,
      edge,
      modelDirection: edge > 0 ? "OVER" : edge < 0 ? "UNDER" : "EVEN",
      agreesWithModel: (side === "OVER" && edge > 0) || (side === "UNDER" && edge < 0)
    }];
  });
}
