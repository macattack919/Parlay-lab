import test from "node:test";
import assert from "node:assert/strict";
import { buildScoringWindows, buildScoringPaceTimeline } from "../lib/scoring-windows.js";

const play=(teamId,clock,points)=>({teamId,period:2,clock,points,scoringPlay:true});

test("calculates rolling five-minute and three-minute points from current-game scoring plays",()=>{
  const windows=buildScoringWindows({
    period:2,clock:"15:00",homeTeamId:"H",awayTeamId:"A",
    plays:[
      play("A","19:00",2), // inside the last five minutes
      play("A","18:00",3), // last five, outside last three
      play("H","17:00",2),
      play("A","16:00",2),
      play("H","15:30",3),
      play("H","15:10",2)
    ]
  });
  assert.deepEqual(windows.fiveMinutes,{minutes:5,home:7,away:7,total:14});
  assert.deepEqual(windows.threeMinutes,{minutes:3,home:7,away:2,total:9});
});

test("returns null when game clock or team IDs are unavailable",()=>{
  assert.equal(buildScoringWindows({period:0,clock:"",homeTeamId:"H",awayTeamId:"A"}),null);
});

test("builds a live rolling scoring pace timeline from this game's scoring plays",()=>{
  const timeline=buildScoringPaceTimeline({
    period:2,clock:"15:00",homeTeamId:"H",awayTeamId:"A",
    plays:[
      {teamId:"A",period:2,clock:"19:00",points:2,scoringPlay:true},
      {teamId:"H",period:2,clock:"18:00",points:3,scoringPlay:true},
      {teamId:"A",period:2,clock:"17:00",points:2,scoringPlay:true},
      {teamId:"H",period:2,clock:"15:30",points:2,scoringPlay:true},
      {teamId:"A",period:2,clock:"15:10",points:3,scoringPlay:true}
    ]
  });
  assert.ok(timeline.length>=2);
  assert.equal(timeline.at(-1).elapsedMinutes,25);
  assert.equal(timeline.at(-1).home,0.4);
  assert.equal(timeline.at(-1).away,1);
  assert.equal(timeline.at(-1).combined,1.4);
});
