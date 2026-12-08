import test from "node:test";
import assert from "node:assert/strict";
import { americanToImpliedProbability, evaluatePaperCandidates, gradePaperBet, normalCdf } from "../lib/paper-betting-engine.js";
test("American odds and normal CDF are sensible",()=>{
  assert.equal(americanToImpliedProbability(-110),110/210); assert.equal(americanToImpliedProbability(100),0.5);
  assert.ok(Math.abs(normalCdf(0)-0.5)<0.00001); assert.ok(normalCdf(-2)<0.03&&normalCdf(2)>0.97);
});
test("evaluator accepts NCAA live full-game main totals with sufficient probability and edge",()=>{
  const game={id:"g1",league:"ncaa",state:"in",matchup:"Away at Home",period:2,clock:"5:00",home:{score:60},away:{score:55},
    projection:{total:130,currentTotal:115,method:"possessions_efficiency"}};
  const markets=[
    {eventId:"g1",league:"ncaa",live:true,marketType:"game_total",lineType:"main",period:"full",side:"under",line:145.5,price:-110,bookmaker:"fanduel"},
    {eventId:"g1",league:"ncaa",live:true,marketType:"game_total",lineType:"alternate",period:"full",side:"under",line:145.5,price:-110,bookmaker:"draftkings"},
    {eventId:"g1",league:"ncaa",live:true,marketType:"player_prop",lineType:"main",period:"full",side:"under",line:10.5,price:-110,bookmaker:"fanduel"}
  ];
  const result=evaluatePaperCandidates({games:[game],markets});
  assert.equal(result.league,"ncaa"); assert.equal(result.qualified.length,1);
  assert.equal(result.qualified[0].side,"under"); assert.equal(result.qualified[0].marketPeriod,"full");
});
test("NCAA evaluator rejects NBA games even when their projection qualifies",()=>{
  const game={id:"nba1",league:"nba",state:"in",projection:{total:100,currentTotal:90,method:"possessions_efficiency"}};
  const result=evaluatePaperCandidates({games:[game],markets:[{eventId:"nba1",league:"nba",live:true,marketType:"game_total",lineType:"main",period:"full",side:"under",line:130.5,price:-110,bookmaker:"fanduel"}]});
  assert.equal(result.evaluated,0); assert.equal(result.qualified.length,0);
});
test("NCAA evaluator rejects first-half and alternate totals until separately validated",()=>{
  const game={id:"g2",league:"ncaa",state:"in",projection:{total:120,method:"possessions_efficiency"}};
  const markets=[
    {eventId:"g2",live:true,marketType:"game_total",lineType:"main",period:"1h",side:"under",line:70.5,price:-110,bookmaker:"fanduel"},
    {eventId:"g2",live:true,marketType:"game_total",lineType:"alternate",period:"full",side:"under",line:140.5,price:-110,bookmaker:"draftkings"}
  ];
  const result=evaluatePaperCandidates({games:[game],markets});
  assert.equal(result.evaluated,0); assert.equal(result.qualified.length,0);
});
test("fallback projections are excluded by default",()=>{
  const game={id:"g3",league:"ncaa",state:"in",projection:{total:120,method:"score_pace_fallback"}};
  const result=evaluatePaperCandidates({games:[game],markets:[{eventId:"g3",live:true,marketType:"game_total",lineType:"main",period:"full",side:"under",line:140.5,price:-110,bookmaker:"fanduel"}]});
  assert.equal(result.qualified.length,0);
});
test("settlement handles wins, losses, pushes and American prices",()=>{
  assert.deepEqual(gradePaperBet({side:"under",line:140.5,finalTotal:130,price:-110}),{result:"win",profitUnits:0.9091});
  assert.deepEqual(gradePaperBet({side:"over",line:140.5,finalTotal:130,price:100}),{result:"loss",profitUnits:-1});
  assert.deepEqual(gradePaperBet({side:"over",line:140.5,finalTotal:140.5,price:-110}),{result:"push",profitUnits:0});
});