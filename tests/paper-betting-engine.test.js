import test from "node:test";
import assert from "node:assert/strict";
import { americanToImpliedProbability, evaluatePaperCandidates, gradePaperBet, normalCdf } from "../lib/paper-betting-engine.js";

test("American odds and normal CDF are sensible",()=>{
  assert.equal(americanToImpliedProbability(-110),110/210);
  assert.equal(americanToImpliedProbability(100),0.5);
  assert.ok(Math.abs(normalCdf(0)-0.5)<0.00001);
  assert.ok(normalCdf(-2)<0.03&&normalCdf(2)>0.97);
});
test("evaluator accepts only live main game totals with sufficient probability and edge",()=>{
  const game={id:"g1",league:"ncaa",state:"in",matchup:"Away at Home",period:2,clock:"5:00",
    home:{score:60},away:{score:55},projection:{total:130,currentTotal:115,method:"possessions_efficiency"}};
  const markets=[
    {eventId:"g1",live:true,marketType:"game_total",lineType:"main",side:"under",line:145.5,price:-110,bookmaker:"fanduel"},
    {eventId:"g1",live:true,marketType:"game_total",lineType:"alternate",side:"under",line:145.5,price:-110,bookmaker:"draftkings"},
    {eventId:"g1",live:true,marketType:"player_prop",lineType:"main",side:"under",line:10.5,price:-110,bookmaker:"fanduel"}
  ];
  const result=evaluatePaperCandidates({games:[game],markets});
  assert.equal(result.qualified.length,1);
  assert.equal(result.qualified[0].side,"under");
});
test("fallback projections are excluded by default",()=>{
  const game={id:"g2",league:"ncaa",state:"in",projection:{total:120,method:"score_pace_fallback"}};
  const result=evaluatePaperCandidates({games:[game],markets:[{eventId:"g2",live:true,marketType:"game_total",lineType:"main",side:"under",line:140.5,price:-110,bookmaker:"fanduel"}]});
  assert.equal(result.qualified.length,0);
});
test("settlement handles wins, losses, pushes and American prices",()=>{
  assert.deepEqual(gradePaperBet({side:"under",line:140.5,finalTotal:130,price:-110}),{result:"win",profitUnits:0.9091});
  assert.deepEqual(gradePaperBet({side:"over",line:140.5,finalTotal:130,price:100}),{result:"loss",profitUnits:-1});
  assert.deepEqual(gradePaperBet({side:"over",line:140.5,finalTotal:140.5,price:-110}),{result:"push",profitUnits:0});
});