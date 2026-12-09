import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTeamBox, summarizePlayFlow, buildGameFlowSnapshot } from "../lib/game-flow-metrics.js";

test("normalizes box score splits and derives possession and shooting metrics", () => {
  const box = normalizeTeamBox({
    fieldGoals: "25-52", threePointFieldGoals: "8-21", freeThrows: "12-16",
    offensiveRebounds: "9", turnovers: "11", totalRebounds: "34"
  }, 70);
  assert.equal(box.fieldGoalAttempts, 52);
  assert.equal(box.threePointAttemptRate, 100 * 21 / 52);
  assert.ok(box.estimatedPossessions > 0);
  assert.equal(box.score, 70);
});

test("summarizes scoring runs, recent points and period events", () => {
  const plays = [
    { period: 2, clock: "08:00", teamId: "H", scoringPlay: true, points: 2, type: "Layup" },
    { period: 2, clock: "07:30", teamId: "H", scoringPlay: true, points: 3, type: "Three Point Jumper" },
    { period: 2, clock: "07:00", teamId: "A", scoringPlay: true, points: 2, type: "Layup" },
    { period: 2, clock: "06:00", teamId: "H", scoringPlay: false, points: 0, type: "Turnover" }
  ];
  const flow = summarizePlayFlow({ plays, homeTeamId: "H", awayTeamId: "A", period: 2, clock: "06:00" });
  assert.equal(flow.homeLastFivePoints, 5);
  assert.equal(flow.awayLastFivePoints, 2);
  assert.equal(flow.periodTurnovers, 1);
  assert.equal(flow.currentScoringRunTeamId, "A");
  assert.equal(flow.currentScoringRunPoints, 2);
});

test("builds pace and efficiency only when possession inputs are available", () => {
  const game = {
    period: 2, clock: "20:00",
    home: { score: 40, stats: { fieldGoals: "15-30", threePointFieldGoals: "5-12", freeThrows: "5-8", offensiveRebounds: "4", turnovers: "6" } },
    away: { score: 35, stats: { fieldGoals: "13-29", threePointFieldGoals: "4-11", freeThrows: "5-7", offensiveRebounds: "3", turnovers: "7" } },
    context: { remainingMinutes: 20 }
  };
  const flow = buildGameFlowSnapshot(game);
  assert.ok(flow.estimatedPossessions > 0);
  assert.ok(flow.estimatedPacePer40 > 0);
  assert.ok(flow.combinedPointsPerPossession > 0);
});

test("uses overtime elapsed time when calculating pace per 40", () => {
  const game = {
    period: 3, clock: "04:00",
    home: { score: 44, stats: { fieldGoals: "16-32", threePointFieldGoals: "5-13", freeThrows: "7-9", offensiveRebounds: "4", turnovers: "5" } },
    away: { score: 42, stats: { fieldGoals: "15-31", threePointFieldGoals: "4-12", freeThrows: "8-10", offensiveRebounds: "3", turnovers: "6" } },
    context: { remainingMinutes: 4 }
  };
  const flow = buildGameFlowSnapshot(game);
  assert.equal(flow.elapsedMinutes, 41);
  assert.ok(flow.estimatedPacePer40 > 0);
});
