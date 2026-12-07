import test from "node:test";
import assert from "node:assert/strict";
import {
  americanToImpliedProbability,
  normalizeOddsEvents,
  compareMarketRows
} from "../lib/market-intelligence.js";

test("American odds convert to implied probability", () => {
  assert.equal(americanToImpliedProbability(-110), 110 / 210);
  assert.equal(americanToImpliedProbability(100), 0.5);
  assert.equal(americanToImpliedProbability(0), null);
});

test("normalizer retains FanDuel and DraftKings game and player markets only", () => {
  const rows = normalizeOddsEvents([{
    id: "game-1", home_team: "Home", away_team: "Away", live: true,
    bookmakers: [
      { key: "fanduel", markets: [
        { key: "totals", outcomes: [{ name: "Over", point: 145.5, price: -110 }, { name: "Under", point: 145.5, price: -110 }] },
        { key: "player_points", outcomes: [
          { name: "Over", description: "Player A", player_id: "nba:1", point: 19.5, price: -105 },
          { name: "Under", description: "Player A", player_id: "nba:1", point: 19.5, price: -115 }
        ]}
      ]},
      { key: "draftkings", markets: [
        { key: "totals", outcomes: [{ name: "Over", point: 145.5, price: -105 }] },
        { key: "player_points", outcomes: [
          { name: "Over", description: "Player A", player_id: "nba:1", point: 19.5, price: 105 },
          { name: "Under", description: "Player A", player_id: "nba:1", point: 19.5, price: -125 }
        ]}
      ]},
      { key: "bovada", markets: [
        { key: "totals", outcomes: [{ name: "Over", point: 145.5, price: -100 }] }
      ]}
    ]
  }], "nba");
  assert.equal(rows.length, 7);
  assert.ok(rows.every(row => ["fanduel", "draftkings"].includes(row.bookmaker)));
  const player = rows.find(row => row.marketKey === "player_points");
  assert.equal(player.playerId, "nba:1");
  assert.equal(player.subject, "Player A");
});

test("comparison identifies price discrepancies and only exact-line arbitrage", () => {
  const rows = normalizeOddsEvents([{
    id: "game-2", home_team: "Home", away_team: "Away",
    bookmakers: [
      { key: "fanduel", markets: [{ key: "totals", outcomes: [
        { name: "Over", point: 150.5, price: 140 },
        { name: "Under", point: 150.5, price: 130 }
      ]}]},
      { key: "draftkings", markets: [{ key: "totals", outcomes: [
        { name: "Over", point: 150.5, price: 125 },
        { name: "Under", point: 150.5, price: 115 }
      ]}]}
    ]
  }], "nba");
  const result = compareMarketRows(rows);
  assert.ok(result.priceDiscrepancies.length >= 2);
  assert.equal(result.arbitrageCandidates.length, 2);
  assert.equal(result.lineMismatches.length, 0);
});

test("different player thresholds are not labeled an arbitrage", () => {
  const rows = normalizeOddsEvents([{
    id: "game-3", home_team: "Home", away_team: "Away",
    bookmakers: [
      { key: "fanduel", markets: [{ key: "player_rebounds", outcomes: [
        { name: "Over", description: "Player B", player_id: "nba:2", point: 7.5, price: 110 }
      ]}]},
      { key: "draftkings", markets: [{ key: "player_rebounds", outcomes: [
        { name: "Under", description: "Player B", player_id: "nba:2", point: 8.5, price: 110 }
      ]}]}
    ]
  }], "nba");
  const result = compareMarketRows(rows);
  assert.equal(result.arbitrageCandidates.length, 0);
});

test("stale live quote requires a provider timestamp older than three minutes", () => {
  const now = Date.parse("2026-12-05T20:00:00Z");
  const rows = normalizeOddsEvents([{
    id: "game-4", home_team: "Home", away_team: "Away", live: true,
    bookmakers: [{
      key: "fanduel",
      markets: [{
        key: "totals",
        last_update: "2026-12-05T19:55:00Z",
        outcomes: [{ name: "Over", point: 149.5, price: -110 }]
      }]
    }]
  }], "nba");
  const result = compareMarketRows(rows, now);
  assert.equal(result.staleLiveQuotes.length, 1);
  assert.equal(result.staleLiveQuotes[0].ageSeconds, 300);
});
