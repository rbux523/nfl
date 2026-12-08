/* Draft positions use the same simulated seasons and playoff qualifiers as the playoff model. */
self.onmessage=({data})=>{
  const {teams,completed,remaining,iterations,outcomes,qualified}=data;
  const n=teams.length,index=new Map(teams.map((team,i)=>[team.id,i]));
  const games=completed.map(g=>({a:index.get(g.a),b:index.get(g.b),result:Math.sign(g.scores[0]-g.scores[1])}));
  const future=remaining.map(g=>({a:index.get(g.a),b:index.get(g.b)}));
  const opponents=teams.map(()=>[]),played=Array(n).fill(0),base=Array(n).fill(0),baseWins=Array(n).fill(0),baseTies=Array(n).fill(0);
  for(const g of [...games,...future]){opponents[g.a].push(g.b);opponents[g.b].push(g.a);played[g.a]++;played[g.b]++;}
  for(const g of games){base[g.a]+=g.result+1;base[g.b]+=1-g.result;if(g.result===0){baseTies[g.a]++;baseTies[g.b]++;}else baseWins[g.result>0?g.a:g.b]++;}
  const first=Array(n).fill(0),top3=Array(n).fill(0),top5=Array(n).fill(0),top10=Array(n).fill(0),rankTotal=Array(n).fill(0),winTotal=Array(n).fill(0),tieTotal=Array(n).fill(0),sosTotal=Array(n).fill(0);
  for(let run=0;run<iterations;run++){
    const units=base.slice(),wins=baseWins.slice(),ties=baseTies.slice();
    for(let j=0;j<future.length;j++){const g=future[j],result=outcomes[run*future.length+j];units[g.a]+=result+1;units[g.b]+=1-result;if(result===0){ties[g.a]++;ties[g.b]++;}else wins[result>0?g.a:g.b]++;}
    const sos=opponents.map(list=>{let u=0,p=0;for(const i of list){u+=units[i];p+=played[i];}return p?u/(2*p):0;});
    const random=teams.map(()=>Math.random());
    const order=teams.map((_,i)=>i).sort((a,b)=>{
      const playoff=(qualified[run*n+a]>0)-(qualified[run*n+b]>0);if(playoff)return playoff;
      const record=units[a]*played[b]-units[b]*played[a];if(record)return record;
      const strength=sos[a]-sos[b];if(Math.abs(strength)>1e-12)return strength;
      return random[a]-random[b];
    });
    // Resolve two-team ties from simulated results where the applicable criteria are available.
    for(let start=0;start<n;){
      let end=start+1;
      while(end<n && !!qualified[run*n+order[start]]===!!qualified[run*n+order[end]] && units[order[start]]*played[order[end]]===units[order[end]]*played[order[start]] && Math.abs(sos[order[start]]-sos[order[end]])<1e-12)end++;
      if(end-start===2){
        const a=order[start],b=order[start+1],matches=games.concat(future.map((g,j)=>({...g,result:outcomes[run*future.length+j]})));
        const pct=(team,filter)=>{let score=0,count=0;for(const g of matches){if(g.a!==team&&g.b!==team)continue;const other=g.a===team?g.b:g.a;if(!filter(other))continue;score+=g.a===team?g.result+1:1-g.result;count++;}return count?score/(2*count):null;};
        const compare=(filter,min=1)=>{const count=team=>matches.filter(g=>(g.a===team||g.b===team)&&filter(g.a===team?g.b:g.a)).length;if(count(a)<min||count(b)<min)return 0;const x=pct(a,filter),y=pct(b,filter);return Math.abs(x-y)>1e-12?Math.sign(x-y):0;};
        const h2h=()=>{const x=pct(a,i=>i===b),y=pct(b,i=>i===a);return x===null||y===null?0:Math.sign(x-y);};
        const sameDivision=teams[a].division===teams[b].division,sameConference=teams[a].conference===teams[b].conference;
        let criterion=h2h();
        if(!criterion&&sameDivision)criterion=compare(i=>teams[i].division===teams[a].division);
        if(!criterion&&sameDivision){const aa=new Set(opponents[a]),bb=new Set(opponents[b]);criterion=compare(i=>aa.has(i)&&bb.has(i));}
        if(!criterion&&sameConference)criterion=compare(i=>teams[i].conference===teams[a].conference);
        if(!criterion&&!sameDivision){const aa=new Set(opponents[a]),bb=new Set(opponents[b]);criterion=compare(i=>aa.has(i)&&bb.has(i),4);}
        if(criterion>0){order[start]=b;order[start+1]=a;}
      }
      start=end;
    }
    order.forEach((team,position)=>{rankTotal[team]+=position+1;if(position===0)first[team]++;if(position<3)top3[team]++;if(position<5)top5[team]++;if(position<10)top10[team]++;});
    for(let i=0;i<n;i++){winTotal[i]+=wins[i];tieTotal[i]+=ties[i];sosTotal[i]+=sos[i];}
    if((run+1)%5000===0)self.postMessage({progress:run+1,total:iterations});
  }
  self.postMessage({iterations,first,top3,top5,top10,rankTotal,winTotal,tieTotal,sosTotal,played});
};
