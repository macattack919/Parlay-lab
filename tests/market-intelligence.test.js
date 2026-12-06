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

test("normalizer keeps FanDuel and DraftKings game and player markets", () => {
  const rows = normalizeOddsEvents([{
    id: "game-1", home_team: "Home", away_team: "Away", live: true,
    bookmakers: [
      { key: "fanduel", markets: [
        { key: "totals", outcomes: [{ name: "Over", point: 145.5, price: -110 }, { name: "Under", point: 145.5, price: -110 }] },
        { key: "player_points", outcomes: [{ name: "Over", description: "Player A", player_id: "nba:1", point: 19.5, price: -105 }] }
      ]},
      { key: "draftkings", markets: [
        { key: "totals", outcomes: [{ name: "Over", point: 145.5, price: -105 }] }
      ]},
      { key: "bovada", markets: [
        { key: "totals", outcomes: [{ name: "Over", point: 145.5, price: -100 }] }
      ]}
    ]
  }], "nba");
  assert.equal(rows.length, 4);
  assert.ok(rows.every(row => ["fanduel", "draftkings"].includes(row.bookmaker)));
  assert.equal(rows.find(row => row.marketKey === "player_points").playerId, "nba:1");
  assert.equal(rows[0].league, "nba");
});

test("comparison identifies price discrepancies, cross-book arbitrage and line mismatches", () => {
  const rows = [
    { league: "nba", eventId: "g1", marketKey: "totals", marketType: "game_total", period: "full", subjectKey: "", side: "over", line: 150.5, price: 110, bookmaker: "fanduel", matchup: "A at B", marketDescription: "Total" },
    { league: "nba", eventId: "g1", marketKey: "totals", marketType: "game_total", period: "full", subjectKey: "", side: "under", line: 150.5, price: -105, bookmaker: "draftkings", matchup: "A at B", marketDescription: "Total" },
    { league: "nba", eventId: "g1", marketKey: "totals", marketType: "game_total", period: "full", subjectKey: "", side: "over", line: 151.5, price: -110, bookmaker: "draftkings", matchup: "A at B", marketDescription: "Total" }
  ];
  const result = compareMarketRows(rows);
  assert.equal(result.arbitrageCandidates.length, 1);
  assert.equal(result.lineMismatches.length, 1);
  assert.ok(result.priceDiscrepancies.length >= 1);
});
