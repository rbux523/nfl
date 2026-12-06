// Build paths from actual winners: NFL playoff seeding can change each round.
async function loadPostseasonBracket(season, teams, isCurrent) {
  const target=document.querySelector('#bracket-content');
  try {
    const weeks=await Promise.all(Array.from({length:5},(_,i)=>fetch(`${ESPN}/scoreboard?dates=${season}&seasontype=3&week=${i+1}&limit=1000`).then(response=>{
      if(!response.ok)throw Error('Postseason unavailable');
      return response.json();
    })));
    if(!isCurrent())return;
    const teamById=new Map(teams.map(team=>[team.id,team]));
    const events=[...new Map(weeks.flatMap(week=>week.events||[]).filter(event=>event.season?.year===season && event.season?.type===3).map(event=>[event.id,event])).values()];
    const games=events.flatMap(event=>{
      const competition=event.competitions?.[0];
      if(!competition?.status?.type?.completed || competition.competitors?.length!==2)return [];
      const sides=competition.competitors.map(side=>({team:teamById.get(String(side.team.id)),score:Number(side.score)}));
      if(sides.some(side=>!side.team || !Number.isFinite(side.score)) || sides[0].score===sides[1].score)return [];
      return [{id:event.id,round:event.week?.number,sides,winner:sides[0].score>sides[1].score?sides[0].team.id:sides[1].team.id}];
    });
    const bowl=games.find(game=>game.sides[0].team.conference!==game.sides[1].team.conference);
    const teamLogo=team=>team.logo?`<img src="${team.logo}" alt="" loading="lazy">`:'';
    const card=(game,id,next)=>`<div class="bracket-game" data-bracket-id="${id}"${next?` data-bracket-next="${next}"`:''}>${game.sides.map(side=>`<div class="bracket-side ${side.team.id===game.winner?'winner':''}">${teamLogo(side.team)}<span>${side.team.short}</span><strong>${side.score}</strong></div>`).join('')}</div>`;
    const conferences=['AFC','NFC'].map(conf=>{
      const conference=games.filter(game=>game.sides.every(side=>side.team.conference===conf));
      const wild=conference.filter(game=>game.round===1), divisional=conference.filter(game=>game.round===2), championship=conference.find(game=>game.round===3);
      if(divisional.length!==2 || !championship || wild.length!==(season>=2020?3:2))throw Error('Postseason bracket is incomplete');
      const round1=divisional.flatMap((game,divIndex)=>game.sides.map((side,sideIndex)=>{
        const source=wild.find(item=>item.winner===side.team.id), id=`${conf}-w${divIndex}-${sideIndex}`, next=`${conf}-d${divIndex}`;
        return source?card(source,id,next):`<div class="bracket-game bracket-bye" data-bracket-id="${id}" data-bracket-next="${next}"><div class="bracket-side">${teamLogo(side.team)}<span>${side.team.short}</span><small>BYE</small></div></div>`;
      }));
      if(new Set(round1).size!==4)throw Error('Postseason matchups are incomplete');
      const round2=divisional.map((game,index)=>card(game,`${conf}-d${index}`,`${conf}-final`));
      return `<section class="bracket-conference"><h3>${conf}</h3><div class="bracket-round-headings"><span>Wild card</span><span>Divisional</span><span>Conference</span></div><div class="bracket-diagram"><svg class="bracket-lines" aria-hidden="true"></svg><div class="bracket-round">${round1.join('')}</div><div class="bracket-round">${round2.join('')}</div><div class="bracket-round">${card(championship,`${conf}-final`,'')}</div></div></section>`;
    }).join('');
    if(!bowl)throw Error('Super Bowl result unavailable');
    const winner=teamById.get(bowl.winner);
    target.innerHTML=`${conferences}<section class="bracket-superbowl"><h3>Super Bowl</h3>${card(bowl,'super-bowl','')}<p>Champion: ${teamLogo(winner)} <strong>${winner.name}</strong></p></section>`;
    function drawLines() {
      target.querySelectorAll('.bracket-diagram').forEach(diagram=>{
        const svg=diagram.querySelector('.bracket-lines'), bounds=diagram.getBoundingClientRect();
        svg.setAttribute('viewBox',`0 0 ${bounds.width} ${bounds.height}`);
        svg.replaceChildren();
        diagram.querySelectorAll('[data-bracket-next]').forEach(source=>{
          const destination=diagram.querySelector(`[data-bracket-id="${source.dataset.bracketNext}"]`);
          if(!destination)return;
          const a=source.getBoundingClientRect(),b=destination.getBoundingClientRect();
          const x1=a.right-bounds.left,y1=(a.top+a.bottom)/2-bounds.top,x2=b.left-bounds.left,y2=(b.top+b.bottom)/2-bounds.top,mid=(x1+x2)/2;
          const path=document.createElementNS('http://www.w3.org/2000/svg','path');
          path.setAttribute('d',`M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`);svg.append(path);
        });
      });
    }
    requestAnimationFrame(drawLines);
    if(typeof ResizeObserver!=='undefined') {
      app.bracketObserver?.disconnect();
      app.bracketObserver=new ResizeObserver(drawLines);
      app.bracketObserver.observe(target);
    }
  } catch(error) {
    if(isCurrent())target.innerHTML='<p class="standings-note">Playoff bracket unavailable for this season.</p>';
  }
}
