import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePaperCandidates } from "../lib/paper-betting-engine.js";

test("paper evaluator rejects pregame odds even when the game is live", () => {
  const game = {
    id: "pregame-odds", league: "ncaa", state: "in",
    projection: { total: 130, currentTotal: 110, method: "possessions_efficiency" }
  };
  const result = evaluatePaperCandidates({
    games: [game],
    markets: [{
      eventId: "pregame-odds", live: false, marketType: "game_total",
      lineType: "main", period: "full", side: "under", line: 145.5,
      price: -110, bookmaker: "fanduel"
    }]
  });
  assert.equal(result.evaluated, 0);
  assert.equal(result.qualified.length, 0);
});
