const ESPN='https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const fullviewBase=new URL('.',document.currentScript.src);
const CURRENT_SEASON=new Date().getMonth()<6?new Date().getFullYear()-1:new Date().getFullYear();
const requestedSeason=Number(new URLSearchParams(location.search).get('season'));
let selectedSeason=requestedSeason>=2002 && requestedSeason<=CURRENT_SEASON?requestedSeason:CURRENT_SEASON, loadEpoch=0;
const alignment={OAK:['AFC','West'],SD:['AFC','West'],STL:['NFC','West'],JAC:['AFC','South'],ARI:['NFC','West'],ATL:['NFC','South'],BAL:['AFC','North'],BUF:['AFC','East'],CAR:['NFC','South'],CHI:['NFC','North'],CIN:['AFC','North'],CLE:['AFC','North'],DAL:['NFC','East'],DEN:['AFC','West'],DET:['NFC','North'],GB:['NFC','North'],HOU:['AFC','South'],IND:['AFC','South'],JAX:['AFC','South'],KC:['AFC','West'],LV:['AFC','West'],LAC:['AFC','West'],LAR:['NFC','West'],MIA:['AFC','East'],MIN:['NFC','North'],NE:['AFC','East'],NO:['NFC','South'],NYG:['NFC','East'],NYJ:['AFC','East'],PHI:['NFC','East'],PIT:['AFC','North'],SF:['NFC','West'],SEA:['NFC','West'],TB:['NFC','South'],TEN:['AFC','South'],WSH:['NFC','East']};
const $=selector=>document.querySelector(selector);
const picks=new Map();
const pinnedKeyGames=new Set();
const selectedSeeds=new Set([1,2,3,4,5,6,7]);
let outlookConference='AFC', outlookView='current', divisionView='current', oddsView='playoff', focusedTeam=null, focusedDivision=null, showAllTeamGames=false, showLongShots=false;
const app={teams:[],games:[],completed:[],pastGames:[],worker:null,calculator:null,request:0,ready:false,missing:0};
const pct=n=>n===0?'&lt;0.1%':n===100?'&gt;99.9%':`${n.toFixed(1)}%`;
const logo=team=>team.logo?`<img class="team-logo" src="${team.logo}" alt="" loading="lazy">`:'';
function setStatus(text,error=false){$('#load-message').textContent=text;$('#load-message').classList.toggle('error',error);}
function errorState(message){setStatus(message,true);$('#load-progress').hidden=true;$('#team-grid').innerHTML='<p class="empty error">Could not load playoff odds.</p>';$('#game-list').innerHTML='<p class="empty error">Schedule unavailable.</p>';$('#standings-list').innerHTML='<p class="empty error">Standings unavailable.</p>';}
function updateProjectedDivisionOrder(result) {
  const {matches,divisionTitles,wins}=result;
  if(matches) {
    app.projectedDivisionOrder=new Map();
    for(const division of new Set(app.teams.map(team=>team.division))) {
      app.teams.map((team,i)=>({team,i})).filter(item=>item.team.division===division)
        .sort((a,b)=>divisionTitles[b.i]-divisionTitles[a.i] || wins[b.i]-wins[a.i] || a.team.name.localeCompare(b.team.name))
        .forEach(({team},position)=>app.projectedDivisionOrder.set(team.id,position));
    }
  }
}
function getCurrentStandings() {
  if(!picks.size)return app.currentBaseline;
  const key=[...picks].sort((a,b)=>a[0]-b[0]).map(([index,result])=>`${index}:${result}`).join(',');
  if(app.currentStandingsKey!==key) {
    app.currentStandings=calculateCurrentStandings(app.teams,app.completed,[...picks].map(([index,result])=>({...app.games[index],result})));
    app.currentStandingsKey=key;
  }
  return app.currentStandings;
}
function renderTeams(result) {
  const {matches,counts,baselineCounts,divisionTitles,wins}=result;
  const current=getCurrentStandings();
  const order=divisionView==='current'?current.divisionOrder:(app.projectedDivisionOrder||app.divisionOrder);
  $('#team-grid').classList.remove('team-focus-mode');
  $('#team-grid').innerHTML=['AFC','NFC'].map(conf=>`<div data-grid-conference="${conf}"><div class="conference-title">${conf}</div><div class="conference-divisions">${['North','East','South','West'].map(division=>{
    const teams=app.teams.map((team,i)=>({team,i})).filter(x=>x.team.conference===conf && x.team.division===`${conf} ${division}`).sort((a,b)=>order.get(a.team.id)-order.get(b.team.id));
    return `<div class="division"><h3><button type="button" class="division-link" data-division="${conf} ${division}" aria-label="View ${conf} ${division} standings">${division}</button></h3><div class="division-teams">${teams.map(({team,i})=>{const chance=matches?counts[i]/matches*100:null,base=baselineCounts[i]/app.iterations*100,change=chance===null?null:chance-base,rounded=change===null?null:Math.round(change*10)/10;
      const r=current.records.get(team.id), avgTies=matches?result.ties[i]/matches:0, avgWins=matches?wins[i]/matches-avgTies/2:0, avgLosses=matches?result.gamesPlayed[i]-avgWins-avgTies:0;
      const record=divisionView==='current'?`${r.w}-${r.l}${r.t?`-${r.t}`:''}`:matches?`${avgWins.toFixed(1)}-${avgLosses.toFixed(1)}${avgTies>=.05?`-${avgTies.toFixed(1)}`:''}`:'—';
      if(app.historical)return `<div class="team-tile">${logo(team)}<span class="team-abbr">${team.short}</span><span class="team-record">${record}</span></div>`;
      return `<button type="button" class="team-tile" data-team-index="${i}" aria-label="View ${team.name} playoff odds" data-heat="${rounded===null||rounded===0?'neutral':rounded>0?'good':'bad'}" style="--heat:${rounded===null?0:Math.min(Math.abs(rounded)/10,1).toFixed(3)}">${logo(team)}<span class="team-abbr">${team.short}</span><strong>${chance===null?'—':pct(chance)}</strong>${picks.size?`<span class="delta ${rounded===null?'neutral':rounded>0?'up':rounded<0?'down':'neutral'}">${rounded===null?'—':`${rounded>0?'+':''}${rounded.toFixed(1)} pts`}</span>`:''}<span class="team-record">${record}</span></button>`;}).join('')}</div></div>`;
  }).join('')}</div></div>`).join('');
}
function renderDivisionDetail(result) {
  const current=getCurrentStandings();
  const order=divisionView==='current'?current.divisionOrder:(app.projectedDivisionOrder||app.divisionOrder);
  const teams=app.teams.map((team,i)=>({team,i})).filter(item=>item.team.division===focusedDivision).sort((a,b)=>order.get(a.team.id)-order.get(b.team.id));
  const formatCurrent=r=>`${r.w}-${r.l}${r.t?`-${r.t}`:''}`;
  const formatProjected=(values,i)=>{if(!result.matches)return '—';const w=values[i*3]/result.matches,l=values[i*3+1]/result.matches,t=values[i*3+2]/result.matches;return `${w.toFixed(1)}-${l.toFixed(1)}${t>=.05?`-${t.toFixed(1)}`:''}`;};
  const rows=teams.map(({team,i},position)=>{
    const r=current.records.get(team.id),t=result.matches?result.ties[i]/result.matches:0,w=result.matches?result.wins[i]/result.matches-t/2:0,l=result.matches?result.gamesPlayed[i]-w-t:0;
    const overall=divisionView==='current'?formatCurrent(r):result.matches?`${w.toFixed(1)}-${l.toFixed(1)}${t>=.05?`-${t.toFixed(1)}`:''}`:'—';
    const div=divisionView==='current'?formatCurrent(current.divisionRecords.get(team.id)):formatProjected(result.divisionRecords,i);
    const conf=divisionView==='current'?formatCurrent(current.conferenceRecords.get(team.id)):formatProjected(result.conferenceRecords,i);
    const chance=result.matches?pct(result.divisionTitles[i]/result.matches*100):'—';
    return `<tr><td>${position+1}</td><td>${app.historical?`<span class="division-team-link">${logo(team)}<span class="division-team-name">${team.name}</span><span class="division-team-short">${team.short}</span></span>`:`<button type="button" class="division-team-link" data-team-index="${i}">${logo(team)}<span class="division-team-name">${team.name}</span><span class="division-team-short">${team.short}</span></button>`}</td><td>${overall}</td><td>${div}</td><td>${conf}</td>${app.historical?'':`<td>${chance}</td>`}</tr>`;
  }).join('');
  $('#team-grid').classList.add('team-focus-mode');
  $('#team-grid').innerHTML=`<div class="division-detail"><button type="button" class="focus-back" data-all-teams>← All teams</button><h2>${focusedDivision}</h2>${divisionView==='projected'?'<p class="standings-note">Average projected records</p>':''}<div class="division-table-wrap"><table><thead><tr><th>#</th><th>Team</th><th>Record</th><th>Div</th><th>Conf</th>${app.historical?'':'<th>Win div</th>'}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function renderTeamFocus(result) {
  const team=app.teams[focusedTeam], matches=result.matches;
  if(!team)return;
  const percent=count=>matches?pct(count/matches*100):'—';
  const record=getCurrentStandings().records.get(team.id);
  const recordLabel=`${record.w}-${record.l}${record.t?`-${record.t}`:''}`;
  const seeds=[...selectedSeeds].sort((a,b)=>a-b), selectedCount=seeds.reduce((sum,seed)=>sum+result.seedCounts[focusedTeam*7+seed-1],0);
  const label=seeds.length===7?'Playoff odds':!seeds.length?'Select at least one seed':`Odds for seed${seeds.length===1?'':'s'} ${seeds.join(', ')}`;
  const seedMatch=result.selectedSeeds?.length===selectedSeeds.size && result.selectedSeeds.every(seed=>selectedSeeds.has(seed));
  const available=result.focusTeam===focusedTeam && seedMatch && result.keyGames;
  const games=app.games.map((game,index)=>({game,index,chances:available?result.keyGames[index]:null}));
  const ownGames=games.filter(item=>item.game.a===team.id || item.game.b===team.id).sort((a,b)=>(a.game.week||99)-(b.game.week||99)||(a.game.date||'').localeCompare(b.game.date||''));
  const otherGames=games.filter(item=>item.game.a!==team.id && item.game.b!==team.id);
  const pinned=otherGames.filter(item=>pinnedKeyGames.has(item.index) && picks.has(item.index));
  const ranked=otherGames.filter(item=>!pinnedKeyGames.has(item.index) && item.chances?.[0] && item.chances?.[1]).sort((a,b)=>Math.abs(b.chances[1].chance-b.chances[0].chance)-Math.abs(a.chances[1].chance-a.chances[0].chance)||a.index-b.index);
  const keyGames=[...pinned,...ranked.slice(0,Math.max(0,5-pinned.length))];
  const renderGame=({game,index,chances},isOther=false)=>{
    const away=app.teams.find(t=>t.id===game.b),home=app.teams.find(t=>t.id===game.a);
    const option=(team,side,odds)=>{
      const change=odds && matches?Math.round((odds.chance-selectedCount/matches*100)*10)/10:null;
      const heat=change===null||change===0?'neutral':change>0?'good':'bad', win=(side===1?game.p:1-game.p-game.tie)*100;
      const detail=odds?`${odds.chance.toFixed(1)} percent, ${change>0?'+':''}${change.toFixed(1)} points`:'unavailable';
      return `<button type="button" class="key-game-pick ${picks.get(index)===side?'selected':''}" data-heat="${heat}" style="--heat:${change===null?0:Math.min(Math.abs(change)/10,1).toFixed(3)}" data-key-game="${index}" data-result="${side}" aria-pressed="${picks.get(index)===side}" aria-label="${team.name} win probability ${win.toFixed(1)} percent; selected team odds ${detail}">${logo(team)}<span class="key-team">${team.short}<small>${win.toFixed(1)}% win</small></span><span class="key-result"><strong>${odds?pct(odds.chance):'—'}</strong><small class="delta ${change===null?'neutral':change>0?'up':change<0?'down':'neutral'}">${change===null?'':`${change>0?'+':''}${change.toFixed(1)} pts`}</small></span></button>`;
    };
    return `<div class="key-game" ${isOther?`data-other-key-game="${index}"`:''}><span class="key-week">Week ${game.week||'TBD'}</span><div class="key-game-options">${option(away,-1,chances?.[0])}${option(home,1,chances?.[1])}</div></div>`;
  };
  const completedGames=showAllTeamGames?app.pastGames.filter(game=>game.a===team.id || game.b===team.id).sort((a,b)=>(a.week||99)-(b.week||99)||(a.date||'').localeCompare(b.date||'')):[];
  const pastRows=completedGames.map(game=>{
    const away=app.teams.find(t=>t.id===game.b),home=app.teams.find(t=>t.id===game.a);
    const side=(club,score,won)=>`<div class="key-game-final-side ${won?'winner':''}">${logo(club)}<span>${club.short}</span><strong>${score}</strong></div>`;
    const ownScore=game.a===team.id?game.scores[0]:game.scores[1], opponentScore=game.a===team.id?game.scores[1]:game.scores[0];
    const outcome=ownScore>opponentScore?'win':ownScore<opponentScore?'loss':'tie', label=outcome==='win'?'W':outcome==='loss'?'L':'T';
    return `<div class="key-game"><span class="key-week">Week ${game.week||'TBD'}<strong class="team-game-outcome ${outcome}" aria-label="${outcome}">${label}</strong></span><div class="key-game-options" aria-label="${team.name} ${outcome}: ${away.name} ${game.scores[1]}, ${home.name} ${game.scores[0]}">${side(away,game.scores[1],game.scores[1]>game.scores[0])}${side(home,game.scores[0],game.scores[0]>game.scores[1])}</div></div>`;
  }).join('');
  const ownRows=pastRows+ownGames.map(item=>renderGame(item)).join(''), keyRows=keyGames.map(item=>renderGame(item,true)).join('');
  const keyMessage=!seeds.length?'Select at least one seed.':!matches?'No matching simulations.':!available?'Calculating key games…':'Not enough matching simulations to compare game outcomes.';
  $('#team-grid').classList.add('team-focus-mode');
  $('#team-grid').innerHTML=`<div class="focus-card"><button class="focus-back" type="button" data-all-teams>← All teams</button><h2 class="focus-team-name">${team.name}</h2><div class="focus-identity">${logo(team)}<div class="focus-summary"><div class="focus-primary"><strong>${seeds.length?percent(selectedCount):'—'}</strong><span>${label}</span></div><div class="focus-division"><span>Win division</span><strong>${percent(result.divisionTitles[focusedTeam])}</strong></div><div class="focus-record"><span>Record</span><strong>${recordLabel}</strong></div></div></div><div class="focus-seed-heading"><h3>Seed odds</h3><button type="button" class="focus-seed-all" data-focus-seed-all>${seeds.length?'Unselect all':'Select all'}</button></div><div class="focus-seeds">${Array.from({length:7},(_,seed)=>`<button type="button" data-focus-seed="${seed+1}" aria-pressed="${selectedSeeds.has(seed+1)}"><span>${seed+1}</span><strong>${percent(result.seedCounts[focusedTeam*7+seed])}</strong></button>`).join('')}</div>${!matches?'<p class="standings-note">No matching simulations. Clear a pick to see odds.</p>':''}<section class="key-games"><div class="focus-games-heading"><h3>${showAllTeamGames?'All games':'Remaining games'}</h3><div class="focus-games-actions"><button class="clear-button focus-clear-picks" type="button" data-team-clear-picks ${picks.size?'':'disabled'}>Clear picks</button><button type="button" class="focus-seed-all" data-show-team-games aria-expanded="${showAllTeamGames}">${showAllTeamGames?'Show remaining games':'Show all games'}</button></div></div>${ownRows||'<p class="standings-note">No remaining games.</p>'}</section><section class="key-games"><h3>Other key games</h3>${keyRows||`<p class="standings-note">${keyMessage}</p>`}</section></div>`;
}
function updateGameImpacts(result) {
  $('#game-list').querySelectorAll('button[data-game]').forEach(button=>{
    const preview=button.querySelector('.game-impact');
    if(!preview)return;
    const index=Number(button.dataset.game), side=Number(button.dataset.result)===1?1:0;
    const selectionMatches=result.selectedSeeds?.length===selectedSeeds.size && result.selectedSeeds.every(seed=>selectedSeeds.has(seed));
    const selected=picks.get(index)===Number(button.dataset.result);
    const value=focusedTeam!==null && result.focusTeam===focusedTeam && selectionMatches && result.matches && selectedSeeds.size?(selected?0:result.impacts?.[index]?.[side]):null;
    preview.hidden=focusedTeam===null;
    const rounded=value==null?null:Math.round(value*10)/10;
    const chance=value===null||value===undefined||!result.matches?null:[...selectedSeeds].reduce((sum,seed)=>sum+result.seedCounts[focusedTeam*7+seed-1],0)/result.matches*100+value;
    preview.innerHTML=chance===null?'—':`<strong>${pct(Math.max(0,Math.min(100,chance)))}</strong><small class="delta ${rounded>0?'up':rounded<0?'down':'neutral'}">${rounded>0?'+':''}${rounded.toFixed(1)} pts</small>`;
    button.dataset.heat=rounded===null||rounded===0?'neutral':rounded>0?'good':'bad';
    button.style.setProperty('--heat',rounded===null?'0':Math.min(Math.abs(rounded)/10,1).toFixed(3));
    button.classList.toggle('has-impact',focusedTeam!==null);
    preview.className='game-impact';
    preview.title=selected?'Current odds with this result selected':'Change if this team wins';
  });
}
function showTeamPanel(result) {
  $('#division-controls').hidden=app.historical || focusedTeam!==null;
  updateProjectedDivisionOrder(result);
  $('#teams-title').textContent=focusedTeam!==null?'Team outlook':focusedDivision?'Division standings':'Standings';
  if(focusedTeam!==null)renderTeamFocus(result);else if(focusedDivision)renderDivisionDetail(result);else renderTeams(result);
}
function sendPendingScenario() {
  if(app.calculatorBusy || !app.pendingCalculation)return;
  const message=app.pendingCalculation;app.pendingCalculation=null;app.calculatorBusy=true;
  app.calculator.postMessage(message);
}
function requestScenario() {
  setStatus('Updating scenario…');
  app.pendingCalculation={type:'calculate',picks:[...picks],focusTeam:focusedTeam,selectedSeeds:[...selectedSeeds],request:++app.request};
  sendPendingScenario();
}
$('#team-grid').addEventListener('click',event=>{
  if(event.target.closest('[data-team-clear-picks]')){clearPicks();return;}
  const showGames=event.target.closest('[data-show-team-games]');
  if(app.ready && showGames){showAllTeamGames=!showAllTeamGames;showTeamPanel(app.latestResult);document.querySelector('[data-show-team-games]')?.focus();return;}
  const division=event.target.closest('[data-division]');
  if(app.ready && division){focusedDivision=division.dataset.division;focusedTeam=null;showTeamPanel(app.latestResult);return;}
  const keyGame=event.target.closest('[data-key-game]');
  if(app.ready && keyGame){const index=Number(keyGame.dataset.keyGame),result=Number(keyGame.dataset.result);if(picks.get(index)===result)picks.delete(index);else picks.set(index,result);keyGame.closest('.key-game-options').querySelectorAll('[data-key-game]').forEach(button=>{const active=picks.get(index)===Number(button.dataset.result);button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active));});updatePicks(index);return;}
  const seedButton=event.target.closest('[data-focus-seed]'), all=event.target.closest('[data-focus-seed-all]');
  if(app.ready && (seedButton || all)) {
    if(seedButton){const seed=Number(seedButton.dataset.focusSeed);if(selectedSeeds.has(seed))selectedSeeds.delete(seed);else selectedSeeds.add(seed);}
    else if(selectedSeeds.size)selectedSeeds.clear();else [1,2,3,4,5,6,7].forEach(seed=>selectedSeeds.add(seed));
    showTeamPanel(app.latestResult);updateGameImpacts(app.latestResult);requestScenario();
    document.querySelector(seedButton?`[data-focus-seed="${seedButton.dataset.focusSeed}"]`:'[data-focus-seed-all]')?.focus();
    return;
  }
  const team=event.target.closest('[data-team-index]'), back=event.target.closest('[data-all-teams]');
  if(!app.ready || (!team && !back))return;
  focusedTeam=team?Number(team.dataset.teamIndex):null;
  showAllTeamGames=false;focusedDivision=null;
  if(focusedTeam!==null) {
    setConference(app.teams[focusedTeam].conference);
    renderStandings(app.latestResult);
  }
  showTeamPanel(app.latestResult);
  updateGameImpacts(app.latestResult);
  if(!app.historical)requestScenario();
});
document.querySelectorAll('[data-division-view]').forEach(button=>button.addEventListener('click',()=>{
  divisionView=button.dataset.divisionView;
  document.querySelectorAll('[data-division-view]').forEach(option=>option.setAttribute('aria-pressed',String(option.dataset.divisionView===divisionView)));
  if(app.latestResult)showTeamPanel(app.latestResult);
}));
function renderGames() {
  const weeks=new Map();
  const entries=[...app.pastGames.map(game=>({game,finished:true})),...app.games.map((game,index)=>({game,index,finished:false}))];
  entries.sort((a,b)=>(a.game.week||99)-(b.game.week||99) || Number(b.finished)-Number(a.finished) || (a.game.date||'').localeCompare(b.game.date||''));
  entries.forEach(entry=>{const week=entry.game.week||'TBD';if(!weeks.has(week))weeks.set(week,[]);weeks.get(week).push(entry);});
  $('#game-list').innerHTML=[...weeks.entries()].map(([week,items])=>`<section class="week"><h3>Week ${week}<span>${items.length} games · away at home</span></h3><div class="games">${items.map(({game,index,finished})=>{
    const away=app.teams.find(t=>t.id===game.b),home=app.teams.find(t=>t.id===game.a);
    if(finished){
      const side=(team,score,won)=>`<div class="game-final-side ${won?'winner':''}">${logo(team)}<span>${team.short}</span><strong>${score}</strong></div>`;
      return `<div class="game game-final" aria-label="Final: ${away.name} ${game.scores[1]}, ${home.name} ${game.scores[0]}">${side(away,game.scores[1],game.scores[1]>game.scores[0])}${side(home,game.scores[0],game.scores[0]>game.scores[1])}</div>`;
    }
    const option=(team,result)=>{const probability=(result===1?game.p:1-game.p-game.tie)*100;return `<button type="button" class="game-pick" disabled data-game="${index}" data-result="${result}" aria-label="${team.name} wins, ${probability.toFixed(1)}% chance" aria-pressed="false">${logo(team)}<span class="key-team">${team.short}<small class="game-probability">${probability.toFixed(1)}% win</small></span><span class="game-impact delta neutral" hidden></span></button>`;};
    return `<div class="game game-upcoming">${option(away,-1)}${option(home,1)}</div>`;
  }).join('')}</div></section>`).join('') || '<p class="empty">No games available.</p>';
  if(!mobileLayout.matches || document.body.classList.contains('games-drawer-open'))requestAnimationFrame(positionGameList);
}
function renderStandings(result) {
  if(oddsView==='seed') {
    if(!result.matches){$('#standings-list').innerHTML='<p class="empty">No matching simulations. Clear a pick to see seed odds.</p>';return;}
    const rows=Array.from({length:7},(_,seed)=>{
      const candidates=app.teams.map((team,i)=>({team,i,count:result.seedCounts[i*7+seed]})).filter(item=>item.team.conference===outlookConference && item.count/result.matches>=.01).sort((a,b)=>b.count-a.count || a.team.name.localeCompare(b.team.name));
      return `<div class="seed-row"><strong class="seed-number">${seed+1}</strong><div class="seed-teams">${candidates.map(({team,i,count})=>{
        const chance=count/result.matches*100, base=result.baselineSeedCounts?.[i*7+seed]/app.iterations*100;
        const change=Math.round((chance-base)*10)/10, rounded=Math.abs(change)<.05?0:change;
        const delta=picks.size && Number.isFinite(rounded)?`<small class="delta ${rounded>0?'up':rounded<0?'down':'neutral'}" aria-label="${rounded>0?'increased':rounded<0?'decreased':'changed'} ${Math.abs(rounded).toFixed(1)} percentage points from no picks">${rounded>0?'+':''}${rounded.toFixed(1)} pts</small>`:'';
        return `<div class="seed-team" title="${team.name}: ${chance.toFixed(1)}%">${logo(team)}<span class="visually-hidden">${team.name}</span><strong>${chance.toFixed(1)}%</strong>${delta}</div>`;
      }).join('')||'<span class="seed-empty">No team at 1% or above</span>'}</div></div>`;
    }).join('');
    $('#standings-list').innerHTML=`<div class="standings-conference"><h3>${outlookConference}</h3>${rows}</div>`;
    return;
  }
  const confIndex=outlookConference==='AFC'?0:1;
  if(outlookView==='projected' && !result.matches){$('#standings-list').innerHTML='<p class="empty">No matching simulations. Clear a pick to see projected standings.</p>';return;}
  let indices, baseline, records, unresolved=false;
  if(outlookView==='current') {
    const selected=[...picks].map(([index, result])=>({...app.games[index],result}));
    const current=getCurrentStandings();
    indices=current.conferences[confIndex].map(id=>app.teams.findIndex(team=>team.id===id));
    baseline=app.currentBaseline.conferences[confIndex].map(id=>app.teams.findIndex(team=>team.id===id));
    records=current.records; unresolved=selected.length>0 && current.unresolved.size>0;
  } else { indices=result.order[confIndex]; baseline=result.baseOrder?.[confIndex]||[]; }
  const probability=i=>result.matches?result.counts[i]/result.matches*100:null;
  const cutoff=selectedSeason>=2020?7:6;
  const top=indices.slice(0,cutoff), others=indices.slice(cutoff);
  const inHunt=others.filter(i=>probability(i)===null||probability(i)>1), longShots=others.filter(i=>probability(i)!==null&&probability(i)<=1);
  const display=[...top,...inHunt,...longShots];
  const rows=display.map((i,displayPosition)=>{
    const team=app.teams[i],position=indices.indexOf(i),base=baseline.indexOf(i),movement=base<0?0:base-position, chance=probability(i);
    const longShot=displayPosition>=cutoff+inHunt.length;
    const category=position<4?'Division leader':position<cutoff?'Wild card':longShot?'Effectively eliminated':chance===null?'Outside playoff spots':'In the hunt';
    const divider=displayPosition===3||displayPosition===cutoff-1?'standings-cutoff':'';
    const longShotStart=longShot && inHunt.length && displayPosition===cutoff+inHunt.length?'standings-longshot-start':'';
    const r=records?.get(team.id), recordLabel=r?`${r.w}-${r.l}${r.t?`-${r.t}`:''}`:`${(result.wins[i]/result.matches).toFixed(1)} W`;
    const toggle=longShot && displayPosition===cutoff+inHunt.length?`<button type="button" class="longshot-toggle" data-toggle-longshots aria-expanded="${showLongShots}">${showLongShots?'Hide':'Show'} effectively eliminated teams (${longShots.length})</button>`:'';
    return `${toggle}<div ${longShot && !showLongShots?'hidden':''} class="standings-row ${divider} ${longShotStart} ${longShot?'standings-longshot':''}" title="${category}${longShot?' · 1% or less, not officially eliminated':''}"><span class="standings-rank">${position+1}</span>${logo(team)}<span class="standings-name">${team.name}<small>${category}</small></span><span class="standings-wins">${recordLabel}</span>${app.historical?'':`<strong class="standings-odds">${chance===null?'—':pct(chance)}</strong>${picks.size?`<span class="standings-change delta ${movement>0?'up':movement<0?'down':'neutral'}" title="Change from no picks">${movement>0?`+${movement}`:movement<0?movement:'—'}</span>`:''}`}</div>`;
  }).join('');
  const seedTeam=seed=>app.teams[indices[seed-1]];
  const teamLabel=seed=>{const team=seedTeam(seed);return team?`${logo(team)}${team.short}`:'—';};
  const bye=seed=>`<div><span>${seed} bye</span><strong>${teamLabel(seed)}</strong></div>`;
  const pairs=cutoff===7?[[7,2],[6,3],[5,4]]:[[6,3],[5,4]];
  const matchups=indices.length>=cutoff?`<div class="outlook-matchups"><h4>Wild card round</h4>${bye(1)}${cutoff===6?bye(2):''}${pairs.map(([away,home])=>`<div><span>${away} at ${home}</span><strong>${teamLabel(away)} <span>at</span> ${teamLabel(home)}</strong></div>`).join('')}</div>`:'';
  $('#standings-list').innerHTML=`<div class="standings-conference"><h3>${outlookConference}</h3>${rows}${matchups}</div>${unresolved?'<p class="standings-note">Some ties cannot be resolved without scores for selected games.</p>':''}`;
}
$('#standings-list').addEventListener('click',event=>{
  if(!event.target.closest('[data-toggle-longshots]') || !app.latestResult)return;
  showLongShots=!showLongShots;
  renderStandings(app.latestResult);
  $('#standings-list').querySelector('[data-toggle-longshots]')?.focus();
});
function setConference(conference) {
  outlookConference=conference;
  document.documentElement.dataset.mobileConference=conference;
  document.querySelectorAll('[data-mobile-conference], .standings-panel [data-conference]').forEach(button=>button.setAttribute('aria-pressed',String((button.dataset.mobileConference||button.dataset.conference)===conference)));
}
document.querySelectorAll('[data-mobile-conference]').forEach(button=>button.addEventListener('click',()=>{
  const conference=button.dataset.mobileConference;
  setConference(conference);
  if(focusedTeam!==null && app.teams[focusedTeam].conference!==conference || focusedDivision && !focusedDivision.startsWith(conference)) {
    focusedTeam=null;focusedDivision=null;showAllTeamGames=false;
    if(app.latestResult){showTeamPanel(app.latestResult);updateGameImpacts(app.latestResult);if(!app.historical)requestScenario();}
  }
  if(app.latestResult)renderStandings(app.latestResult);
}));
setConference(outlookConference);
document.querySelectorAll('.standings-panel [data-conference], .standings-panel [data-view]').forEach(button=>button.addEventListener('click',()=>{
  if(button.dataset.conference) setConference(button.dataset.conference);
  if(button.dataset.view) outlookView=button.dataset.view;
  document.querySelectorAll('.standings-panel [data-conference], .standings-panel [data-view]').forEach(option=>option.setAttribute('aria-pressed',String(option.dataset.conference?option.dataset.conference===outlookConference:option.dataset.view===outlookView)));
  if(app.latestResult)renderStandings(app.latestResult);
}));
document.querySelectorAll('[data-odds-view]').forEach(button=>button.addEventListener('click',()=>{
  oddsView=button.dataset.oddsView;
  document.querySelectorAll('[data-odds-view]').forEach(option=>option.setAttribute('aria-pressed',String(option.dataset.oddsView===oddsView)));
  document.querySelector('.standings-view-toggle').hidden=oddsView==='seed';
  if(app.latestResult)renderStandings(app.latestResult);
}));
function updatePicks(changedIndex){
  if(changedIndex!==undefined){
    if(!picks.has(changedIndex))pinnedKeyGames.delete(changedIndex);
    else if($('#team-grid').querySelector(`[data-other-key-game="${changedIndex}"]`))pinnedKeyGames.add(changedIndex);
  }
  const selector=changedIndex===undefined?'button[data-game]':`button[data-game="${changedIndex}"]`;
  $('#game-list').querySelectorAll(selector).forEach(button=>{const active=picks.get(Number(button.dataset.game))===Number(button.dataset.result);button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active));});
  $('#clear-picks').disabled=picks.size===0;
  const teamClear=$('#team-grid').querySelector('[data-team-clear-picks]');if(teamClear)teamClear.disabled=picks.size===0;
  $('#picks-count').hidden=picks.size===0;$('#picks-count').textContent=String(picks.size);
  requestScenario();
}
function positionGameList() {
  const list=$('#game-list'),first=list.querySelector('.game-upcoming');
  if(first && list.scrollHeight>list.clientHeight)list.scrollTop+=first.getBoundingClientRect().top-list.getBoundingClientRect().top-30;
}
const mobileLayout=window.matchMedia('(max-width: 1099px)');
function setGamesOpen(open) {
  const panel=document.querySelector('.games-panel');
  panel.classList.toggle('games-open',open);
  $('#open-games').setAttribute('aria-expanded',String(open));
  document.body.classList.toggle('games-drawer-open',open);
  for(const selector of ['.topbar','.mobile-conference','.teams-panel','.standings-panel','#open-games']) document.querySelector(selector).inert=open;
  if(open) {
    panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
    if(!app.drawerPositioned && $('#game-list').querySelector('.game-upcoming')){requestAnimationFrame(positionGameList);app.drawerPositioned=true;}
    $('#close-games').focus();
  } else {
    panel.removeAttribute('role');panel.removeAttribute('aria-modal');
    if(app.backgroundDirty && app.latestResult?.request===app.request){showTeamPanel(app.latestResult);renderStandings(app.latestResult);app.backgroundDirty=false;}
    if(mobileLayout.matches)$('#open-games').focus();
  }
}
$('#open-games').addEventListener('click',()=>setGamesOpen(true));
$('#close-games').addEventListener('click',()=>setGamesOpen(false));
document.addEventListener('keydown',event=>{
  if(!document.body.classList.contains('games-drawer-open'))return;
  if(event.key==='Escape'){event.preventDefault();setGamesOpen(false);return;}
  if(event.key==='Tab') {
    const controls=[...document.querySelector('.games-panel').querySelectorAll('button:not([disabled]):not([hidden]), a[href], select:not([disabled])')].filter(element=>element.getClientRects().length);
    if(!controls.length)return;
    if(event.shiftKey && document.activeElement===controls[0]){event.preventDefault();controls[controls.length-1].focus();}
    else if(!event.shiftKey && document.activeElement===controls[controls.length-1]){event.preventDefault();controls[0].focus();}
  }
});
mobileLayout.addEventListener('change',()=>{if(!mobileLayout.matches && document.body.classList.contains('games-drawer-open'))setGamesOpen(false);});
$('#game-list').addEventListener('click',event=>{const button=event.target.closest('button[data-game]');if(!button||!app.ready)return;const index=Number(button.dataset.game),result=Number(button.dataset.result);if(picks.get(index)===result)picks.delete(index);else picks.set(index,result);updatePicks(index);});
function clearPicks(){if(!app.ready)return;picks.clear();pinnedKeyGames.clear();$('#team-grid').querySelectorAll('[data-key-game].selected').forEach(button=>{button.classList.remove('selected');button.setAttribute('aria-pressed','false');});updatePicks();}
$('#clear-picks').addEventListener('click',clearPicks);
async function load(year){
  const epoch=++loadEpoch;
  selectedSeason=year;
  const seasonUrl=new URL(location.href);seasonUrl.searchParams.set('season',year);history.replaceState(null,'',seasonUrl);
  document.querySelectorAll('[data-season-link]').forEach(link=>{const url=new URL(link.dataset.seasonLink,location.href);url.searchParams.set('season',year);link.href=url;});
  app.worker?.terminate();app.calculator?.terminate();app.bracketObserver?.disconnect();app.worker=null;app.calculator=null;
  Object.assign(app,{teams:[],games:[],completed:[],pastGames:[],request:0,ready:false,missing:0,latestResult:null,projectedDivisionOrder:null,currentStandings:null,currentStandingsKey:null,calculatorBusy:false,pendingCalculation:null,backgroundDirty:false,historical:year!==CURRENT_SEASON});
  picks.clear();pinnedKeyGames.clear();$('#picks-count').hidden=true;$('#picks-count').textContent='0';app.drawerPositioned=false;focusedTeam=null;focusedDivision=null;showAllTeamGames=false;showLongShots=false;divisionView='current';outlookView='current';oddsView='playoff';
  document.querySelectorAll('[data-division-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.divisionView==='current')));
  document.querySelectorAll('.standings-panel [data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view==='current')));
  document.querySelectorAll('[data-odds-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.oddsView==='playoff')));
  $('#division-controls').hidden=app.historical;document.querySelector('.standings-view-toggle').hidden=app.historical;document.querySelector('.odds-view-toggle').hidden=app.historical;
  $('#clear-picks').hidden=app.historical;$('#clear-picks').disabled=true;
  $('#historical-bracket').hidden=true;$('#bracket-content').innerHTML='';
  $('#load-progress').hidden=true;setStatus(`Loading ${year} season…`);
  $('#team-grid').innerHTML='<p class="empty">Loading teams…</p>';$('#game-list').innerHTML='<p class="empty">Loading schedule…</p>';$('#standings-list').innerHTML='<p class="empty">Loading standings…</p>';

  try {
    const weeks=await Promise.all(Array.from({length:year>=2021?18:17},(_,i)=>fetch(`${ESPN}/scoreboard?dates=${year}&seasontype=2&week=${i+1}&limit=1000`).then(response=>{if(!response.ok)throw Error(`ESPN returned ${response.status}`);return response.json();})));
    if(epoch!==loadEpoch)return;
    const events=[...new Map(weeks.flatMap(w=>w.events||[]).filter(event=>event.season?.year===year&&event.season?.type===2).map(event=>[event.id,event])).values()];
    const teamMap=new Map();
    for(const event of events)for(const side of event.competitions?.[0]?.competitors||[]){const raw=side.team,place=alignment[raw.abbreviation];if(place&&!teamMap.has(String(raw.id)))teamMap.set(String(raw.id),{id:String(raw.id),name:raw.displayName,short:raw.abbreviation,logo:raw.logo||raw.logos?.[0]?.href,conference:place[0],division:`${place[0]} ${place[1]}`});}
    app.teams=[...teamMap.values()];
    if(app.teams.length!==32)throw Error('ESPN did not return all 32 teams.');
    const remaining=[];
    for(const event of events){const c=event.competitions?.[0],type=c?.status?.type;if(!type||c.competitors?.length!==2)throw Error('A matchup is incomplete.');const home=c.competitors.find(x=>x.homeAway==='home'),away=c.competitors.find(x=>x.homeAway==='away');if(!home||!away)throw Error('A matchup is incomplete.');if(type.completed){const hs=Number(home.score),as=Number(away.score);if(!Number.isFinite(hs)||!Number.isFinite(as))throw Error('A final score is unavailable.');const completedGame={a:String(home.team.id),b:String(away.team.id),scores:[hs,as]};app.completed.push(completedGame);app.pastGames.push({...completedGame,week:event.week?.number,date:event.date});}else if(type.state==='pre'||type.state==='in')remaining.push({event,home,away});}
    app.currentBaseline=calculateCurrentStandings(app.teams,app.completed);
    app.divisionOrder=app.currentBaseline.divisionOrder;
    remaining.sort((a,b)=>(a.event.week?.number||99)-(b.event.week?.number||99)||a.event.date.localeCompare(b.event.date));
    if(app.historical || !remaining.length) {
      if(remaining.length)throw Error('This season has unfinished games.');
      if(!app.completed.length)throw Error('No completed games were returned.');
      app.historical=true;$('#division-controls').hidden=true;document.querySelector('.standings-view-toggle').hidden=true;document.querySelector('.odds-view-toggle').hidden=true;$('#clear-picks').hidden=true;
      app.latestResult={matches:0,counts:[],baselineCounts:[],divisionTitles:[],wins:[],ties:[],gamesPlayed:[],divisionRecords:[],conferenceRecords:[]};
      app.ready=true;renderGames();showTeamPanel(app.latestResult);renderStandings(app.latestResult);setStatus(`${year} final standings`);
      $('#historical-bracket').hidden=false;$('#bracket-content').innerHTML='<p class="standings-note">Loading playoff bracket…</p>';
      loadPostseasonBracket(year,app.teams,()=>epoch===loadEpoch);
      return;
    }
    let next=0,finished=0;
    app.games=new Array(remaining.length);
    async function loadPredictions(){while(next<remaining.length){const i=next++, {event,home,away}=remaining[i];let p=.5,tie=0;try{const response=await fetch(`${ESPN}/summary?event=${event.id}`);if(!response.ok)throw Error();const prediction=parseGamePrediction(await response.json(),event,home,away);if(epoch!==loadEpoch)return;if(!prediction)throw Error();p=prediction.home/100;tie=prediction.tie/100;}catch{if(epoch!==loadEpoch)return;app.missing++;}if(epoch!==loadEpoch)return;app.games[i]={a:String(home.team.id),b:String(away.team.id),p,tie,live:event.competitions?.[0]?.status?.type?.state==='in',week:event.week?.number,date:event.date};finished++;setStatus(`Loading game predictions · ${finished} / ${remaining.length}`);}}
    await Promise.all(Array.from({length:8},loadPredictions));
    if(epoch!==loadEpoch)return;
    renderGames();
    app.worker=new Worker(new URL('../playoff-worker.js?v=10',fullviewBase));
    app.worker.onerror=()=>errorState('Could not run playoff simulations. Please refresh.');
    app.worker.onmessage=({data})=>{
      if(epoch!==loadEpoch)return;
      if(data.progress){const percent=Math.floor(data.progress/data.total*100);$('#load-progress').hidden=false;$('#load-progress').value=percent;setStatus(`Running playoff simulations · ${percent}%`);return;}
      app.iterations=data.iterations;app.worker.terminate();app.worker=null;
      app.calculator=new Worker(new URL('calc-worker.js?v=11',fullviewBase));
      app.calculator.onerror=()=>errorState('Could not calculate the scenario. Please refresh.');
      app.calculator.onmessage=({data:result})=>{
        if(epoch!==loadEpoch)return;
        app.calculatorBusy=false;
        if(result.request!==app.request){sendPendingScenario();return;}
        if(!app.ready){app.ready=true;$('#game-list').querySelectorAll('button[data-game]').forEach(button=>{button.disabled=false;});}
        $('#load-progress').hidden=true;app.latestResult=result;
        if(document.body.classList.contains('games-drawer-open'))app.backgroundDirty=true;
        else {showTeamPanel(result);renderStandings(result);app.backgroundDirty=false;}
        if(focusedTeam!==null)updateGameImpacts(result);
        setStatus(result.matches ? `${result.matches.toLocaleString()} matching simulations${result.matches<100?' · Small sample; odds may be unstable':''}${app.missing?` · ${app.missing} predictions use 50/50`:''}` : 'No matching simulations. Clear a pick to see odds.');
      };
      app.calculatorBusy=true;
      app.calculator.postMessage({type:'init',teams:app.teams,games:app.games,completed:app.completed,outcomes:data.outcomes,qualified:data.qualified,iterations:data.iterations,baselineCounts:data.counts,request:++app.request},[data.outcomes.buffer,data.qualified.buffer]);
      setStatus('Calculating team odds…');
    };
    app.worker.postMessage({teams:app.teams.map(({id,name,division,conference})=>({id,name,division,conference})),completed:app.completed,remaining:app.games,iterations:100000});
  } catch(error) {if(epoch===loadEpoch)errorState(`Unable to load: ${error.message}`);}
}
const seasonSelect=$('#season-select');
for(let season=CURRENT_SEASON;season>=2002;season--)seasonSelect.add(new Option(season,season));
seasonSelect.value=String(selectedSeason);
seasonSelect.addEventListener('change',event=>load(Number(event.target.value)));
load(selectedSeason);
