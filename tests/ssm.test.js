import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSSM } from "../lib/ssm.js";

function makePlays({homeRecent=12,awayRecent=12,homePrior=3,awayPrior=3}={}) {
  const plays=[];
  const add=(teamId,clock,points)=>plays.push({teamId,period:1,clock,points});
  const distribute=(teamId,total,minute)=>{
    let left=total;
    while(left>=3){add(teamId,minute+":00",3);left-=3;}
    if(left>0)add(teamId,minute+":30",left);
  };
  distribute("H",homePrior,14); distribute("A",awayPrior,14);
  distribute("H",homeRecent,17); distribute("A",awayRecent,17);
  return plays;
}
test("detects simultaneous current-game scoring peaks",()=>{
  const result=evaluateSSM({plays:makePlays(),homeTeamId:"H",awayTeamId:"A",homeScore:30,awayScore:30,period:1,clock:"17:00",remainingMinutes:23});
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
