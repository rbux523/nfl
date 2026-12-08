const progress=document.querySelector('#load-progress');
const status=document.querySelector('#status'), container=document.querySelector('#weeks'), weekSelect=document.querySelector('#week');
let request=0;
function showWeek(value){container.querySelectorAll('[data-week]').forEach(column=>{column.hidden=column.dataset.week!==value;});}
weekSelect.addEventListener('change',()=>showWeek(weekSelect.value));
async function loadPostseason(year,teamById) {
  const weeks=await Promise.all(Array.from({length:5},(_,i)=>fetch(`${API}/scoreboard?dates=${year}&seasontype=3&week=${i+1}&limit=1000`).then(response=>{if(!response.ok)throw Error('Postseason unavailable');return response.json();})));
  const events=[...new Map(weeks.flatMap(week=>week.events||[]).filter(event=>event.season?.year===year && event.season?.type===3).map(event=>[event.id,event])).values()];
  return events.flatMap(event=>{
    const c=event.competitions?.[0],type=c?.status?.type,home=c?.competitors?.find(side=>side.homeAway==='home'),away=c?.competitors?.find(side=>side.homeAway==='away');
    const homeTeam=teamById.get(String(home?.team?.id)),awayTeam=teamById.get(String(away?.team?.id));
    if(!homeTeam || !awayTeam || !type?.completed)return [];
    const hs=Number(home.score),as=Number(away.score);
    if(!Number.isFinite(hs)||!Number.isFinite(as))return [];
    const round=event.week?.number;
    if(!Number.isInteger(round) || round<1)return [];
    return [{event,home:homeTeam,away:awayTeam,finished:true,canceled:false,live:false,scores:[hs,as],round:Math.min(round,4)}];
  });
}
async function load(year){
  const epoch=++request;progress.hidden=false;progress.value=0;status.classList.remove('error');status.textContent='Loading schedule · 0%';container.innerHTML='';weekSelect.disabled=true;
  try {
    const data=await loadSchedule(year,(done,total)=>{if(epoch===request){const percent=Math.floor(done/total*(year===CURRENT_SEASON?50:100));progress.value=percent;status.textContent=`Loading schedule · ${percent}%`;}});if(epoch!==request)return;
    const weeks=Array.from({length:year>=2021?18:17},(_,i)=>({value:String(i+1),label:`Week ${i+1}`,games:data.fixtures.filter(game=>game.event.scheduleWeek===i+1).sort((a,b)=>(a.event.date||'').localeCompare(b.event.date||''))}));
    let postseasonError=false;
    if(year!==CURRENT_SEASON) {
      try {
        const postseason=await loadPostseason(year,data.teamById);if(epoch!==request)return;
        const names=['Wild card','Divisional','Conference championships','Super Bowl'];
        names.forEach((label,index)=>{const games=postseason.filter(game=>game.round===index+1).sort((a,b)=>(a.event.date||'').localeCompare(b.event.date||''));if(games.length)weeks.push({value:`post-${index+1}`,label,games});});
        if(!postseason.length)postseasonError=true;
      } catch {if(epoch!==request)return;postseasonError=true;}
    }
    let selected=weeks.findIndex(week=>week.games.some(game=>game.live));
    if(selected<0)selected=weeks.findIndex(week=>week.games.some(game=>!game.finished&&!game.canceled));
    if(selected<0)selected=weeks.reduce((last,week,i)=>week.games.length?i:last,0);
    weekSelect.innerHTML=weeks.map(week=>`<option value="${week.value}">${week.label}</option>`).join('');weekSelect.value=weeks[selected].value;weekSelect.disabled=false;
    container.innerHTML=weeks.map(week=>`<section class="week-column" data-week="${week.value}"><h2>${week.label}</h2>${week.games.map(game=>{
      const score=(team,score)=>`<div class="matchup-team ${team===game.home?'home':''}">${logo(team)}<span>${escapeHTML(team.short)}</span>${game.finished||game.live?`<strong>${Number.isFinite(score)?score:'—'}</strong>`:''}</div>`;
      return `<div class="schedule-game"><div class="schedule-date">${escapeHTML(gameDate(game.event))}${game.canceled?' · Canceled':game.finished?' · Final':game.live?' · In progress':''}</div><div class="matchup">${score(game.away,game.scores?.[1])}<span class="at">${game.event.competitions?.[0]?.neutralSite?'vs':'at'}</span>${score(game.home,game.scores?.[0])}</div><div class="schedule-odds" data-prediction="${escapeHTML(game.event.id)}">${!game.finished&&!game.canceled?'Loading odds…':''}</div></div>`;
    }).join('')||'<p class="schedule-date">No games.</p>'}</section>`).join('');
    showWeek(weekSelect.value);status.textContent=postseasonError?'Postseason games unavailable.':'';
    if(matchMedia('(min-width:1100px)').matches)requestAnimationFrame(()=>{const current=container.querySelector(`[data-week="${weeks[selected].value}"]`);if(current)container.scrollLeft=current.offsetLeft-container.offsetLeft;});
    if(year!==CURRENT_SEASON){progress.hidden=true;return;}
    const {missing}=await loadPredictions(data.fixtures,(done,total,_missing,game,prediction)=>{if(epoch!==request)return;const percent=50+Math.floor(done/total*50);progress.value=percent;status.textContent=`Loading game predictions · ${percent}%`;const node=container.querySelector(`[data-prediction="${CSS.escape(game.event.id)}"]`);if(node)node.textContent=prediction?`${game.away.short} ${prediction.away.toFixed(1)}% · ${game.home.short} ${prediction.home.toFixed(1)}%`:'Prediction unavailable';},()=>epoch===request);
    if(epoch===request){progress.hidden=true;status.textContent=missing?`${missing} predictions unavailable`:'';}
  } catch(error){if(epoch!==request)return;progress.hidden=true;status.classList.add('error');status.textContent=`Unable to load: ${error.message}`;}
}
setupSeason(document.querySelector('#season'),load);
