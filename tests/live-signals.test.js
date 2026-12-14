import test from "node:test";
import assert from "node:assert/strict";
import { evaluateLiveSignals, signalOverlapIds } from "../lib/live-signals.js";

const now = Date.parse("2026-11-25T15:00:00Z");
function game(overrides = {}) {
  return {
    id: "123", matchup: "Away at Home", period: 2, clock: "10:00",
    home: { score: 58 }, away: { score: 46 }, ...overrides
  };
}
function projection(overrides = {}) {
  return { elapsedMinutes: 30, remainingMinutes: 10, total: 145, ...overrides };
}

test("hides all full-game total signals when more than five minutes remain", () => {
  const signals = evaluateLiveSignals({
    game: game(), marketLine: 158.5, projection: projection(),
    marketUpdatedAt: new Date(now - 30_000).toISOString(), now
  });
  assert.deepEqual(signals, []);
});

test("shows only watch status from five minutes down to two", () => {
  const signals = evaluateLiveSignals({
    game: game(), marketLine: 158.5,
    projection: projection({ elapsedMinutes: 37, remainingMinutes: 3 }),
    marketUpdatedAt: new Date(now - 30_000).toISOString(), now
  });
  assert.ok(signals.some(signal => signal.id === "late_game_total" && signal.pick === "WATCH" && signal.actionable === false));
  assert.ok(signals.every(signal => signal.pick === "WATCH"));
});

test("issues directional total signal only in the final two minutes", () => {
  const signals = evaluateLiveSignals({
    game: game(), marketLine: 158.5,
    projection: projection({ elapsedMinutes: 38.5, remainingMinutes: 1.5 }),
    marketUpdatedAt: new Date(now - 30_000).toISOString(), now
  });
  assert.ok(signals.some(signal => signal.id === "late_game_total" && signal.pick === "UNDER" && signal.actionable === true));
});

test("rejects stale market snapshots", () => {
  const signals = evaluateLiveSignals({
    game: game(), marketLine: 159, projection: projection(),
    marketUpdatedAt: new Date(now - 7 * 60_000).toISOString(), now
  });
  assert.deepEqual(signals, []);
});

test("overlap identifiers are unique", () => {
  assert.deepEqual(signalOverlapIds([{id:"pace_5_5"},{id:"time_8_12"},{id:"pace_5_5"}]), ["pace_5_5","time_8_12"]);
});
