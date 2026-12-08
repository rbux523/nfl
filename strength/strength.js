const progress=document.querySelector('#load-progress');
const status=document.querySelector('#status'), tables=document.querySelector('#tables');
let selected='current', request=0;
const labels={current:'Schedule played',remaining:'Remaining schedule',overall:'Overall schedule',projected:'Projected overall'};
function updateSelection(value) {
  selected=value;tables.dataset.selected=value;
  document.querySelectorAll('[data-strength]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.strength===value)));
}
document.querySelectorAll('[data-strength]').forEach(button=>button.addEventListener('click',()=>updateSelection(button.dataset.strength)));
function renderStrength(data,year,expected=null) {
  const {teams,teamById}=data,hasRemaining=teams.some(team=>team.remaining.length);
  const historical=year!==CURRENT_SEASON || !hasRemaining;
  const full=team=>[...team.played,...team.remaining];
  const calculate=(ids,projected)=>{
    let w=0,l=0,t=0;
    for(const id of ids){const opponent=teamById.get(id);if(!opponent)return {games:ids.length,pct:null};
      if(projected){const wins=expected?.get(id);if(!Number.isFinite(wins))return {games:ids.length,pct:null};const total=opponent.played.length+opponent.remaining.length;w+=wins;l+=total-wins;}
      else {w+=opponent.record.w;l+=opponent.record.l;t+=opponent.record.t;}}
    const n=w+l+t;return {games:ids.length,w,l,t,pct:n?(w+.5*t)/n:null};
  };
  const configs=[['current',team=>team.played,false],...(hasRemaining?[['remaining',team=>team.remaining,false]]:[]),['overall',full,false],...(!historical?[['projected',full,true]]:[])];
  tables.innerHTML=configs.map(([key,ids,projected])=>{
    const rows=teams.map(team=>({team,stats:calculate(ids(team),projected)})).sort((a,b)=>a.stats.pct===null?(b.stats.pct===null?a.team.name.localeCompare(b.team.name):1):b.stats.pct===null?-1:b.stats.pct-a.stats.pct||a.team.name.localeCompare(b.team.name));
    const body=rows.map(({team,stats},i)=>{const record=stats.pct===null?'—':projected?`${stats.w.toFixed(1)}–${stats.l.toFixed(1)}`:`${stats.w}-${stats.l}${stats.t?`-${stats.t}`:''}`;return `<tr><td class="rank">${stats.pct===null?'—':i+1}</td><td><div class="team">${logo(team)}<span>${escapeHTML(team.short)}</span><span class="visually-hidden">${escapeHTML(team.name)}</span></div></td><td>${stats.games}</td><td>${record}</td><td>${stats.pct===null?'—':`${(stats.pct*100).toFixed(1)}%`}</td></tr>`;}).join('');
    return `<article class="strength-card" data-card="${key}"><h2>${labels[key]}</h2><table><thead><tr><th>#</th><th>Team</th><th>Games</th><th>Opp. record</th><th>Win %</th></tr></thead><tbody>${body}</tbody></table>${projected?'<p class="note">Expected opponent records from game win probabilities; ties count as half a win.</p>':''}</article>`;
  }).join('');
  document.querySelector('[data-strength="remaining"]').hidden=!hasRemaining;
  document.querySelector('[data-strength="projected"]').hidden=historical;
  if((selected==='remaining'&&!hasRemaining)||(selected==='projected'&&historical))selected='current';
  updateSelection(selected);
}
async function load(year){
  const epoch=++request;progress.hidden=false;progress.value=0;status.classList.remove('error');status.textContent='Loading schedule · 0%';tables.innerHTML='';
  try {
    const data=await loadSchedule(year,(done,total)=>{if(epoch===request){const percent=Math.floor(done/total*(year===CURRENT_SEASON?50:100));progress.value=percent;status.textContent=`Loading schedule · ${percent}%`;}});if(epoch!==request)return;
    renderStrength(data,year);
    if(year!==CURRENT_SEASON || !data.teams.some(team=>team.remaining.length)){progress.hidden=true;status.textContent='';return;}
    status.textContent='Loading game probabilities…';
    const {results,missing}=await loadPredictions(data.fixtures,(done,total)=>{if(epoch===request){const percent=50+Math.floor(done/total*50);progress.value=percent;status.textContent=`Loading game probabilities · ${percent}%`;}},()=>epoch===request);
    if(epoch!==request)return;
    const expected=new Map(data.teams.map(team=>[team.id,team.record.w+team.record.t*.5]));
    for(const game of data.fixtures){if(game.finished||game.canceled||!results.has(game.event.id))continue;const prediction=results.get(game.event.id);const home=prediction?prediction.home/100:.5,tie=prediction?prediction.tie/100:0;expected.set(game.home.id,expected.get(game.home.id)+home+tie/2);expected.set(game.away.id,expected.get(game.away.id)+1-home-tie/2);}
    renderStrength(data,year,expected);progress.hidden=true;status.textContent=missing?`${missing} games use 50/50 odds`:'';
  } catch(error){if(epoch!==request)return;progress.hidden=true;status.classList.add('error');status.textContent=`Unable to load: ${error.message}`;}
}
setupSeason(document.querySelector('#season'),load);
