let data;
let baseOrder, baselineSeedCounts;
function standings(teams, probabilities, divisionTitles, wins, matches) {
  return ['AFC','NFC'].map(conf=>{
    const rows=teams.map((team,i)=>({i,team,wins:wins[i]/matches,prob:probabilities[i]/matches,division:divisionTitles[i]/matches})).filter(row=>row.team.conference===conf);
    // Match the main projected view: choose the most likely winner in each division,
    // then fill the remaining spots in order of playoff probability.
    const divisions=[...new Set(rows.map(row=>row.team.division))];
    const champions=divisions.map(division=>rows.filter(row=>row.team.division===division).sort((a,b)=>b.division-a.division || b.wins-a.wins || a.team.name.localeCompare(b.team.name))[0]).filter(Boolean).sort((a,b)=>b.wins-a.wins || b.division-a.division || a.team.name.localeCompare(b.team.name));
    const chosen=new Set(champions.map(row=>row.i));
    const others=rows.filter(row=>!chosen.has(row.i)).sort((a,b)=>b.prob-a.prob || b.wins-a.wins || a.team.name.localeCompare(b.team.name));
    return [...champions,...others].map(row=>row.i);
  });
}
// Cache each simulated team's final records once so scenario changes only sum
// matching seasons instead of replaying every remaining game for every pick.
function prepareRecords() {
  const {teams,games,completed,outcomes,iterations}=data, n=teams.length, size=iterations*n;
  const baseWins=new Uint8Array(n), baseTies=new Uint8Array(n), baseDivision=new Uint16Array(n), baseConference=new Uint16Array(n), gamesPlayed=new Uint16Array(n);
  function addScoped(target,a,b,outcome,offset=0) {
    target[offset+a]+=outcome===1?1:outcome===-1?32:1024;
    target[offset+b]+=outcome===-1?1:outcome===1?32:1024;
  }
  for(const game of [...completed,...games]){gamesPlayed[game.aIndex]++;gamesPlayed[game.bIndex]++;}
  for(const game of completed) {
    const a=game.aIndex,b=game.bIndex,outcome=Math.sign(game.scores[0]-game.scores[1]);
    baseWins[a]+=outcome===1?2:outcome===0?1:0;baseWins[b]+=outcome===-1?2:outcome===0?1:0;
    if(!outcome){baseTies[a]++;baseTies[b]++;}
    if(teams[a].conference===teams[b].conference)addScoped(baseConference,a,b,outcome);
    if(teams[a].division===teams[b].division)addScoped(baseDivision,a,b,outcome);
  }
  const future=games.map(game=>({...game,sameConference:teams[game.aIndex].conference===teams[game.bIndex].conference,sameDivision:teams[game.aIndex].division===teams[game.bIndex].division}));
  data.fallbackRecords={baseWins,baseTies,baseDivision,baseConference,gamesPlayed,future};
  let winUnits,ties,division,conference;
  try { winUnits=new Uint8Array(size);ties=new Uint8Array(size);division=new Uint16Array(size);conference=new Uint16Array(size); }
  catch(error) { if(!(error instanceof RangeError))throw error;data.records=null;return; }
  for(let run=0;run<iterations;run++) {
    const teamOffset=run*n,gameOffset=run*games.length;
    winUnits.set(baseWins,teamOffset);ties.set(baseTies,teamOffset);division.set(baseDivision,teamOffset);conference.set(baseConference,teamOffset);
    for(let i=0;i<future.length;i++) {
      const game=future[i],a=game.aIndex,b=game.bIndex,outcome=outcomes[gameOffset+i],ai=teamOffset+a,bi=teamOffset+b;
      if(outcome===1)winUnits[ai]+=2;else if(outcome===-1)winUnits[bi]+=2;else{winUnits[ai]++;winUnits[bi]++;ties[ai]++;ties[bi]++;}
      if(game.sameConference)addScoped(conference,a,b,outcome,teamOffset);
      if(game.sameDivision)addScoped(division,a,b,outcome,teamOffset);
    }
  }
  data.records={winUnits,ties,division,conference,gamesPlayed};
}
function calculate(picks,request,focusTeam,selectedSeeds=[1,2,3,4,5,6,7]) {
  const {teams,games,outcomes,qualified,iterations,baselineCounts,records,fallbackRecords}=data;
  const seedCounts=new Uint32Array(teams.length*7), counts=new Uint32Array(teams.length), divisionTitles=new Uint32Array(teams.length), wins=new Float64Array(teams.length), ties=new Float64Array(teams.length);
  const divisionRecords=new Uint32Array(teams.length*3), conferenceRecords=new Uint32Array(teams.length*3);
  let matches=0;
  for(let run=0;run<iterations;run++) {
    const offset=run*games.length;
    let ok=true;
    for(const [index,result] of picks)if(outcomes[offset+index]!==result){ok=false;break;}
    if(!ok)continue;
    matches++;
    const teamOffset=run*teams.length;
    for(let i=0;i<teams.length;i++) {
      const position=teamOffset+i,seed=qualified[position],div=records?records.division[position]:fallbackRecords.baseDivision[i],conf=records?records.conference[position]:fallbackRecords.baseConference[i];
      if(seed){counts[i]++;seedCounts[i*7+seed-1]++;if(seed<=4)divisionTitles[i]++;}
      wins[i]+=(records?records.winUnits[position]:fallbackRecords.baseWins[i])/2;ties[i]+=records?records.ties[position]:fallbackRecords.baseTies[i];
      divisionRecords[i*3]+=div&31;divisionRecords[i*3+1]+=(div>>5)&31;divisionRecords[i*3+2]+=(div>>10)&31;
      conferenceRecords[i*3]+=conf&31;conferenceRecords[i*3+1]+=(conf>>5)&31;conferenceRecords[i*3+2]+=(conf>>10)&31;
    }
    if(!records) {
      for(let i=0;i<games.length;i++) {
        const game=fallbackRecords.future[i],a=game.aIndex,b=game.bIndex,outcome=outcomes[offset+i];
        if(outcome===1)wins[a]++;else if(outcome===-1)wins[b]++;else{wins[a]+=.5;wins[b]+=.5;ties[a]++;ties[b]++;}
        if(game.sameDivision){divisionRecords[a*3+(outcome===1?0:outcome===-1?1:2)]++;divisionRecords[b*3+(outcome===-1?0:outcome===1?1:2)]++;}
        if(game.sameConference){conferenceRecords[a*3+(outcome===1?0:outcome===-1?1:2)]++;conferenceRecords[b*3+(outcome===-1?0:outcome===1?1:2)]++;}
      }
    }
  }
  const gamesPlayed=records?records.gamesPlayed:fallbackRecords.gamesPlayed;
  let impacts=null, keyGames=null;
  if(Number.isInteger(focusTeam) && focusTeam>=0 && focusTeam<teams.length) {
    const total=new Uint32Array(games.length*2), made=new Uint32Array(games.length*2);
    const unrestricted=new Uint32Array(games.length), unrestrictedMade=new Uint32Array(games.length);
    const picked=new Map(picks), seeds=new Set(selectedSeeds);
    for(let run=0;run<iterations;run++) {
      const offset=run*games.length, qualifiedTeam=Number(seeds.has(qualified[run*teams.length+focusTeam]));
      let failures=0, failed=-1;
      for(const [index,result] of picks) if(outcomes[offset+index]!==result){failed=index;if(++failures>1)break;}
      if(failures>1)continue;
      const first=failures?failed:0,last=failures?failed+1:games.length;
      for(let i=first;i<last;i++) {
        const outcome=outcomes[offset+i];
        if(picked.has(i)){unrestricted[i]++;unrestrictedMade[i]+=qualifiedTeam;}
        if(outcome===1 || outcome===-1){const k=i*2+(outcome===1?1:0);total[k]++;made[k]+=qualifiedTeam;}
      }
    }
    const baseline=matches && seeds.size?selectedSeeds.reduce((sum,seed)=>sum+seedCounts[focusTeam*7+seed-1],0)/matches:null;
    keyGames=games.map((_,i)=>[0,1].map(j=>{
      const n=total[i*2+j];
      return n && baseline!==null ? {chance:made[i*2+j]/n*100,samples:n} : null;
    }));
    impacts=games.map((_,i)=>[-1,1].map((outcome,j)=>{
      const clear=picked.get(i)===outcome;
      const n=clear?unrestricted[i]:total[i*2+j], qualifiedCount=clear?unrestrictedMade[i]:made[i*2+j];
      return n && baseline!==null ? (qualifiedCount/n-baseline)*100 : null;
    }));
  }
  const order=matches ? standings(teams,counts,divisionTitles,wins,matches) : [[],[]];
  if(!picks.length && matches){baseOrder=order.map(group=>[...group]);baselineSeedCounts=Array.from(seedCounts);}
  self.postMessage({request,matches,counts:[...counts],seedCounts:[...seedCounts],baselineSeedCounts,divisionTitles:[...divisionTitles],wins:[...wins],ties:[...ties],gamesPlayed:[...gamesPlayed],divisionRecords:[...divisionRecords],conferenceRecords:[...conferenceRecords],order,baseOrder,baselineCounts,focusTeam,selectedSeeds,impacts,keyGames});
}
self.onmessage=({data:message})=>{
  if(message.type==='init') {
    const index=new Map(message.teams.map((team,i)=>[team.id,i]));
    data={...message,games:message.games.map(game=>({...game,aIndex:index.get(game.a),bIndex:index.get(game.b)})),completed:message.completed.map(game=>({...game,aIndex:index.get(game.a),bIndex:index.get(game.b)}))};
    if(data.games.some(game=>game.aIndex===undefined||game.bIndex===undefined)||data.completed.some(game=>game.aIndex===undefined||game.bIndex===undefined))throw Error('A game is missing a team.');
    prepareRecords();
    calculate([],message.request,message.focusTeam,message.selectedSeeds);
  } else if(message.type==='calculate' && data)calculate(message.picks,message.request,message.focusTeam,message.selectedSeeds);
};
