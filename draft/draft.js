const ALIGNMENT={OAK:['AFC','West'],SD:['AFC','West'],STL:['NFC','West'],JAC:['AFC','South'],ARI:['NFC','West'],ATL:['NFC','South'],BAL:['AFC','North'],BUF:['AFC','East'],CAR:['NFC','South'],CHI:['NFC','North'],CIN:['AFC','North'],CLE:['AFC','North'],DAL:['NFC','East'],DEN:['AFC','West'],DET:['NFC','North'],GB:['NFC','North'],HOU:['AFC','South'],IND:['AFC','South'],JAX:['AFC','South'],KC:['AFC','West'],LV:['AFC','West'],LAC:['AFC','West'],LAR:['NFC','West'],MIA:['AFC','East'],MIN:['NFC','North'],NE:['AFC','East'],NO:['NFC','South'],NYG:['NFC','East'],NYJ:['AFC','East'],PHI:['NFC','East'],PIT:['AFC','North'],SF:['NFC','West'],SEA:['NFC','West'],TB:['NFC','South'],TEN:['AFC','South'],WSH:['NFC','East']};
const status=document.querySelector('#status'),container=document.querySelector('#draft-table');
let request=0, simulationWorker=null, projectionWorker=null, currentResult=null, currentData=null, projection=null, selectedView='current', currentYear=null;
const controls=document.querySelector('#draft-controls'),progress=document.querySelector('#load-progress');
const oddsText=value=>value===null?'—':`${value.toFixed(1)}%`;
function oddsFor(id,key){if(!projection)return null;const i=projection.index.get(id);return projection[key][i]*100/projection.iterations;}
function updateView(){
  controls.querySelectorAll('button').forEach(button=>{button.setAttribute('aria-pressed',String(button.dataset.view===selectedView));button.disabled=button.dataset.view==='projected'&&!projection;});
  if(!currentResult)return;
  if(selectedView==='projected'&&projection)renderProjected();else renderDraft(currentResult,currentYear);
}
controls.addEventListener('click',event=>{const view=event.target.dataset.view;if(!view||event.target.disabled)return;selectedView=view;updateView();});
const recordText=r=>`${r.w}-${r.l}${r.t?`-${r.t}`:''}`;
const percentage=r=>{const n=r.w+r.l+r.t;return n?(r.w+.5*r.t)/n:null;};
const pctText=value=>value===null?'—':value.toFixed(3).replace(/^0/,'');
function opponentRecord(ids,byId) {
  const total={w:0,l:0,t:0};
  for(const id of ids){const record=byId.get(id)?.record;if(!record)return null;total.w+=record.w;total.l+=record.l;total.t+=record.t;}
  return total;
}
async function postseasonGames(year,teamById) {
  const weeks=await Promise.all(Array.from({length:5},(_,i)=>fetch(`${API}/scoreboard?dates=${year}&seasontype=3&week=${i+1}&limit=1000`).then(response=>{if(!response.ok)throw Error('Postseason unavailable');return response.json();})));
  const events=[...new Map(weeks.flatMap(week=>week.events||[]).filter(event=>event.season?.year===year&&event.season?.type===3).map(event=>[event.id,event])).values()];
  return events.flatMap(event=>{
    const c=event.competitions?.[0],type=c?.status?.type,home=c?.competitors?.find(side=>side.homeAway==='home'),away=c?.competitors?.find(side=>side.homeAway==='away');
    if(!home||!away||!teamById.has(String(home.team.id))||!teamById.has(String(away.team.id)))return [];
    const round=event.week?.number;if(!Number.isInteger(round)||round<1)return [];
    const hs=Number(home.score),as=Number(away.score),finished=!!type?.completed&&Number.isFinite(hs)&&Number.isFinite(as)&&hs!==as;
    return [{home:String(home.team.id),away:String(away.team.id),round:Math.min(round,4),finished,winner:finished?(hs>as?String(home.team.id):String(away.team.id)):null}];
  });
}
function draftRows(data,year,postseason,postseasonKnown) {
  const {teams,teamById,fixtures}=data;
  for(const team of teams){const place=ALIGNMENT[team.short];if(!place)throw Error(`Unknown division for ${team.name}`);team.conference=place[0];team.division=`${place[0]} ${place[1]}`;}
  const completed=fixtures.filter(game=>game.finished&&game.scores?.every(Number.isFinite)).map(game=>({a:game.home.id,b:game.away.id,scores:game.scores}));
  const standings=calculateCurrentStandings(teams,completed);
  const remaining=fixtures.some(game=>!game.finished&&!game.canceled);
  const seedCount=year>=2020?7:6;
  const estimatedPlayoff=new Set(standings.conferences.flatMap(conf=>conf.slice(0,seedCount)));
  const postTeams=new Set(postseason.flatMap(game=>[game.home,game.away]));
  const completeField=postTeams.size===seedCount*2;
  const playoff=completeField?postTeams:estimatedPlayoff;
  const finished=postseason.filter(game=>game.finished), latest=Math.max(0,...finished.map(game=>game.round));
  const activeStage=latest?Math.min(latest+1,5):1;
  const stages=new Map(teams.map(team=>[team.id,playoff.has(team.id)?activeStage:0]));
  for(const game of finished){const loser=game.winner===game.home?game.away:game.home;stages.set(loser,game.round);if(game.round===4)stages.set(game.winner,5);}
  const allPlayed=new Map(teams.map(team=>[team.id,[]]));
  for(const game of fixtures){if(!game.finished||!game.scores?.every(Number.isFinite))continue;const [hs,as]=game.scores;allPlayed.get(game.home.id).push({opponent:game.away.id,result:hs===as?'T':hs>as?'W':'L',for:hs,against:as});allPlayed.get(game.away.id).push({opponent:game.home.id,result:hs===as?'T':as>hs?'W':'L',for:as,against:hs});}
  const points=new Map(teams.map(team=>{const games=allPlayed.get(team.id);return [team.id,{for:games.reduce((n,g)=>n+g.for,0),against:games.reduce((n,g)=>n+g.against,0)}];}));
  const combinedRank=(team,sameConference)=>{const population=teams.filter(other=>!sameConference||other.conference===team.conference),own=points.get(team.id);return 2+population.filter(other=>points.get(other.id).for>own.for).length+population.filter(other=>points.get(other.id).against<own.against).length;};
  const roundNames=['Non-playoff','Wild card exit','Divisional exit','Conference exit','Super Bowl runner-up','Super Bowl champion'];
  const rows=teams.map(team=>{const stage=stages.get(team.id),groupLabel=stage===0?roundNames[0]:(!finished.some(game=>game.round===4)&&stage===activeStage)?(remaining?'Playoff position':finished.length?'Still playing':'Playoff team'):roundNames[stage];const opponents=[...team.played,...team.remaining],sos=opponentRecord(opponents,teamById),victories=allPlayed.get(team.id).filter(game=>game.result==='W').map(game=>game.opponent),sov=opponentRecord(victories,teamById),p=points.get(team.id);return {team,stage,groupLabel,record:team.record,winPct:percentage(team.record),sos,sosPct:sos?percentage(sos):null,sov,sovPct:sov?percentage(sov):null,division:standings.divisionRecords.get(team.id),conference:standings.conferenceRecords.get(team.id),points:p.for-p.against,conferenceRank:combinedRank(team,true),leagueRank:combinedRank(team,false),games:allPlayed.get(team.id)};});
  rows.sort((a,b)=>a.stage-b.stage||(a.winPct??Infinity)-(b.winPct??Infinity)||(a.sosPct??Infinity)-(b.sosPct??Infinity)||a.team.name.localeCompare(b.team.name));
  const unresolved=new Set(),groups=[];
  for(const row of rows){const last=groups[groups.length-1];if(last && last[0].stage===row.stage && last[0].winPct===row.winPct && ((last[0].sosPct===null&&row.sosPct===null)||(last[0].sosPct!==null&&row.sosPct!==null&&Math.abs(last[0].sosPct-row.sosPct)<1e-12)))last.push(row);else groups.push([row]);}
  const ordered=groups.flatMap(group=>{
    if(group.length<2)return group;
    if(group[0].winPct===null||group[0].sosPct===null){group.forEach(row=>unresolved.add(row.team.id));return group;}
    const tie=standings.draftTiebreakOrder(group.map(row=>row.team.id),year),lookup=new Map(group.map(row=>[row.team.id,row]));
    tie.unresolved.forEach(id=>unresolved.add(id));return tie.order.map(id=>lookup.get(id));
  });
  const finalBowl=finished.some(game=>game.round===4);
  return {rows:ordered,unresolved,groups,remaining,playoffEstimated:remaining||!completeField,postseasonKnown,finalBowl};
}
function renderDraft(result,year) {
  const {rows,unresolved}=result;
  const body=rows.map((row,index)=>{
    const cell=(label,value,cls='')=>`<td data-label="${label}"${cls?` class="${cls}"`:''}>${value}</td>`;
    return `<tr class="${row.stage!==rows[index-1]?.stage&&index?'draft-stage-start':''}">${cell('Pick',unresolved.has(row.team.id)?'<abbr title="Unresolved tie">T</abbr>':index+1,'draft-pick')}${cell('Team',`${logo(row.team)}<span class="draft-team-full">${escapeHTML(row.team.name)}</span><span class="draft-team-short">${escapeHTML(row.team.short)}</span>`,'draft-team')}${cell('Record',recordText(row.record))}${cell('SOS',pctText(row.sosPct))}${cell('Status',`<span class="draft-status-full">${row.stage?'Playoff':'Non-playoff'}</span><abbr class="draft-status-short" title="${row.stage?'Playoff':'Non-playoff'}">${row.stage?'P':'NP'}</abbr>`)}${year===CURRENT_SEASON?cell('First pick',oddsText(oddsFor(row.team.id,'first')))+cell('Top 3',oddsText(oddsFor(row.team.id,'top3')))+cell('Top 5',oddsText(oddsFor(row.team.id,'top5')))+cell('Top 10',oddsText(oddsFor(row.team.id,'top10'))):''}</tr>`;
  }).join('');
  container.innerHTML=`<div class="draft-table-wrap"><table class="draft-table"><thead><tr><th>Pick</th><th>Team</th><th>Record</th><th>SOS</th><th class="draft-status-heading">Status</th>${year===CURRENT_SEASON?'<th>First pick</th><th>Top 3</th><th>Top 5</th><th>Top 10</th>':''}</tr></thead><tbody>${body}</tbody></table></div><p class="draft-status-key">P = Playoff · NP = Non-playoff</p>`;
}
function renderProjected(){
  const p=projection,n=p.iterations,ordered=currentData.teams.map((team,i)=>({team,i})).sort((a,b)=>p.rankTotal[a.i]-p.rankTotal[b.i]);
  const body=ordered.map(({team,i},position)=>{
    const wins=p.winTotal[i]/n,ties=p.tieTotal[i]/n,losses=p.played[i]-wins-ties;
    const cell=(label,value,cls='')=>`<td data-label="${label}"${cls?` class="${cls}"`:''}>${value}</td>`;
    return `<tr>${cell('Rank',position+1,'draft-pick')}${cell('Team',`${logo(team)}<span class="draft-team-full">${escapeHTML(team.name)}</span><span class="draft-team-short">${escapeHTML(team.short)}</span>`,'draft-team')}${cell('Avg. record',`${wins.toFixed(1)}–${losses.toFixed(1)}${ties>=.05?`–${ties.toFixed(1)}`:''}`)}${cell('Avg. SOS',pctText(p.sosTotal[i]/n))}${cell('Avg. pick',(p.rankTotal[i]/n).toFixed(1))}${cell('First pick',oddsText(oddsFor(team.id,'first')))}${cell('Top 3',oddsText(oddsFor(team.id,'top3')))}${cell('Top 5',oddsText(oddsFor(team.id,'top5')))}${cell('Top 10',oddsText(oddsFor(team.id,'top10')))}</tr>`;
  }).join('');
  container.innerHTML=`<div class="draft-table-wrap"><table class="draft-table"><thead><tr><th>Rank</th><th>Team</th><th>Avg. record</th><th>Avg. SOS</th><th>Avg. pick</th><th>First pick</th><th>Top 3</th><th>Top 5</th><th>Top 10</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
async function simulateDraft(data,epoch){
  const fixtures=data.fixtures.filter(game=>!game.finished&&!game.canceled);
  if(!fixtures.length){
    if(currentResult.rows.slice(0,11).some(row=>currentResult.unresolved.has(row.team.id))){status.textContent='Draft odds are unavailable while a top-10 tiebreaker remains unresolved.';return;}
    const order=new Map(currentResult.rows.map((row,i)=>[row.team.id,i])),rows=new Map(currentResult.rows.map(row=>[row.team.id,row]));
    projection={settled:true,iterations:1,index:new Map(data.teams.map((team,i)=>[team.id,i])),first:data.teams.map(team=>+(order.get(team.id)===0)),top3:data.teams.map(team=>+(order.get(team.id)<3)),top10:data.teams.map(team=>+(order.get(team.id)<10)),top5:data.teams.map(team=>+(order.get(team.id)<5)),rankTotal:data.teams.map(team=>order.get(team.id)+1),winTotal:data.teams.map(team=>team.record.w),tieTotal:data.teams.map(team=>team.record.t),played:data.teams.map(team=>team.record.w+team.record.l+team.record.t),sosTotal:data.teams.map(team=>rows.get(team.id).sosPct||0)};
    status.textContent='Draft positions are set.';updateView();return;
  }
  status.textContent='Loading game predictions…';
  const predictions=await loadPredictions(fixtures,(done,total)=>{if(epoch===request)status.textContent=`Loading game predictions ${done}/${total}…`;},()=>epoch===request);
  if(epoch!==request)return;
  const teams=data.teams.map(({id,name,conference,division})=>({id,name,conference,division}));
  const completed=data.fixtures.filter(g=>g.finished&&g.scores?.every(Number.isFinite)).map(g=>({a:g.home.id,b:g.away.id,scores:g.scores}));
  const remaining=fixtures.map(g=>{const prediction=predictions.results.get(g.event.id);return {a:g.home.id,b:g.away.id,p:prediction?prediction.home/100:.5,tie:prediction?(prediction.tie||0)/100:0};});
  const warning=predictions.missing?` ${predictions.missing} games use 50/50 odds.`:'';
  try{
    simulationWorker=new Worker('../playoff-worker.js?v=10');
    simulationWorker.onerror=()=>{if(epoch===request){progress.hidden=true;status.classList.add('error');status.textContent='Unable to run projections.';}};
    simulationWorker.onmessage=({data:message})=>{
      if(epoch!==request)return;
      if(message.progress!==undefined){const percent=Math.floor(message.progress/message.total*50);progress.hidden=false;progress.value=percent;status.textContent=`Running draft simulations · ${percent}%`;return;}
      simulationWorker.terminate();simulationWorker=null;
      status.textContent=`Calculating draft odds…${warning}`;
      projectionWorker=new Worker('projection-worker.js?v=3');
      projectionWorker.onerror=()=>{if(epoch===request){progress.hidden=true;status.classList.add('error');status.textContent='Unable to calculate draft odds.';}};
      projectionWorker.onmessage=({data:result})=>{
        if(epoch!==request)return;
        if(result.progress!==undefined){const percent=50+Math.floor(result.progress/result.total*50);progress.hidden=false;progress.value=percent;status.textContent=`Running draft simulations · ${percent}%`;return;}
        projectionWorker.terminate();projectionWorker=null;progress.hidden=true;
        projection={...result,index:new Map(teams.map((team,i)=>[team.id,i]))};
        status.textContent=`${result.iterations.toLocaleString()} simulations.${warning}`;updateView();
      };
      projectionWorker.postMessage({teams,completed,remaining,iterations:message.iterations,outcomes:message.outcomes,qualified:message.qualified},[message.outcomes.buffer,message.qualified.buffer]);
    };
    simulationWorker.postMessage({teams,completed,remaining,iterations:100000});
  }catch(error){if(epoch===request){status.classList.add('error');status.textContent=`Projections unavailable: ${error.message}`;}}
}
async function load(year){
  const epoch=++request;simulationWorker?.terminate();projectionWorker?.terminate();simulationWorker=projectionWorker=null;
  progress.hidden=true;progress.value=0;selectedView='current';projection=null;currentResult=null;currentData=null;currentYear=year;
  controls.hidden=year!==CURRENT_SEASON;updateView();status.classList.remove('error');status.textContent='Loading draft order…';container.innerHTML='';
  try{
    const data=await loadSchedule(year);if(epoch!==request)return;
    const complete=!data.fixtures.some(game=>!game.finished&&!game.canceled);let postseason=[],known=true;
    if(complete){try{postseason=await postseasonGames(year,data.teamById);known=postseason.length>0;}catch{known=false;}if(epoch!==request)return;}
    currentData=data;currentResult=draftRows(data,year,postseason,known);updateView();status.textContent='';
    if(year===CURRENT_SEASON)simulateDraft(data,epoch);
  }catch(error){if(epoch!==request)return;status.classList.add('error');status.textContent=`Unable to load: ${error.message}`;}
}
setupSeason(document.querySelector('#season'),load);
