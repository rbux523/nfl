/* Simulates outcomes only; score-based tiebreakers cannot be projected from win probabilities. */
self.onmessage = ({data}) => {
  const {teams, completed, remaining, iterations} = data;
  const index = new Map(teams.map((t,i) => [t.id,i]));
  const games = completed.map(g => ({a:index.get(g.a), b:index.get(g.b), result:g.scores[0] === g.scores[1] ? 0 : g.scores[0] > g.scores[1] ? 1 : -1}));
  const future = remaining.map(g => ({a:index.get(g.a), b:index.get(g.b), p:g.p, tie:g.tie}));
  const counts = Array(teams.length).fill(0);
  const winTotals = Array(teams.length).fill(0);
  const seedCounts = teams.map(()=>Array(7).fill(0));
  const outcomes = new Int8Array(iterations * future.length);
  const qualified = new Uint8Array(iterations * teams.length);
  const conferences = ['AFC','NFC'].map(c => teams.map((t,i)=>t.conference===c ? i : -1).filter(i=>i>=0));
  const divisions = [...new Set(teams.map(t=>t.division))].map(d=>teams.map((t,i)=>t.division===d ? i : -1).filter(i=>i>=0));
  function simulate(run) {
    const played = games.concat(future.map(g => { const r=Math.random(); return {...g,result:r<g.p ? 1 : r<g.p+g.tie ? 0 : -1}; }));
    for(let i=0;i<future.length;i++) outcomes[run * future.length + i]=played[games.length+i].result;
    const records=teams.map(()=>({w:0,n:0,vs:Array(teams.length).fill(null).map(()=>[0,0])}));
    for (const g of played) {
      const a=records[g.a], b=records[g.b], score=(g.result+1)/2;
      a.w+=score; b.w+=1-score; a.n++; b.n++;
      a.vs[g.b][0]+=score; a.vs[g.b][1]++; b.vs[g.a][0]+=1-score; b.vs[g.a][1]++;
    }
    records.forEach((record,i)=>{winTotals[i]+=record.w;});
    const percent=(i, opponents) => { let w=0,n=0; for(const j of opponents){w+=records[i].vs[j][0];n+=records[i].vs[j][1];} return n ? w/n : null; };
    const overall=i=>records[i].n ? records[i].w/records[i].n : 0;
    function choose(group, mode) {
      if(group.length===1) return group[0];
      if(mode==='wild' && group.length>2) {
        const byDivision=new Map(); for(const i of group){const d=teams[i].division; if(!byDivision.has(d))byDivision.set(d,[]);byDivision.get(d).push(i);}
        if(byDivision.size===1) return choose(group,'division');
        group=[...byDivision.values()].map(g=>g.length>1?choose(g,'division'):g[0]);
        if(group.length===1)return group[0];
      } else if(mode==='wild' && teams[group[0]].division===teams[group[1]].division && group.length===2) return choose(group,'division');
      const common=teams.map((_,i)=>i).filter(i=>group.every(t=>records[t].vs[i][1]>0));
      const conf=i=>conferences.find(c=>c.includes(i)).filter(j=>j!==i);
      const div=i=>divisions.find(d=>d.includes(i)).filter(j=>j!==i);
      const h2h=i=>percent(i,group.filter(j=>j!==i));
      const sweep=i=> {
        const others=group.filter(j=>j!==i);
        return others.every(j=>records[i].vs[j][1] && records[i].vs[j][0]===records[i].vs[j][1]) ? 1 : others.every(j=>records[i].vs[j][1] && records[i].vs[j][0]===0) ? -1 : 0;
      };
      const strength=(i,winsOnly)=>{let w=0,n=0;for(const g of played){let opponent=-1;if(g.a===i && (!winsOnly || g.result===1))opponent=g.b;else if(g.b===i && (!winsOnly || g.result===-1))opponent=g.a;if(opponent>=0){w+=records[opponent].w;n+=records[opponent].n;}}return n?w/n:null;};
      const measures=mode==='division' ? [h2h,i=>percent(i,div(i)),i=>percent(i,common),i=>percent(i,conf(i))] : [group.length===2?h2h:sweep,i=>percent(i,conf(i)),i=>group.every(t=>common.reduce((n,j)=>n+records[t].vs[j][1],0)>=4)?percent(i,common):null];
      measures.push(i=>strength(i,true),i=>strength(i,false));
      for(const measure of measures){const values=group.map(measure);if(values.some(v=>v===null))continue;const max=Math.max(...values);const best=group.filter((_,k)=>Math.abs(values[k]-max)<1e-9);if(best.length<group.length)return choose(best,mode);}
      // Simulated scores are unavailable: break remaining ties randomly, not alphabetically.
      return group[Math.floor(Math.random()*group.length)];
    }
    function best(group,mode) {const max=Math.max(...group.map(overall));return choose(group.filter(i=>Math.abs(overall(i)-max)<1e-9),mode);}
    for(const conf of conferences){
      const champs=divisions.filter(d=>d.length && teams[d[0]].conference===teams[conf[0]].conference).map(d=>best(d,'division'));
      const rankedChamps=[...champs];
      for(let slot=0;slot<4;slot++) { const chosen=best(rankedChamps,'wild'); counts[chosen]++; seedCounts[chosen][slot]++; qualified[run * teams.length + chosen]=slot+1; rankedChamps.splice(rankedChamps.indexOf(chosen),1); }
      const wild=conf.filter(i=>!champs.includes(i));
      for(let slot=0;slot<3;slot++){const chosen=best(wild,'wild');counts[chosen]++; seedCounts[chosen][slot+4]++; qualified[run * teams.length + chosen]=slot+5;wild.splice(wild.indexOf(chosen),1);}
    }
  }
  for(let n=0;n<iterations;n++){simulate(n);if((n+1)%1000===0)self.postMessage({progress:n+1,total:iterations});}
  self.postMessage({counts,seedCounts,winTotals,iterations,outcomes,qualified}, [outcomes.buffer,qualified.buffer]);
};
