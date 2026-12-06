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
function calculate(picks,request,focusTeam,selectedSeeds=[1,2,3,4,5,6,7]) {
  const {teams,games,completed,outcomes,qualified,iterations,baselineCounts}=data;
  const seedCounts=new Uint32Array(teams.length*7), counts=new Uint32Array(teams.length), divisionTitles=new Uint32Array(teams.length), wins=new Float64Array(teams.length), ties=new Float64Array(teams.length), baseWins=new Float64Array(teams.length), baseTies=new Uint16Array(teams.length), gamesPlayed=new Uint16Array(teams.length);
  const divisionRecords=new Uint32Array(teams.length*3), conferenceRecords=new Uint32Array(teams.length*3);
  const baseDivision=new Uint16Array(teams.length*3), baseConference=new Uint16Array(teams.length*3);
  function addScopedRecord(target,game,outcome) {
    const a=game.aIndex,b=game.bIndex;
    target[a*3+(outcome===1?0:outcome===-1?1:2)]++;
    target[b*3+(outcome===-1?0:outcome===1?1:2)]++;
  }
  for(const game of completed) {
    const outcome=Math.sign(game.scores[0]-game.scores[1]);
    if(teams[game.aIndex].conference===teams[game.bIndex].conference)addScopedRecord(baseConference,game,outcome);
    if(teams[game.aIndex].division===teams[game.bIndex].division)addScopedRecord(baseDivision,game,outcome);
  }
  for(const game of [...completed,...games]){gamesPlayed[game.aIndex]++;gamesPlayed[game.bIndex]++;}
  for(const game of completed){const a=game.aIndex,b=game.bIndex;if(game.scores[0]>game.scores[1])baseWins[a]++;else if(game.scores[0]<game.scores[1])baseWins[b]++;else {baseWins[a]+=.5;baseWins[b]+=.5;baseTies[a]++;baseTies[b]++;}}
  let matches=0;
  for(let run=0;run<iterations;run++) {
    const offset=run*games.length;
    let ok=true;
    for(const [index,result] of picks)if(outcomes[offset+index]!==result){ok=false;break;}
    if(!ok)continue;
    matches++;
    for(let i=0;i<teams.length;i++){const seed=qualified[run*teams.length+i];if(seed){counts[i]++;seedCounts[i*7+seed-1]++;if(seed<=4)divisionTitles[i]++;}wins[i]+=baseWins[i];ties[i]+=baseTies[i];for(let k=0;k<3;k++){divisionRecords[i*3+k]+=baseDivision[i*3+k];conferenceRecords[i*3+k]+=baseConference[i*3+k];}}
    for(let i=0;i<games.length;i++){const outcome=outcomes[offset+i], game=games[i];if(teams[game.aIndex].conference===teams[game.bIndex].conference)addScopedRecord(conferenceRecords,game,outcome);if(teams[game.aIndex].division===teams[game.bIndex].division)addScopedRecord(divisionRecords,game,outcome);if(outcome===1)wins[game.aIndex]++;else if(outcome===-1)wins[game.bIndex]++;else{wins[game.aIndex]+=.5;wins[game.bIndex]+=.5;ties[game.aIndex]++;ties[game.bIndex]++;}}
  }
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
      for(let i=0;i<games.length;i++) {
        if(failures && failed!==i)continue;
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
    calculate([],message.request,message.focusTeam,message.selectedSeeds);
  } else if(message.type==='calculate' && data)calculate(message.picks,message.request,message.focusTeam,message.selectedSeeds);
};
