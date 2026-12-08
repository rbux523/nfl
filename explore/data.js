const API='https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const CURRENT_SEASON=new Date().getMonth()<6?new Date().getFullYear()-1:new Date().getFullYear();
const initialSeason=(()=>{const year=Number(new URLSearchParams(location.search).get('season'));return year>=2002 && year<=CURRENT_SEASON?year:CURRENT_SEASON;})();
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const logo=team=>team.logo?`<img class="team-logo" src="${escapeHTML(team.logo)}" alt="" loading="lazy">`:'';
function setupSeason(select,onChange) {
  for(let year=CURRENT_SEASON;year>=2002;year--)select.add(new Option(year,year));
  select.value=String(initialSeason);
  const update=()=>{
    const year=Number(select.value);
    document.querySelectorAll('[data-season-link]').forEach(link=>{const url=new URL(link.dataset.seasonLink,location.href);url.searchParams.set('season',year);link.href=url;});
    const url=new URL(location.href);url.searchParams.set('season',year);history.replaceState(null,'',url);
    onChange(year);
  };
  select.addEventListener('change',update);update();
}
async function loadSchedule(year,onProgress=()=>{}) {
  const total=year>=2021?18:17;let done=0;
  const weeks=await Promise.all(Array.from({length:total},(_,i)=>fetch(`${API}/scoreboard?dates=${year}&seasontype=2&week=${i+1}&limit=1000`).then(response=>{if(!response.ok)throw Error(`ESPN returned ${response.status}`);return response.json();}).then(week=>{onProgress(++done,total);return week;})));
  const events=[...new Map(weeks.flatMap((week,index)=>(week.events||[]).filter(e=>e.season?.year===year&&e.season?.type===2).map(e=>[e.id,{...e,scheduleWeek:index+1}]))).values()];
  const teams=new Map(), fixtures=[];
  for(const event of events) {
    const c=event.competitions?.[0], home=c?.competitors?.find(side=>side.homeAway==='home'), away=c?.competitors?.find(side=>side.homeAway==='away'),type=c?.status?.type;
    if(!home||!away||!type)continue;
    for(const side of [home,away]){const t=side.team,id=String(t.id);if(!teams.has(id))teams.set(id,{id,name:t.displayName,short:t.abbreviation,logo:t.logo||t.logos?.[0]?.href,record:{w:0,l:0,t:0},played:[],remaining:[]});}
    const canceled=type.name==='STATUS_CANCELED', finished=type.completed&&!canceled, live=type.state==='in';
    const hs=Number(home.score),as=Number(away.score);
    const fixture={event,home:teams.get(String(home.team.id)),away:teams.get(String(away.team.id)),finished,canceled,live,scores:finished||live?[hs,as]:null};
    if(finished && Number.isFinite(hs) && Number.isFinite(as)) {
      fixture.home.record[hs===as?'t':hs>as?'w':'l']++;fixture.away.record[hs===as?'t':as>hs?'w':'l']++;
      fixture.home.played.push(fixture.away.id);fixture.away.played.push(fixture.home.id);
    } else if(!canceled && (type.state==='pre'||live)) {fixture.home.remaining.push(fixture.away.id);fixture.away.remaining.push(fixture.home.id);}
    fixtures.push(fixture);
  }
  if(teams.size!==32)throw Error('ESPN did not return all 32 teams.');
  return {weeks,events,teams:[...teams.values()],teamById:teams,fixtures};
}
async function loadPredictions(fixtures,onProgress=()=>{},isCurrent=()=>true) {
  const games=fixtures.filter(game=>!game.canceled&&!game.finished), results=new Map();let next=0,missing=0,done=0;
  async function work(){while(next<games.length){const game=games[next++];let prediction=null;
    try {const response=await fetch(`${API}/summary?event=${game.event.id}`);if(response.ok){const c=game.event.competitions[0],home=c.competitors.find(x=>x.homeAway==='home'),away=c.competitors.find(x=>x.homeAway==='away');prediction=parseGamePrediction(await response.json(),game.event,home,away);}}catch{}
    if(!isCurrent())return;
    if(!prediction)missing++;
    results.set(game.event.id,prediction);onProgress(++done,games.length,missing,game,prediction);
  }}
  await Promise.all(Array.from({length:8},work));return {results,missing};
}
function gameDate(event) {
  const competition=event.competitions?.[0], date=new Date(event.date);
  if(!Number.isFinite(date.getTime()))return 'Date and time TBD';
  const timeTbd=competition?.timeValid===false || /\bTBD\b/i.test(competition?.status?.type?.detail||event.status?.type?.detail||'');
  if(timeTbd)return `${date.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric',timeZone:'America/New_York'})} · Time TBD`;
  return date.toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
}
