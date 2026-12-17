function clockSeconds(clock) {
  const match = String(clock || "").trim().match(/^(\d+):(\d{1,2})$/);
  if (!match) return null;
  const minutes = Number(match[1]), seconds = Number(match[2]);
  return seconds <= 59 ? minutes * 60 + seconds : null;
}
function elapsedSeconds(period, clock) {
  const p = Number(period), left = clockSeconds(clock);
  if (!Number.isFinite(p) || p < 1 || left === null) return null;
  if (p <= 2) return (p - 1) * 1200 + (1200 - left);
  return 2400 + (p - 3) * 300 + (300 - left);
}
const numeric = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

/** Rolling current-game scoring totals from live NCAA play-by-play. */
export function buildScoringWindows({ plays = [], period, clock, homeTeamId, awayTeamId } = {}) {
  const now = elapsedSeconds(period, clock);
  if (now === null || homeTeamId == null || awayTeamId == null) return null;
  const mapped = (Array.isArray(plays) ? plays : []).map(play => ({
    elapsed: elapsedSeconds(play?.period, play?.clock),
    teamId: play?.teamId == null ? null : String(play.teamId),
    points: numeric(play?.points),
    scoringPlay: play?.scoringPlay === true
  })).filter(play => play.elapsed !== null && play.elapsed <= now && play.elapsed > 0 &&
    play.teamId !== null && play.points !== null && play.points > 0 && play.scoringPlay);
  const window = minutes => {
    const start = now - minutes * 60;
    const recent = mapped.filter(play => play.elapsed > start);
    const home = recent.filter(play => play.teamId === String(homeTeamId)).reduce((sum, play) => sum + play.points, 0);
    const away = recent.filter(play => play.teamId === String(awayTeamId)).reduce((sum, play) => sum + play.points, 0);
    return { minutes, home, away, total: home + away };
  };
  return { fiveMinutes: window(5), threeMinutes: window(3) };
}


/** Rolling five-minute scoring pace samples across this live game. */
export function buildScoringPaceTimeline({ plays = [], period, clock, homeTeamId, awayTeamId } = {}) {
  const now = elapsedSeconds(period, clock);
  if (now === null || homeTeamId == null || awayTeamId == null) return [];
  const homeId=String(homeTeamId), awayId=String(awayTeamId);
  const events=(Array.isArray(plays)?plays:[]).map(play=>({
    elapsed:elapsedSeconds(play?.period,play?.clock),
    teamId:play?.teamId==null?null:String(play.teamId),
    points:numeric(play?.points),
    scoringPlay:play?.scoringPlay===true
  })).filter(play=>play.elapsed!==null&&play.elapsed>0&&play.elapsed<=now&&
    play.teamId!==null&&play.points!==null&&play.points>0&&play.scoringPlay&&
    (play.teamId===homeId||play.teamId===awayId)).sort((a,b)=>a.elapsed-b.elapsed);
  if (!events.length) return [];
  const first=Math.max(0,events[0].elapsed-300);
  const samples=[];
  const sampleAt=elapsed=>{
    const recent=events.filter(play=>play.elapsed>elapsed-300&&play.elapsed<=elapsed);
    const home=recent.filter(play=>play.teamId===homeId).reduce((sum,play)=>sum+play.points,0);
    const away=recent.filter(play=>play.teamId===awayId).reduce((sum,play)=>sum+play.points,0);
    return {elapsedMinutes:Number((elapsed/60).toFixed(2)),
      home:Number((home/5).toFixed(2)),away:Number((away/5).toFixed(2)),
      combined:Number(((home+away)/5).toFixed(2))};
  };
  for(let elapsed=Math.ceil(first/60)*60;elapsed<now;elapsed+=60) samples.push(sampleAt(elapsed));
  samples.push(sampleAt(now));
  return samples.filter((sample,index)=>index===0||sample.elapsedMinutes!==samples[index-1].elapsedMinutes);
}


/** Half-specific rolling five-minute pace timelines; second half resets at halftime. */
export function buildHalfScoringPaceTimelines({ plays = [], period, clock, homeTeamId, awayTeamId } = {}) {
 const now=elapsedSeconds(period,clock);
 if(now===null||homeTeamId==null||awayTeamId==null)return {firstHalf:[],secondHalf:[]};
 const homeId=String(homeTeamId),awayId=String(awayTeamId);
 const events=(Array.isArray(plays)?plays:[]).map(play=>{
  const p=Number(play?.period),gameElapsed=elapsedSeconds(play?.period,play?.clock),half=p===1?1:p===2?2:0;
  return {half,elapsed:half===2&&gameElapsed!==null?gameElapsed-1200:gameElapsed,
   teamId:play?.teamId==null?null:String(play.teamId),points:numeric(play?.points),scoringPlay:play?.scoringPlay===true};
 }).filter(play=>play.half>0&&play.elapsed!==null&&play.elapsed>0&&
  play.elapsed<=(play.half===1?Math.min(now,1200):Math.max(0,now-1200))&&play.teamId!==null&&
  play.points!==null&&play.points>0&&play.scoringPlay&&(play.teamId===homeId||play.teamId===awayId));
 const build=half=>{
  const halfNow=half===1?Math.min(now,1200):Math.max(0,Math.min(1200,now-1200)),rows=events.filter(e=>e.half===half);
  if(!rows.length||halfNow<=0)return [];
  const sampleAt=elapsed=>{
   const recent=rows.filter(p=>p.elapsed>elapsed-300&&p.elapsed<=elapsed);
   const home=recent.filter(p=>p.teamId===homeId).reduce((s,p)=>s+p.points,0);
   const away=recent.filter(p=>p.teamId===awayId).reduce((s,p)=>s+p.points,0);
   return {elapsedMinutes:Number((elapsed/60).toFixed(2)),home:Number((home/5).toFixed(2)),away:Number((away/5).toFixed(2)),combined:Number(((home+away)/5).toFixed(2))};
  };
  const first=Math.max(0,rows[0].elapsed-300),samples=[];
  for(let elapsed=Math.ceil(first/60)*60;elapsed<halfNow;elapsed+=60)samples.push(sampleAt(elapsed));
  samples.push(sampleAt(halfNow));
  return samples.filter((s,i)=>i===0||s.elapsedMinutes!==samples[i-1].elapsedMinutes);
 };
 return {firstHalf:build(1),secondHalf:build(2)};
}
