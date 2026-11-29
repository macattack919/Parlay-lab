import test from "node:test";
import assert from "node:assert/strict";
import { buildTeamTotalPrediction, buildThreeLegCandidates } from "../lib/team-total-model.js";

const home = { id: "1", name: "Home", pointsPerGame: 78, pointsAllowedPerGame: 68, gamesPlayed: 20, possessionsPerGame: 69 };
const away = { id: "2", name: "Away", pointsPerGame: 72, pointsAllowedPerGame: 74, gamesPlayed: 20, possessionsPerGame: 66 };

test("pregame model independently projects both teams and sums the game total", () => {
  const result = buildTeamTotalPrediction({ league: "ncaa", home, away });
  assert.equal(result.status, "PREGAME_PROJECTION");
  assert.ok(result.home.projectedFinal > 0);
  assert.ok(result.away.projectedFinal > 0);
  assert.equal(result.gameTotal, Math.round((result.home.projectedFinal + result.away.projectedFinal) * 10) / 10);
});

test("pregame model refuses to invent a projection without opponent defensive inputs", () => {
  const result = buildTeamTotalPrediction({ league: "ncaa", home, away: { ...away, pointsAllowedPerGame: null } });
  assert.equal(result.status, "INSUFFICIENT_TEAM_STATS");
  assert.equal(result.gameTotal, null);
});

test("live model reuses GFI team projections without deriving both teams from game total", () => {
  const result = buildTeamTotalPrediction({
    league: "ncaa", state: "in", home, away,
    liveProjection: { homeProjectedPoints: 81.5, awayProjectedPoints: 69.2, total: 150.7, method: "possessions_efficiency" }
  });
  assert.equal(result.home.projectedFinal, 81.5);
  assert.equal(result.away.projectedFinal, 69.2);
  assert.equal(result.gameTotal, 150.7);
});

test("market comparisons support Over and Under on team and game totals", () => {
  const result = buildTeamTotalPrediction({
    league: "ncaa", home, away,
    market: { home: 75.5, away: 74.5, game: 149.5 }
  });
  assert.equal(result.home.market.direction, "OVER");
  assert.equal(result.away.market.direction, "UNDER");
  assert.ok(["OVER", "UNDER", "EVEN"].includes(result.gameMarket.direction));
});

test("three-leg candidate matching supports either direction for all three market types", () => {
  const prediction = buildTeamTotalPrediction({ league: "ncaa", home, away });
  const legs = buildThreeLegCandidates(prediction, [
    { market: "TEAM_TOTAL", teamId: "1", side: "OVER", point: 75.5 },
    { market: "TEAM_TOTAL", teamId: "2", side: "UNDER", point: 74.5 },
    { market: "GAME_TOTAL", side: "UNDER", point: 155.5 }
  ]);
  assert.equal(legs.length, 3);
  assert.equal(legs[0].side, "OVER");
  assert.equal(legs[1].side, "UNDER");
  assert.equal(legs[2].side, "UNDER");
});
