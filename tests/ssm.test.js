import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSSM } from "../lib/ssm.js";
import { evaluateLiveSignals } from "../lib/live-signals.js";

function makePlays({homeRecent=12,awayRecent=12,homePrior=3,awayPrior=3}={}) {
  const plays=[];
  const add=(teamId,clock,points)=>plays.push({teamId,period:1,clock,points});
  const distribute=(teamId,total,minute)=>{
    let left=total;
    while(left>=3){add(teamId,minute+":00",3);left-=3;}
    if(left>0)add(teamId,minute+":30",left);
  };
  distribute("H",homePrior,17); distribute("A",awayPrior,17);
  distribute("H",homeRecent,14); distribute("A",awayRecent,14);
  return plays;
}
test("detects simultaneous current-game scoring peaks",()=>{
  const result=evaluateSSM({plays:makePlays(),homeTeamId:"H",awayTeamId:"A",homeScore:30,awayScore:30,period:1,clock:"14:00",remainingMinutes:34});
  assert.equal(result.detected,true);
  assert.equal(result.status,"UNDER_WATCH");
  assert.ok(result.home.recentRate>result.home.priorRate);
  assert.ok(result.away.recentRate>result.away.priorRate);
});
test("does not trigger when only one team has a scoring peak",()=>{
  const result=evaluateSSM({plays:makePlays({awayRecent:3}),homeTeamId:"H",awayTeamId:"A",homeScore:30,awayScore:30,period:1,clock:"17:00",remainingMinutes:23});
  assert.equal(result.detected,false);
});
test("requires six minutes of current-game history",()=>{
  const result=evaluateSSM({plays:makePlays(),homeTeamId:"H",awayTeamId:"A",homeScore:30,awayScore:30,period:1,clock:"16:00",remainingMinutes:24});
  assert.equal(result.detected,false);
});


function signalFixture({regressionGap=8,regressionProjection=150,marketLine=156,remainingMinutes=1.5}={}) {
  const now=Date.parse("2026-12-13T20:00:00Z");
  const game={
    id:"ssm-game",matchup:"Away at Home",period:2,clock:"10:00",
    home:{score:58},away:{score:46},
    context:{ssm:{
      detected:true,home:{recentRate:4,priorRate:1},away:{recentRate:4,priorRate:1},
      peakProjection:170,regressionProjection,regressionGap
    }}
  };
  return evaluateLiveSignals({
    game,marketLine,projection:{elapsedMinutes:40-remainingMinutes,remainingMinutes,total:145},
    marketUpdatedAt:new Date(now-30000).toISOString(),now
  }).find(item=>item.id==="ssm");
}
test("SSM distinguishes detected, under-watch and actionable under states",()=>{
  assert.equal(signalFixture({regressionGap:2}).label,"SSM DETECTED");
  assert.equal(signalFixture({regressionGap:8,marketLine:152}).label,"SSM UNDER WATCH");
  const signal=signalFixture({regressionGap:8,marketLine:156});
  assert.equal(signal.label,"SSM UNDER SIGNAL");
  assert.equal(signal.pick,"UNDER");
  assert.equal(signal.regressionEdge,6);
});

test("hides total signals until five minutes remain",()=>{
  assert.equal(signalFixture({remainingMinutes:5.1}),undefined);
});
test("shows watch-only signals from five minutes down to two",()=>{
  const signal=signalFixture({remainingMinutes:3});
  assert.equal(signal.pick,"WATCH");
  assert.equal(signal.actionable,false);
  assert.match(signal.label,/WATCH WINDOW/);
});
test("promotes qualifying signals only in the final two minutes",()=>{
  const signal=signalFixture({remainingMinutes:1.5});
  assert.equal(signal.pick,"UNDER");
  assert.equal(signal.actionable,true);
});
