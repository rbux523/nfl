/* ESPN's public scoreboard endpoint is undocumented; see the note in index.html. */
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const CURRENT_SEASON = new Date().getMonth() < 6 ? new Date().getFullYear() - 1 : new Date().getFullYear();
const DIVISIONS = ['AFC East','AFC North','AFC South','AFC West','NFC East','NFC North','NFC South','NFC West'];
const TEAM_ALIGNMENT = {
  OAK:['AFC','AFC West'],SD:['AFC','AFC West'],STL:['NFC','NFC West'],JAC:['AFC','AFC South'],
  ARI:['NFC','NFC West'],ATL:['NFC','NFC South'],BAL:['AFC','AFC North'],BUF:['AFC','AFC East'],CAR:['NFC','NFC South'],CHI:['NFC','NFC North'],CIN:['AFC','AFC North'],CLE:['AFC','AFC North'],DAL:['NFC','NFC East'],DEN:['AFC','AFC West'],DET:['NFC','NFC North'],GB:['NFC','NFC North'],HOU:['AFC','AFC South'],IND:['AFC','AFC South'],JAX:['AFC','AFC South'],KC:['AFC','AFC West'],LV:['AFC','AFC West'],LAC:['AFC','AFC West'],LAR:['NFC','NFC West'],MIA:['AFC','AFC East'],MIN:['NFC','NFC North'],NE:['AFC','AFC East'],NO:['NFC','NFC South'],NYG:['NFC','NFC East'],NYJ:['AFC','AFC East'],PHI:['NFC','NFC East'],PIT:['AFC','AFC North'],SF:['NFC','NFC West'],SEA:['NFC','NFC West'],TB:['NFC','NFC South'],TEN:['AFC','AFC South'],WSH:['NFC','NFC East']
};
const DIVISION_RULES = ['Head-to-head','Division record','Common games','Conference record','Strength of victory','Strength of schedule','Conference points rank','League points rank','Net points, common games','Net points','Net touchdowns','Coin toss'];
const CONFERENCE_RULES = ['Head-to-head','Conference record','Common games (min. 4)','Strength of victory','Strength of schedule','Conference points rank','League points rank','Net points, conference games','Net points','Net touchdowns','Coin toss'];
const state = { teams:new Map(), games:[], unresolved:new Set() };
const $ = selector => document.querySelector(selector);

function pct(w,l,t) { const n = w + l + t; return n ? (w + .5 * t) / n : 0; }
function record(games) { let w=0,l=0,t=0,pf=0,pa=0,td=0; games.forEach(g => { if (g.result === 'W') w++; else if (g.result === 'L') l++; else t++; pf += g.for; pa += g.against; td += g.td || 0; }); return { w,l,t,pct:pct(w,l,t),pf,pa,td }; }
function teamRecord(team, predicate = () => true) { return record(team.games.filter(predicate)); }
function createTeam(raw) {
  if (state.teams.has(String(raw.id))) return state.teams.get(String(raw.id));
  const group = raw.groups || {}; const parent = group.parent || {};
  const [conference, division] = TEAM_ALIGNMENT[raw.abbreviation] || [parent.name || '', group.name || ''];
  return { id:String(raw.id), name:raw.displayName, short:raw.abbreviation, logo:raw.logo || raw.logos?.[0]?.href, conference, division, games:[] };
}
function addGame(event, season) {
  if (event.season?.year !== Number(season) || event.season?.type !== 2) return;
  const competition = event.competitions?.[0];
  if (!competition?.status?.type?.completed || competition.competitors?.length !== 2) return;
  const sides = competition.competitors.map(c => ({ ...c, team:createTeam(c.team) }));
  sides.forEach(s => { if (!state.teams.has(s.team.id)) state.teams.set(s.team.id, s.team); });
  const [one,two] = sides; const oneScore = Number(one.score), twoScore = Number(two.score);
  if (!Number.isFinite(oneScore) || !Number.isFinite(twoScore)) return;
  const game = { id:event.id, date:event.date, a:one.team.id, b:two.team.id, scores:[oneScore,twoScore] };
  [[one,two,0,1],[two,one,1,0]].forEach(([self,other,selfIndex,otherIndex]) => {
    const result = oneScore === twoScore ? 'T' : selfIndex === (oneScore > twoScore ? 0 : 1) ? 'W' : 'L';
    self.team.games.push({ id:game.id, opponent:other.team.id, result, for:game.scores[selfIndex], against:game.scores[otherIndex], td:0 });
  });
  state.games.push(game);
}
function opponents(team) { return new Set(team.games.map(g => g.opponent)); }
function commonOpponents(teams) { return teams.map(opponents).reduce((shared, set) => new Set([...shared].filter(id => set.has(id)))); }
function vsSet(team, ids) { return teamRecord(team, g => ids.has(g.opponent)); }
function opponentPercentage(team, useVictoriesOnly = false) {
  const seen = team.games.filter(g => !useVictoriesOnly || g.result === 'W').map(g => state.teams.get(g.opponent));
  let w=0,l=0,t=0; seen.forEach(opponent => { const r = teamRecord(opponent); w+=r.w; l+=r.l; t+=r.t; }); return pct(w,l,t);
}
function pointRankValue(team, scope) {
  const population = [...state.teams.values()].filter(t => scope === 'league' || t.conference === team.conference);
  const own = teamRecord(team);
  const scoredRank = population.filter(other => teamRecord(other).pf > own.pf).length + 1;
  const allowedRank = population.filter(other => teamRecord(other).pa < own.pa).length + 1;
  return -(scoredRank + allowedRank); // lower combined rank is better
}
function headToHeadScore(team, tied, requireSweep = false) {
  const games = team.games.filter(g => tied.some(other => other.id === g.opponent));
  if (tied.length === 2) return games.length ? record(games).pct : null;
  if (!requireSweep) return record(games).pct;
  // In a multi-club Wild Card tie, this test only applies when a club swept every other tied club.
  return games;
}
function criteria(tied, mode) {
  const common = commonOpponents(tied);
  const commonOK = common.size && tied.every(team => team.games.filter(g => common.has(g.opponent)).length >= (mode === 'division' ? 1 : 4));
  const sweep = mode === 'conference' && tied.length > 2 ? (() => {
    const wins = tied.filter(t => tied.filter(o => o.id !== t.id).every(o => t.games.some(g => g.opponent === o.id) && t.games.filter(g => g.opponent === o.id).every(g => g.result === 'W')));
    const losses = tied.filter(t => tied.filter(o => o.id !== t.id).every(o => t.games.some(g => g.opponent === o.id) && t.games.filter(g => g.opponent === o.id).every(g => g.result === 'L')));
    return wins.length || losses.length ? t => wins.length ? Number(wins.includes(t)) : Number(!losses.includes(t)) : null;
  })() : null;
  const regular = mode === 'division'
    ? [
        t => headToHeadScore(t,tied),
        t => vsSet(t,new Set([...state.teams.values()].filter(other => other.division === t.division && other.id !== t.id).map(other=>other.id))).pct,
        commonOK ? t => vsSet(t,common).pct : null,
        t => teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference).pct,
      ]
    : [tied.length === 2 ? t => headToHeadScore(t,tied,true) : sweep, t => teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference).pct, commonOK ? t => vsSet(t,common).pct : null];
  return [...regular.filter(Boolean),
    t => opponentPercentage(t,true), t => opponentPercentage(t),
    t => pointRankValue(t,'conference'), t => pointRankValue(t,'league'),
    mode === 'division' && commonOK ? t => { const r=vsSet(t,common); return r.pf-r.pa; } : null,
    mode === 'conference' ? t => { const r=teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference); return r.pf-r.pa; } : null,
    t => { const r=teamRecord(t); return r.pf-r.pa; },
    // Net touchdowns require complete scoring data; leave ties unresolved rather than guess.
  ].filter(Boolean);
}
function resolveTie(teams, mode) {
  if (teams.length < 2) return teams;
  // Only one team advances at a time; restart the procedure for the rest.
  function winner(candidates) {
    if (candidates.length === 1) return candidates[0];
    for (const measure of criteria(candidates, mode)) {
      const values = candidates.map(measure);
      if (values.some(value => value == null)) continue;
      const best = Math.max(...values);
      const remaining = candidates.filter((_, i) => Math.abs(values[i] - best) < 1e-8);
      if (remaining.length < candidates.length) return winner(remaining);
    }
    candidates.forEach(team => state.unresolved.add(team.id));
    return [...candidates].sort((a,b) => a.name.localeCompare(b.name))[0];
  }
  const first = winner(teams);
  return [first, ...resolveTie(teams.filter(t => t.id !== first.id), mode)];
}
function rank(teams, mode) {
  const primary = new Map(); teams.forEach(t => { const key=teamRecord(t).pct.toFixed(8); (primary.get(key) || primary.set(key,[]).get(key)).push(t); });
  return [...primary.entries()].sort((a,b)=>Number(b[0])-Number(a[0])).flatMap(([,tied]) => resolveTie(tied,mode));
}
function row(team, position, leader = false, divisionChances = null) {
  const r=teamRecord(team), conf=teamRecord(team,g=>state.teams.get(g.opponent)?.conference===team.conference), div=teamRecord(team,g=>state.teams.get(g.opponent)?.division===team.division);
  const chance=divisionChances?.get(team.id);
  const chanceLabel=chance===0?'&lt;0.1%':chance===100?'&gt;99.9%':`${chance?.toFixed(1)}%`;
  return `<tr class="${leader?'leader':''}"><td class="rank">${position}</td><td class="team">${team.logo ? `<img class="team-logo" src="${team.logo}" alt="" loading="lazy">` : ''}<abbr title="${team.name}">${team.short}</abbr> ${team.name.replace(/^.*?\s/, '')}</td><td>${r.w}-${r.l}${r.t?`-${r.t}`:''}</td><td>${r.pct.toFixed(3).replace(/^0/,'')}</td><td>${conf.w}-${conf.l}${conf.t?`-${conf.t}`:''}</td><td>${div.w}-${div.l}${div.t?`-${div.t}`:''}</td><td>${r.pf-r.pa > 0 ? '+' : ''}${r.pf-r.pa}</td>${divisionChances ? `<td>${chanceLabel}</td>` : ''}</tr>`;
}
function table(title, teams, rules, leaders = new Set(), divisionChances = null) {
  return `<article class="standing-card"><div class="card-title"><h3>${title}</h3><span>${teams.length} teams</span></div><div class="table-wrap"><table><thead><tr><th>#</th><th>Team</th><th>W-L</th><th>Pct</th><th>Conf</th><th>Div</th><th>Diff</th>${divisionChances ? '<th title="Simulated chance to win the division">Win div</th>' : ''}</tr></thead><tbody>${teams.map((team,i)=>row(team,i+1,leaders.has(team.id),divisionChances)).join('')}</tbody></table></div></article>`;
}
function renderDivisionStandings(teams, divisionChances = null) {
  $('#division-standings').innerHTML=DIVISIONS.map(division => { const divisionTeams=teams.filter(t=>t.division===division); const ordered=rank(divisionTeams,'division'); return table(division,ordered,DIVISION_RULES,new Set(ordered.slice(0,1).map(t=>t.id)),divisionChances); }).join('');
}
function playoffOrder(teams, mode) {
  const remaining = [...teams], ordered = [];
  while (remaining.length) {
    const bestPct = Math.max(...remaining.map(t => teamRecord(t).pct));
    let tied = remaining.filter(t => Math.abs(teamRecord(t).pct - bestPct) < 1e-8);
    if (mode === 'wildcard' && tied.length > 1) {
      const divisions = new Map();
      tied.forEach(t => { if (!divisions.has(t.division)) divisions.set(t.division, []); divisions.get(t.division).push(t); });
      if (divisions.size === 1) tied = [rank(tied, 'division')[0]];
      else tied = [...divisions.values()].map(group => rank(group, 'division')[0]);
    }
    const selected = tied.length === 1 ? tied[0] : resolveTie(tied, 'conference')[0];
    ordered.push(selected);
    remaining.splice(remaining.indexOf(selected), 1);
  }
  return ordered;
}
function logoFor(team) {
  const logo=team?.logo || team?.logos?.[0]?.href;
  return logo ? `<img class="team-logo" src="${logo}" alt="" loading="lazy">` : '';
}
function playoffCard(conference, teams, season, odds = null) {
  const champions = DIVISIONS.filter(d => d.startsWith(conference)).map(d => rank(teams.filter(t => t.division === d), 'division')[0]).filter(Boolean);
  const championIds = new Set(champions.map(t => t.id));
  const seeds = [...playoffOrder(champions, 'champion'), ...playoffOrder(teams.filter(t => !championIds.has(t.id)), 'wildcard')];
  const count = season >= 2020 ? 7 : 6;
  const qualifiers = seeds.slice(0, count);
  const bye = seed => `<li><span>${seed} bye</span><strong>${logoFor(qualifiers[seed-1])}${qualifiers[seed-1]?.short || '—'}</strong></li>`;
  const matchup = (home, away) => `<li><span>${away} at ${home}</span><strong>${logoFor(qualifiers[away-1])}${qualifiers[away-1]?.short || '—'} at ${logoFor(qualifiers[home-1])}${qualifiers[home-1]?.short || '—'}</strong></li>`;
  const inHunt = odds ? seeds.slice(count).filter(t => odds.get(t.id) > 1) : [];
  const longShots = odds ? seeds.slice(count).filter(t => odds.get(t.id) <= 1) : [];
  const displayed = odds ? [...qualifiers, ...inHunt, ...longShots] : seeds;
  const rows=displayed.map((t,i) => {
    const r=teamRecord(t), chance=odds?.get(t.id);
    const pctLabel=chance===0 ? '&lt;0.1%' : chance===100 ? '&gt;99.9%' : `${chance?.toFixed(1)}%`;
    return `<li class="${i===count-1?'playoff-cutoff':''} ${inHunt.length && i===count+inHunt.length?'long-shot-start':''}"><span class="seed-number">${seeds.indexOf(t)+1}</span>${logoFor(t)}<span class="seed-team">${t.name}<small>${i < 4 ? 'Division leader' : i < count ? 'Wild card' : !odds ? 'Outside playoff spots' : i < count+inHunt.length ? 'In the hunt' : 'Effectively eliminated'}</small></span><span class="playoff-record">${r.w}-${r.l}${r.t ? `-${r.t}` : ''}</span>${odds ? `<strong class="playoff-chance" aria-label="${pctLabel.replace(/&lt;/g,'less than ').replace(/&gt;/g,'greater than ')} chance to make the playoffs">${pctLabel}<small>playoffs</small></strong>` : ''}</li>`;
  }).join('');
  return `<article class="standing-card playoff-card" data-conference="${conference}"><div class="card-title"><h3>${conference} playoff picture</h3></div><ol class="seed-list">${rows}</ol><div class="matchups"><h4>Wild card round</h4><ul>${bye(1)}${count === 7 ? matchup(2,7) : bye(2)}${matchup(3,6)}${matchup(4,5)}</ul></div>${odds && longShots.length ? `<p class="criteria">Effectively eliminated: 1% or less, not officially eliminated.</p>` : ''}</article>`;
}
function scheduleStrength(team, opponentIds) {
  let w=0, l=0, t=0;
  for (const id of opponentIds) {
    const opponent=state.teams.get(id);
    if (!opponent) return {games:opponentIds.length, w:0, l:0, t:0, pct:null};
    const r=teamRecord(opponent); w+=r.w; l+=r.l; t+=r.t;
  }
  return {games:opponentIds.length, w, l, t, pct:w+l+t ? pct(w,l,t) : null};
}
function renderScheduleStrength(events, season, projection = null) {
  const remaining=new Map([...state.teams.keys()].map(id=>[id,[]]));
  for (const event of events) {
    if(event.season?.year!==Number(season) || event.season?.type!==2) continue;
    const c=event.competitions?.[0], type=c?.status?.type;
    if(!c || !type || type.completed || !['pre','in'].includes(type.state) || c.competitors?.length!==2) continue;
    const [a,b]=c.competitors.map(side=>String(side.team.id));
    if(remaining.has(a)) remaining.get(a).push(b);
    if(remaining.has(b)) remaining.get(b).push(a);
  }
  const teams=[...state.teams.values()];
  const full=team=>[...team.games.map(g=>g.opponent),...remaining.get(team.id)];
  const projectedStrength=ids=>{
    let w=0,l=0;
    for(const id of ids) {
      const opponent=state.teams.get(id), wins=projection?.get(id);
      if(!opponent || !Number.isFinite(wins)) return {games:ids.length,pct:null};
      const total=opponent.games.length+(remaining.get(id)?.length || 0);
      w+=wins; l+=total-wins;
    }
    return {games:ids.length,w,l,pct:w+l ? w/(w+l) : null};
  };
  const card=(key, title, getStats, projected=false)=>{
    const ranked=teams.map(team=>({team,stats:getStats(team)})).sort((a,b)=>{
      if(a.stats.pct===null || b.stats.pct===null) return (a.stats.pct===null)-(b.stats.pct===null) || a.team.name.localeCompare(b.team.name);
      return b.stats.pct-a.stats.pct || a.team.name.localeCompare(b.team.name);
    });
    return `<article class="standing-card strength-card" data-strength="${key}"><div class="card-title"><h3>${title}</h3><span>Hardest first</span></div><div class="table-wrap"><table><thead><tr><th>#</th><th>Team</th><th>Games</th><th>${projected?'Avg opp. record':'Opp. record'}</th><th>Opp. win %</th></tr></thead><tbody>${ranked.map(({team,stats},i)=>{
      const opponentRecord=stats.pct===null?'—':projected?`${stats.w.toFixed(1)}–${stats.l.toFixed(1)}`:`${stats.w}-${stats.l}${stats.t?`-${stats.t}`:''}`;
      return `<tr><td class="rank">${stats.pct===null?'—':i+1}</td><td class="team">${logoFor(team)}${team.name}</td><td>${stats.games}</td><td>${opponentRecord}</td><td>${stats.pct===null?'—':`${(stats.pct*100).toFixed(1)}%`}</td></tr>`;
    }).join('')}</tbody></table>${projected?'<p class="criteria">Average simulated opponent records; ties count as half a win.</p>':''}</div></article>`;
  };
  const projectedCard=Number(season)!==CURRENT_SEASON ? '' : projection ? card('projected','Projected full schedule',team=>projectedStrength(full(team)),true) : `<article class="standing-card strength-card" data-strength="projected"><div class="card-title"><h3>Projected full schedule</h3><span>Hardest first</span></div><p id="strength-projection-status" class="criteria">${Number(season)===CURRENT_SEASON ? 'Available after playoff simulations finish.' : 'Simulation projections are available for the current season.'}</p></article>`;
  const hasRemaining=[...remaining.values()].some(games=>games.length>0);
  const fullLabel=Number(season)===CURRENT_SEASON ? 'Full schedule · current records' : 'Full schedule · final records';
  $('#schedule-strength-tables').innerHTML=card('current','Schedule played',team=>scheduleStrength(team,team.games.map(g=>g.opponent)))+(hasRemaining?card('remaining','Remaining schedule',team=>scheduleStrength(team,remaining.get(team.id))):'')+card('overall',fullLabel,team=>scheduleStrength(team,full(team)))+projectedCard;
  $('[data-strength-choice="remaining"]').hidden=!hasRemaining;
  if ((!hasRemaining && selectedStrength==='remaining') || (Number(season)!==CURRENT_SEASON && selectedStrength==='projected')) selectedStrength='current';
  showScheduleStrength(selectedStrength);
}
let selectedStrength='current';
function showScheduleStrength(choice) {
  selectedStrength=choice;
  document.querySelectorAll('[data-strength-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.strengthChoice===choice)));
  document.querySelectorAll('#schedule-strength-tables [data-strength]').forEach(card=>{card.hidden=card.dataset.strength!==choice;});
}
document.querySelectorAll('[data-strength-choice]').forEach(button=>button.addEventListener('click',()=>showScheduleStrength(button.dataset.strengthChoice)));
let selectedPlayoffConference='AFC';
function showPlayoffConference(conference) {
  selectedPlayoffConference=conference;
  document.querySelectorAll('[data-conference-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.conferenceChoice===conference)));
  document.querySelectorAll('#playoff-picture [data-conference], #projected-standings [data-conference]').forEach(card=>{card.hidden=card.dataset.conference!==conference;});
}
document.querySelectorAll('[data-conference-choice]').forEach(button=>button.addEventListener('click',()=>showPlayoffConference(button.dataset.conferenceChoice)));
let selectedSeedConference='AFC';
function showSeedConference(conference) {
  selectedSeedConference=conference;
  document.querySelectorAll('[data-seed-conference]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.seedConference===conference)));
  document.querySelectorAll('#seed-odds [data-conference]').forEach(card=>{card.hidden=card.dataset.conference!==conference;});
}
document.querySelectorAll('[data-seed-conference]').forEach(button=>button.addEventListener('click',()=>showSeedConference(button.dataset.seedConference)));
function render() {
  const teams=[...state.teams.values()];
  $('#playoff-picture').innerHTML = ['AFC','NFC'].map(conference => playoffCard(conference, teams.filter(t => t.conference === conference), Number($('#season').value))).join('');
  renderDivisionStandings(teams);
  showPlayoffConference(selectedPlayoffConference);
  if (state.unresolved.size) $('#playoff-picture').insertAdjacentHTML('afterbegin', '<p class="error playoff-warning">Some ties need official resolution; alphabetical order is shown.</p>');
}
// Share each ESPN summary request between the schedule and playoff simulator.
let predictionCache = new Map();
function getPrediction(event) {
  if (!predictionCache.has(event.id)) predictionCache.set(event.id, (async () => {
    const competition=event.competitions?.[0];
    const home=competition?.competitors?.find(c=>c.homeAway==='home');
    const away=competition?.competitors?.find(c=>c.homeAway==='away');
    if (!home || !away) return null;
    try {
      const response=await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${event.id}`);
      if(!response.ok) return null;
      const predictor=(await response.json()).predictor;
      const hp=Number(predictor?.homeTeam?.gameProjection), ap=Number(predictor?.awayTeam?.gameProjection);
      if (!predictor || String(predictor.homeTeam?.id)!==String(home.team.id) || String(predictor.awayTeam?.id)!==String(away.team.id) || !Number.isFinite(hp) || !Number.isFinite(ap) || hp<0 || ap<0 || hp+ap<99 || hp+ap>100.1) return null;
      return {home:hp,away:ap};
    } catch { return null; }
  })());
  return predictionCache.get(event.id);
}
let scheduleCache;
function getWeeks(season) {
  if (!scheduleCache) scheduleCache=Promise.all(Array.from({length:Number(season)>=2021?18:17}, (_,i) => fetch(`${ESPN}?dates=${season}&seasontype=2&week=${i+1}&limit=1000`).then(r => { if (!r.ok) throw new Error('Schedule unavailable'); return r.json(); })));
  return scheduleCache;
}
function scheduleDate(event) {
  const competition=event.competitions?.[0], date=new Date(event.date);
  if (!Number.isFinite(date.getTime())) return 'Date and time TBD';
  const timeTbd=competition?.timeValid === false || /\bTBD\b/i.test(competition?.status?.type?.detail || event.status?.type?.detail || '');
  if (timeTbd) return `${date.toLocaleDateString([], {month:'short',day:'numeric',timeZone:'America/New_York'})} · Time TBD`;
  return date.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
}
async function loadWeeklySchedule(season, request) {
  const status=$('#schedule-status'), container=$('#weekly-schedule');
  status.textContent='Loading weekly schedule…'; container.innerHTML=''; $('#schedule-week').disabled=true; $('#schedule-week').innerHTML='<option>Loading…</option>';
  try {
    const weeks=await getWeeks(season);
    if(request!==seasonRequest)return;
    const weeksWithGames=weeks.map(week=>(week.events || []).filter(e=>e.season?.year===Number(season) && e.season?.type===2).sort((a,b)=>a.date.localeCompare(b.date)));
    const liveWeek=weeksWithGames.findIndex(games=>games.some(e=>e.competitions?.[0]?.status?.type?.state==='in'));
    const upcomingWeek=weeksWithGames.findIndex(games=>games.some(e=>e.competitions?.[0]?.status?.type?.state==='pre'));
    const selectedWeek=liveWeek>=0 ? liveWeek : upcomingWeek>=0 ? upcomingWeek : weeksWithGames.reduce((last,games,index)=>games.length ? index : last,0);
    const selector=$('#schedule-week');
    selector.innerHTML=weeksWithGames.map((_,index)=>`<option value="${index}">Week ${index+1}</option>`).join('');
    selector.value=String(selectedWeek); selector.disabled=false;
    const upcoming=[];
    let total=0;
    container.innerHTML=weeksWithGames.map((games,index)=>{
      total+=games.length;
      return `<section class="standing-card week-card" data-week="${index}"${index===selectedWeek?'':' hidden'}><div class="card-title"><h3>Week ${index+1}</h3><span>${games.length} games</span></div><div>${games.map(e=>{
        const c=e.competitions?.[0], away=c?.competitors?.find(t=>t.homeAway==='away'),home=c?.competitors?.find(t=>t.homeAway==='home');
        if(!home || !away)return '';
        const type=c.status?.type, canceled=type?.name==='STATUS_CANCELED', completed=type?.completed;
        const live=type?.state==='in';
        const when=canceled ? 'Canceled' : completed ? 'Final' : live ? (type.shortDetail || 'In progress') : scheduleDate(e);
        const result=completed || live ? `${away.team.abbreviation} ${away.score} · ${home.team.abbreviation} ${home.score}` : canceled ? 'Canceled' : 'Loading…';
        if(!completed && !canceled && !live)upcoming.push(e);
        return `<div class="schedule-game"><div class="game-meta">${when}</div><div class="game-matchup"><span>${logoFor(away.team)}${away.team.abbreviation} <small>at</small> ${logoFor(home.team)}${home.team.abbreviation}</span><span class="game-prediction" id="prediction-${e.id}">${result}</span></div></div>`;
      }).join('')}</div></section>`;
    }).join('');
    let next=0, done=0, missing=0;
    async function fetchNext(){while(next<upcoming.length){
      const event=upcoming[next++], prediction=await getPrediction(event);
      if(request!==seasonRequest)return;
      const c=event.competitions[0].competitors, away=c.find(t=>t.homeAway==='away'), home=c.find(t=>t.homeAway==='home');
      const node=document.getElementById(`prediction-${event.id}`);
      if(node) node.textContent=prediction ? `${away.team.abbreviation} ${prediction.away.toFixed(1)}% · ${home.team.abbreviation} ${prediction.home.toFixed(1)}%` : 'Prediction unavailable';
      if(!prediction)missing++; done++;
      status.textContent=`Loading matchup predictions… ${done} of ${upcoming.length}`;
    }}
    await Promise.all(Array.from({length:8},fetchNext));
    if(request===seasonRequest)status.textContent=missing ? `${missing} predictions unavailable` : '';
  } catch(error) {if(request===seasonRequest) status.textContent='Weekly schedule unavailable. Please try again later.';}
}
$('#schedule-week').addEventListener('change',event=>{
  $('#weekly-schedule').querySelectorAll('[data-week]').forEach(week=>{week.hidden=week.dataset.week!==event.target.value;});
});
let scenarioData = null;
const scenarioSelections = new Map();
const selectedScenarioSeeds = new Set([1,2,3,4,5,6,7]);
function scenarioRecords(team, games, selections) {
  const current=teamRecord(team);
  let wins=current.w, losses=current.l;
  for(const [index,result] of selections) {
    const game=games[index];
    if(!game || (game.a!==team.id && game.b!==team.id)) continue;
    if((game.a===team.id && result===1) || (game.b===team.id && result===-1)) wins++;
    else losses++;
  }
  const format=(w,l)=>`${w}–${l}${current.t ? `–${current.t}` : ''}`;
  return {current:format(current.w,current.l), selected:format(wins,losses)};
}
function updateScenarioOdds() {
  if (!scenarioData) return;
  const {teams, games, outcomes, qualified, iterations}=scenarioData;
  const teamIndex=teams.findIndex(t=>t.id===$('#scenario-team').value);
  if(teamIndex<0)return;
  const records=scenarioRecords(teams[teamIndex],games,scenarioSelections);
  const teamPicks=[...scenarioSelections.keys()].filter(index=>games[index]?.a===teams[teamIndex].id || games[index]?.b===teams[teamIndex].id).length;
  $('#scenario-record').innerHTML=`<span>Current record <strong>${records.current}</strong></span>${teamPicks ? `<span>With selected results <strong>${records.selected}</strong></span>` : ''}`;
  const indexes=[...$('#scenario-games').querySelectorAll('[data-scenario-game]')].map(el=>Number(el.dataset.scenarioGame));
  const stats=new Map(indexes.map(i=>[i, {base:0,baseMade:0,home:0,homeMade:0,away:0,awayMade:0}]));
  let matches=0, made=0;
  const seedMatches=Array(7).fill(0);
  for(let run=0;run<iterations;run++) {
    const offset=run*games.length, seed=qualified[run*teams.length+teamIndex], qualifiedTeam=Number(selectedScenarioSeeds.has(seed));
    let failures=0, failedIndex=-1;
    for(const [gameIndex,result] of scenarioSelections) {
      if(outcomes[offset+gameIndex]!==result){failures++;failedIndex=gameIndex;if(failures>1)break;}
    }
    if(!failures){matches++;made+=qualifiedTeam;if(seed)seedMatches[seed-1]++;}
    if(failures>1)continue;
    for(const index of indexes) {
      if(failures && failedIndex!==index)continue;
      const stat=stats.get(index), outcome=outcomes[offset+index];
      stat.base++;stat.baseMade+=qualifiedTeam;
      if(outcome===1){stat.home++;stat.homeMade+=qualifiedTeam;}
      else if(outcome===-1){stat.away++;stat.awayMade+=qualifiedTeam;}
    }
  }
  const hasSeeds=selectedScenarioSeeds.size>0;
  $('#scenario-odds').textContent=matches && hasSeeds ? `${(100*made/matches).toFixed(1)}%` : '—';
  const selected=[...selectedScenarioSeeds].sort((a,b)=>a-b).map(seed=>`${seed}${seed===1?'st':seed===2?'nd':seed===3?'rd':'th'}`);
  const selectedLabel=selected.length===1 ? selected[0] : selected.length===2 ? selected.join(' or ') : `${selected.slice(0,-1).join(', ')}, or ${selected[selected.length-1]}`;
  $('#scenario-odds-label').textContent=selectedScenarioSeeds.size===7 ? 'chance to make the playoffs' : hasSeeds ? `chance of the ${selectedLabel} seed` : 'select at least one seed';
  $('#scenario-seeds').innerHTML=`<div class="scenario-seed-heading"><h3>Include seeds</h3><button type="button" class="scenario-seed-all" data-seed-all>${hasSeeds ? 'Unselect all' : 'Select all'}</button></div><div class="scenario-seed-grid">${seedMatches.map((count,i)=>`<button type="button" data-seed-choice="${i+1}" aria-pressed="${selectedScenarioSeeds.has(i+1)}"><span>Seed ${i+1}</span><strong>${matches ? `${(100*count/matches).toFixed(1)}%` : '—'}</strong></button>`).join('')}</div>`;
  $('#scenario-sample').textContent=matches ? `${matches.toLocaleString()} matching simulations.${matches<100 ? ' Small sample: estimate may be unstable.' : ''}` : 'No matching simulations. Clear a pick to see an estimate.';
  for(const index of indexes) {
    const stat=stats.get(index), baseline=stat.base ? stat.baseMade/stat.base : null;
    for(const [result,key] of [[-1,'away'],[1,'home']]) {
      const button=$(`#scenario-games button[data-game="${index}"][data-result="${result}"]`);
      const count=stat[key], chance=count && hasSeeds ? stat[key+'Made']/count : null;
      const delta=chance===null || baseline===null ? null : (chance-baseline)*100;
      const selected=scenarioSelections.get(index)===result;
      button.setAttribute('aria-pressed',String(selected));
      button.classList.toggle('selected',selected);
      button.style.setProperty('--heat',delta===null ? '0' : Math.min(Math.abs(delta)/6,1).toFixed(3));
      button.dataset.heat=delta===null ? 'none' : delta>0.05 ? 'good' : delta<-.05 ? 'bad' : 'neutral';
      button.querySelector('.scenario-preview').textContent=!hasSeeds ? 'Select a seed' : chance===null ? 'No matches' : `${(chance*100).toFixed(1)}% ${selectedScenarioSeeds.size===7 ? 'playoffs' : 'seed odds'}`;
      button.querySelector('.scenario-delta').textContent=delta===null ? '' : `${delta>0?'+':''}${delta.toFixed(1)} pts${count<100 ? ' · low sample' : ''}`;
      button.setAttribute('aria-label',`${button.dataset.teamName} wins: ${!hasSeeds ? 'select at least one seed' : chance===null ? 'no matching simulations' : `${(chance*100).toFixed(1)}% ${selectedScenarioSeeds.size===7 ? 'playoff' : 'selected-seed'} chance, ${delta>0?'+':''}${delta.toFixed(1)} percentage points`}`);
      button.title=!hasSeeds ? 'Select at least one seed' : chance===null ? 'No matching simulated seasons' : `Based on ${count.toLocaleString()} matching simulated seasons`;
    }
  }
  $('#scenario-reset').disabled=scenarioSelections.size===0;
}
function renderScenarioTeam() {
  if(!scenarioData)return;
  const {teams,games,events}=scenarioData, team=teams.find(t=>t.id===$('#scenario-team').value);
  if(!team)return;
  const ordered=games.map((game,index)=>({game,index,event:events[index]})).sort((a,b)=>(a.event.week?.number || 99)-(b.event.week?.number || 99) || a.event.date.localeCompare(b.event.date));
  const weeks=new Map();
  ordered.forEach(item=>{const week=item.event.week?.number || 'TBD'; if(!weeks.has(week))weeks.set(week,[]); weeks.get(week).push(item);});
  $('#scenario-games-controls').hidden=!ordered.length;
  $('#scenario-games').innerHTML=ordered.length ? `<p class="scenario-hint">Pick winners across the league. Picks stack; tap again to clear.</p>${[...weeks.entries()].map(([week,items])=>`<section class="scenario-week"><h4>${week==='TBD'?'Week TBD':`Week ${week}`}</h4><div class="scenario-week-games">${items.map(({game,index})=>{
    const away=teams.find(t=>t.id===game.b), home=teams.find(t=>t.id===game.a);
    const option=(t,result,p) => `<button type="button" class="scenario-pick" data-game="${index}" data-result="${result}" data-team-name="${t.name}" aria-pressed="false" aria-label="${t.name} wins">${logoFor(t)}<span class="scenario-pick-team"><strong>${t.short}</strong><small>${result===-1?'Away':'Home'} · ${game.predictionAvailable ? `${(p*100).toFixed(1)}% win` : 'Odds unavailable'}</small></span><span class="scenario-pick-impact"><strong class="scenario-preview">—</strong><small class="scenario-delta"></small></span></button>`;
    return `<div class="scenario-game" data-scenario-game="${index}"><div class="scenario-matchup">${option(away,-1,game.awayP)}${option(home,1,game.p)}</div></div>`;
  }).join('')}</div></section>`).join('')}` : '<p class="playoff-intro">No remaining games.</p>';
  updateScenarioOdds();
}
function setupScenarios(data,teams,games,events) {
  scenarioData={teams,games,events,outcomes:data.outcomes,qualified:data.qualified,seedCounts:data.seedCounts,iterations:data.iterations};
  const select=$('#scenario-team');
  select.innerHTML=[...teams].sort((a,b)=>a.name.localeCompare(b.name)).map(t=>`<option value="${t.id}">${t.name}</option>`).join('');
  select.value=teams.find(t=>t.short==='SEA')?.id || select.value;
  select.disabled=false;
  $('#team-picker-options').innerHTML=[...teams].sort((a,b)=>a.name.localeCompare(b.name)).map(t=>`<button type="button" data-team="${t.id}">${logoFor(t)}<span>${t.name}</span></button>`).join('');
  $('#team-picker').classList.remove('is-disabled');
  updateTeamPicker();
  renderScenarioTeam();
  setupSeedScenarios();
}
function updateTeamPicker() {
  const team=scenarioData?.teams.find(t=>t.id===$('#scenario-team').value);
  if(team) $('#team-picker-summary').innerHTML=`${logoFor(team)}<span>${team.name}</span>`;
}
$('#team-picker-options').addEventListener('click',event=>{
  const button=event.target.closest('button[data-team]');
  if(!button || !scenarioData)return;
  $('#scenario-team').value=button.dataset.team;
  $('#team-picker').open=false;
  updateTeamPicker();
  renderScenarioTeam();
  $('#team-picker-summary').focus();
});
$('#team-picker').addEventListener('toggle',()=>{ if(!scenarioData) $('#team-picker').open=false; });
$('#scenario-team').addEventListener('change',()=>{updateTeamPicker();renderScenarioTeam();});
$('#scenario-seeds').addEventListener('click',event=>{
  if(!scenarioData)return;
  const allButton=event.target.closest('button[data-seed-all]');
  if(allButton) {
    if(selectedScenarioSeeds.size) selectedScenarioSeeds.clear();
    else [1,2,3,4,5,6,7].forEach(seed=>selectedScenarioSeeds.add(seed));
    updateScenarioOdds();
    $('#scenario-seeds button[data-seed-all]').focus();
    return;
  }
  const button=event.target.closest('button[data-seed-choice]');
  if(!button)return;
  const seed=Number(button.dataset.seedChoice);
  if(selectedScenarioSeeds.has(seed))selectedScenarioSeeds.delete(seed);
  else selectedScenarioSeeds.add(seed);
  updateScenarioOdds();
  $(`#scenario-seeds button[data-seed-choice="${seed}"]`).focus();
});
$('#scenario-games').addEventListener('click',event=>{
  const button=event.target.closest('button[data-game]');
  if(!button)return;
  const index=Number(button.dataset.game), result=Number(button.dataset.result);
  if(scenarioSelections.get(index)===result)scenarioSelections.delete(index);
  else scenarioSelections.set(index,result);
  updateScenarioOdds();
});
$('#scenario-reset').addEventListener('click',()=>{
  scenarioSelections.clear();
  updateScenarioOdds();
});
const seedScenarioSelections=new Map();
function updateSeedScenario() {
  if(!scenarioData)return;
  const {teams,games,outcomes,qualified,seedCounts,iterations}=scenarioData;
  const conference=$('#seed-scenario-conference').value, seed=Number($('#seed-scenario-seed').value);
  const indexes=teams.map((team,i)=>team.conference===conference?i:-1).filter(i=>i>=0);
  const counts=Array(teams.length).fill(0);
  let matches=0;
  for(let run=0;run<iterations;run++) {
    const offset=run*games.length;
    let match=true;
    for(const [game,result] of seedScenarioSelections) if(outcomes[offset+game]!==result){match=false;break;}
    if(!match)continue;
    matches++;
    for(const i of indexes) if(qualified[run*teams.length+i]===seed)counts[i]++;
  }
  $('#seed-scenario-status').textContent=matches ? `${matches.toLocaleString()} matching simulations${matches<100?' · Small sample; estimates may be unstable':''}. ${seedScenarioSelections.size?'Changes are compared with no picks.':''}` : 'No matching simulations. Clear a game pick to see odds.';
  const rows=indexes.map(i=>({team:teams[i],chance:matches?counts[i]/matches:null,base:seedCounts[i][seed-1]/iterations})).filter(x=>x.chance!==null && x.chance>.01).sort((a,b)=>b.chance-a.chance || a.team.name.localeCompare(b.team.name));
  $('#seed-scenario-teams').innerHTML=matches ? `<h3 class="seed-scenario-heading">${conference} · Seed ${seed}</h3>${rows.length?`<ol class="seed-scenario-list">${rows.map(({team,chance,base})=>{const delta=(chance-base)*100;return `<li>${logoFor(team)}<span>${team.name}</span><strong>${(chance*100).toFixed(1)}%</strong>${seedScenarioSelections.size?`<small class="${delta>0.05?'up':delta<-.05?'down':''}">${delta>0?'+':''}${delta.toFixed(1)} pts</small>`:''}</li>`;}).join('')}</ol>`:'<p class="playoff-intro">No teams above 1% in these simulations.</p>'}` : '';
  $('#seed-scenario-games').querySelectorAll('button[data-seed-game]').forEach(button=>{
    const selected=seedScenarioSelections.get(Number(button.dataset.seedGame))===Number(button.dataset.result);
    button.setAttribute('aria-pressed',String(selected));button.classList.toggle('selected',selected);
  });
  $('#seed-scenario-reset').disabled=seedScenarioSelections.size===0;
}
function setupSeedScenarios() {
  if(!scenarioData)return;
  const {teams,games,events}=scenarioData;
  $('#seed-scenario-conference').disabled=false; $('#seed-scenario-seed').disabled=false;
  const weeks=new Map();
  games.map((game,index)=>({game,index,event:events[index]})).sort((a,b)=>(a.event.week?.number || 99)-(b.event.week?.number || 99) || a.event.date.localeCompare(b.event.date)).forEach(item=>{const week=item.event.week?.number || 'TBD';if(!weeks.has(week))weeks.set(week,[]);weeks.get(week).push(item);});
  $('#seed-scenario-games').innerHTML=[...weeks.entries()].map(([week,items])=>`<section class="scenario-week"><h4>${week==='TBD'?'Week TBD':`Week ${week}`}</h4><div class="scenario-week-games">${items.map(({game,index})=>{
    const away=teams.find(t=>t.id===game.b),home=teams.find(t=>t.id===game.a);
    const option=(team,result)=>`<button type="button" class="scenario-pick" data-seed-game="${index}" data-result="${result}" aria-pressed="false" aria-label="${team.name} wins">${logoFor(team)}<span class="scenario-pick-team"><strong>${team.short}</strong><small>${result===-1?'Away':'Home'}</small></span></button>`;
    return `<div class="scenario-game"><div class="scenario-matchup">${option(away,-1)}${option(home,1)}</div></div>`;
  }).join('')}</div></section>`).join('');
  $('#seed-scenario-controls').hidden=games.length===0;
  updateSeedScenario();
}
$('#seed-scenario-conference').addEventListener('change',updateSeedScenario);
$('#seed-scenario-seed').addEventListener('change',updateSeedScenario);
$('#seed-scenario-games').addEventListener('click',event=>{
  const button=event.target.closest('button[data-seed-game]');
  if(!button || !scenarioData)return;
  const game=Number(button.dataset.seedGame),result=Number(button.dataset.result);
  if(seedScenarioSelections.get(game)===result)seedScenarioSelections.delete(game);
  else seedScenarioSelections.set(game,result);
  updateSeedScenario();
});
$('#seed-scenario-reset').addEventListener('click',()=>{seedScenarioSelections.clear();updateSeedScenario();});
function movementIndicator(currentPosition, projectedPosition) {
  const delta=currentPosition-projectedPosition;
  const text=delta>0?`+${delta}`:delta<0?String(delta):'—';
  const label=delta>0?`Up ${delta} places`:delta<0?`Down ${Math.abs(delta)} places`:'No change';
  return `<span class="position-change ${delta>0?'up':delta<0?'down':''}" aria-label="${label}" title="${label}">${text}</span>`;
}
function currentPlayoffOrder(conference, teams) {
  const group=teams.filter(team=>team.conference===conference);
  const champions=DIVISIONS.filter(d=>d.startsWith(conference)).map(d=>rank(group.filter(t=>t.division===d),'division')[0]).filter(Boolean);
  const championIds=new Set(champions.map(team=>team.id));
  return [...playoffOrder(champions,'champion'),...playoffOrder(group.filter(team=>!championIds.has(team.id)),'wildcard')];
}
function setStandingsView(group,view) {
  const projected=view==='projected';
  $(`#${group==='playoff'?'playoff-picture':'division-standings'}`).hidden=projected;
  $(`#${group}-projected-panel`).hidden=!projected;
  document.querySelectorAll(`[data-view-group="${group}"]`).forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===view)));
}
document.querySelectorAll('[data-view-group]').forEach(button=>button.addEventListener('click',()=>{
  if(!button.disabled)setStandingsView(button.dataset.viewGroup,button.dataset.view);
}));
function projectedStandingsCard(conference, teams, data) {
  const members=teams.map((team,i)=>({team,index:i, playoff:data.counts[i]/data.iterations, division:data.seedCounts[i].slice(0,4).reduce((sum,n)=>sum+n,0)/data.iterations, wins:data.winTotals[i]/data.iterations})).filter(item=>item.team.conference===conference);
  const champions=DIVISIONS.filter(d=>d.startsWith(conference)).map(division=>members.filter(item=>item.team.division===division).sort((a,b)=>b.division-a.division || b.wins-a.wins || a.team.name.localeCompare(b.team.name))[0]).filter(Boolean).sort((a,b)=>b.wins-a.wins || b.division-a.division || a.team.name.localeCompare(b.team.name));
  const championIds=new Set(champions.map(item=>item.team.id));
  const remaining=members.filter(item=>!championIds.has(item.team.id)).sort((a,b)=>b.playoff-a.playoff || b.wins-a.wins || a.team.name.localeCompare(b.team.name));
  const order=[...champions,...remaining];
  const current=currentPlayoffOrder(conference,teams);
  return `<article class="standing-card projected-card" data-conference="${conference}"><div class="card-title"><h3>${conference} projected standings</h3><span>Avg wins · playoff odds</span></div><ol class="projected-list">${order.map((item,i)=>{
    const chance=item.playoff===0?'&lt;0.1%':item.playoff===1?'&gt;99.9%':`${(item.playoff*100).toFixed(1)}%`;
    return `<li class="${i===3 || i===6?'projected-cutoff':''}"><span class="seed-number">${i+1}</span>${movementIndicator(current.findIndex(t=>t.id===item.team.id)+1,i+1)}${logoFor(item.team)}<span class="seed-team">${item.team.name}<small>${i<4?'Projected division winner':i<7?'Projected wild card':'Outside playoff spots'}</small></span><span class="projected-wins">${item.wins.toFixed(1)}<small>avg wins</small></span><strong class="playoff-chance">${chance}<small>playoffs</small></strong></li>`;
  }).join('')}</ol></article>`;
}
function projectedDivisionCard(division, teams, data) {
  const members=teams.map((team,i)=>({team, wins:data.winTotals[i]/data.iterations, title:data.seedCounts[i].slice(0,4).reduce((sum,n)=>sum+n,0)/data.iterations})).filter(item=>item.team.division===division).sort((a,b)=>b.title-a.title || b.wins-a.wins || a.team.name.localeCompare(b.team.name));
  const current=rank(teams.filter(team=>team.division===division),'division');
  return `<article class="standing-card projected-card"><div class="card-title"><h3>${division}</h3><span>Avg wins · division odds</span></div><ol class="projected-list">${members.map((item,i)=>{
    const chance=item.title===0?'&lt;0.1%':item.title===1?'&gt;99.9%':`${(item.title*100).toFixed(1)}%`;
    return `<li><span class="seed-number">${i+1}</span>${movementIndicator(current.findIndex(t=>t.id===item.team.id)+1,i+1)}${logoFor(item.team)}<span class="seed-team">${item.team.name}</span><span class="projected-wins">${item.wins.toFixed(1)}<small>avg wins</small></span><strong class="playoff-chance">${chance}<small>division</small></strong></li>`;
  }).join('')}</ol></article>`;
}
function setSimulationProgress(completed, total = 100000) {
  const percent=Math.floor(Math.min(100,Math.max(0,completed/total*100)));
  const banner=$('#simulation-banner');
  const wasHidden=banner.hidden;
  banner.hidden=false;
  if(wasHidden) document.documentElement.style.setProperty('--simulation-banner-height',`${banner.offsetHeight}px`);
  $('#simulation-percent').textContent=`${percent}%`;
  $('#simulation-progress').setAttribute('aria-valuenow',String(percent));
  $('#simulation-progress-fill').style.width=`${percent}%`;
}
function hideSimulationProgress() { $('#simulation-banner').hidden=true; document.documentElement.style.removeProperty('--simulation-banner-height'); }
let seasonRequest = 0;
let simulationWorker = null;
async function runSimulation(season, request) {
  const status = $('#simulation-status');
  if (Number(season) !== CURRENT_SEASON) { status.textContent = 'Playoff simulations are available for the current season.'; return; }
  if (!window.Worker) { if($('#strength-projection-status')) $('#strength-projection-status').textContent='Simulation projections are not supported by this browser.'; status.textContent = 'Playoff simulations are not supported by this browser.'; $('#scenario-sample').textContent='Playoff simulations are not supported by this browser.'; $('#seed-scenario-status').textContent='Playoff simulations are not supported by this browser.'; $('#seed-status').textContent='Seed odds are not supported by this browser.'; $('#projected-status').textContent='Projected standings are not supported by this browser.'; $('#projected-division-status').textContent='Projected division standings are not supported by this browser.'; return; }
  status.textContent = 'Loading remaining schedule and ESPN predictions…';
  try {
    const weeks = await getWeeks(season);
    if (request !== seasonRequest) return;
    const events = [...new Map(weeks.flatMap(w=>w.events || []).filter(e=>e.season?.year===Number(season) && e.season?.type===2).map(e=>[e.id,e])).values()];
    if (events.length !== 272 || state.teams.size !== 32) throw new Error('The complete schedule or team data is unavailable');
    const remaining = events.filter(e=>!e.competitions?.[0]?.status?.type?.completed);
    if (events.length - remaining.length !== state.games.length) throw new Error('Schedule and completed results do not match');
    if (!remaining.length) { if($('#strength-projection-status')) $('#strength-projection-status').textContent='The regular season is complete; the full schedule above uses final records.'; status.textContent='The regular season is complete; current seeds are shown above.'; $('#scenario-sample').textContent='The regular season is complete; there are no remaining games to explore.'; $('#seed-scenario-status').textContent='The regular season is complete.'; $('#seed-status').textContent='The regular season is complete; current seeds are shown above.'; $('#projected-status').textContent='The regular season is complete; current standings are shown above.'; $('#projected-division-status').textContent='The regular season is complete; final division standings are shown above.'; return; }
    let checked = 0, missing = 0;
    const projections = new Array(remaining.length);
    let next = 0;
    async function fetchNext() {
      while(next < remaining.length) {
        const i=next++, event=remaining[i], competition=event.competitions?.[0];
        const home=competition?.competitors?.find(c=>c.homeAway==='home');
        const away=competition?.competitors?.find(c=>c.homeAway==='away');
        if (!home || !away || !state.teams.has(String(home.team.id)) || !state.teams.has(String(away.team.id))) throw new Error('An upcoming matchup is incomplete');
        let p=.5, tie=0;
        const predictor=await getPrediction(event);
        if(predictor) { p=predictor.home/100; tie=Math.max(0,1-(predictor.home+predictor.away)/100); }
        else missing++;
        projections[i]={a:String(home.team.id),b:String(away.team.id),p,tie,awayP:predictor ? predictor.away/100 : .5,predictionAvailable:!!predictor};
        checked++;
        if(request===seasonRequest) status.textContent=`Loading ESPN predictions… ${checked} of ${remaining.length} games`;
      }
    }
    await Promise.all(Array.from({length:8},fetchNext));
    if(request!==seasonRequest)return;
    const teams=[...state.teams.values()];
    simulationWorker=new Worker('playoff-worker.js?v=10');
    $('#simulation-banner-title').textContent='Playoff simulation running';
    setSimulationProgress(0);
    simulationWorker.onmessage=({data})=>{
      if(request!==seasonRequest)return;
      if(data.progress) { setSimulationProgress(data.progress,data.total); status.textContent=`Running playoff simulations… ${data.progress.toLocaleString()} of ${data.total.toLocaleString()}`; return; }
      setSimulationProgress(data.iterations,data.iterations);
      $('#simulation-banner-title').textContent='Playoff simulation complete';
      setupScenarios(data,teams,projections,remaining);
      renderScheduleStrength(events,season,new Map(teams.map((team,i)=>[team.id,data.winTotals[i]/data.iterations])));
      const divisionChances=new Map(teams.map((team,i)=>[team.id, data.seedCounts[i].slice(0,4).reduce((sum,n)=>sum+n,0)/data.iterations*100]));
      renderDivisionStandings(teams,divisionChances);
      $('#projected-standings').innerHTML=['AFC','NFC'].map(conf=>projectedStandingsCard(conf,teams,data)).join('');
      $('#projected-status').textContent='';
      $('#projected-divisions').innerHTML=DIVISIONS.map(division=>projectedDivisionCard(division,teams,data)).join('');
      $('#projected-division-status').textContent='';
      document.querySelectorAll('[data-view="projected"]').forEach(button=>{button.disabled=false;button.removeAttribute('title');});
      $('#seed-odds').innerHTML=['AFC','NFC'].map(conf=>`<article class="standing-card seed-odds-card" data-conference="${conf}"><div class="card-title"><h3>${conf} seed odds</h3><span>100,000 simulations</span></div>${Array.from({length:7},(_,seed)=>{
        const candidates=teams.map((team,i)=>({team,count:data.seedCounts[i][seed]})).filter(x=>x.team.conference===conf && x.count/data.iterations>=.01).sort((a,b)=>b.count-a.count);
        return `<div class="seed-odds-row"><strong class="seed-odds-number">${seed+1}</strong><div class="seed-odds-teams">${candidates.map(({team,count})=>`<div class="seed-odds-team" title="${team.name}: ${(count/data.iterations*100).toFixed(1)}%">${logoFor(team)}<span class="visually-hidden">${team.name}</span><strong>${(count/data.iterations*100).toFixed(1)}%</strong></div>`).join('') || '<span class="seed-odds-empty">No team at 1% or above</span>'}</div></div>`;
      }).join('')}</article>`).join('');
      showSeedConference(selectedSeedConference);
      $('#seed-status').textContent='';
      const odds=new Map(teams.map((t,i)=>[t.id,data.counts[i]/data.iterations*100]));
      $('#playoff-picture').innerHTML=['AFC','NFC'].map(conf=>playoffCard(conf, teams.filter(t=>t.conference===conf), Number(season), odds)).join('');
      showPlayoffConference(selectedPlayoffConference);
      if (state.unresolved.size) $('#playoff-picture').insertAdjacentHTML('afterbegin', '<p class="error playoff-warning">Some ties need official resolution; alphabetical order is shown.</p>');
      status.textContent=`100,000 simulations${missing ? ` · ${missing} games use 50/50 odds` : ''}`;
      simulationWorker.terminate(); simulationWorker=null;
      setTimeout(()=>{ if(request===seasonRequest) hideSimulationProgress(); },800);
    };
    simulationWorker.onerror=()=>{ if(request===seasonRequest) { hideSimulationProgress(); if($('#strength-projection-status')) $('#strength-projection-status').textContent='Simulation projections are unavailable.'; status.textContent='Playoff simulations could not be completed. Please try refreshing.'; $('#scenario-sample').textContent='Playoff simulations are unavailable.'; $('#seed-scenario-status').textContent='Playoff simulations are unavailable.'; $('#seed-status').textContent='Seed odds are unavailable.'; $('#projected-status').textContent='Projected standings are unavailable.'; $('#projected-division-status').textContent='Projected division standings are unavailable.'; } };
    simulationWorker.postMessage({teams:teams.map(({id,name,division,conference})=>({id,name,division,conference})),completed:state.games,remaining:projections,iterations:100000});
  } catch(error) { if(request===seasonRequest) { hideSimulationProgress(); if($('#strength-projection-status')) $('#strength-projection-status').textContent='Simulation projections are unavailable.'; status.textContent=`Playoff simulations unavailable: ${error.message}. Please try again later.`; $('#scenario-sample').textContent='Playoff simulations are unavailable.'; $('#seed-scenario-status').textContent='Playoff simulations are unavailable.'; $('#seed-status').textContent='Seed odds are unavailable.'; $('#projected-status').textContent='Projected standings are unavailable.'; $('#projected-division-status').textContent='Projected division standings are unavailable.'; } }
}
async function loadSeason(season) {
  const request=++seasonRequest; setStandingsView('playoff','current'); setStandingsView('division','current'); document.querySelectorAll('[data-view="projected"]').forEach(button=>{button.disabled=true;button.title='Available when simulations finish';}); document.querySelectorAll('[data-projection]').forEach(element=>{element.hidden=Number(season)!==CURRENT_SEASON;}); hideSimulationProgress(); $('#projected-divisions').innerHTML=''; $('#projected-division-status').textContent=Number(season)===CURRENT_SEASON?'Waiting for playoff simulations…':'Projected division standings are available for the current season.'; $('#projected-standings').innerHTML=''; $('#projected-status').textContent=Number(season)===CURRENT_SEASON?'Waiting for playoff simulations…':'Projected standings are available for the current season.'; $('#seed-odds').innerHTML=''; $('#seed-status').textContent=Number(season)===CURRENT_SEASON?'Waiting for playoff simulations…':'Seed odds are available for the current season.'; scenarioData=null; seedScenarioSelections.clear(); $('#seed-scenario-conference').disabled=true; $('#seed-scenario-seed').disabled=true; $('#seed-scenario-teams').innerHTML=''; $('#seed-scenario-games').innerHTML=''; $('#seed-scenario-controls').hidden=true; $('#seed-scenario-reset').disabled=true; $('#seed-scenario-status').textContent='Waiting for simulations…'; scenarioSelections.clear(); selectedScenarioSeeds.clear(); [1,2,3,4,5,6,7].forEach(seed=>selectedScenarioSeeds.add(seed)); $('#scenario-odds-label').textContent='chance to make the playoffs'; $('#scenario-record').innerHTML=''; $('#scenario-seeds').innerHTML=''; $('#team-picker').open=false; $('#team-picker').classList.add('is-disabled'); $('#team-picker-summary').textContent='Waiting for simulations…'; $('#team-picker-options').innerHTML=''; $('#scenario-team').disabled=true; $('#scenario-team').innerHTML='<option>Waiting for simulations…</option>'; $('#scenario-odds').textContent='—'; $('#scenario-sample').textContent=Number(season)===CURRENT_SEASON?'Waiting for playoff simulations…':'Scenarios are available for the current season.'; $('#scenario-games').innerHTML=''; $('#scenario-games-controls').hidden=true; $('#scenario-reset').disabled=true; predictionCache=new Map(); scheduleCache=null; if(simulationWorker){simulationWorker.terminate();simulationWorker=null;} $('#simulation-status').textContent='';
  state.teams.clear(); state.games=[]; state.unresolved.clear(); $('#status').textContent=`Loading ${season} completed regular-season games…`;
  $('#division-standings').innerHTML='<p class="playoff-intro">Loading division standings…</p>';
  $('#weekly-schedule').innerHTML=''; $('#schedule-status').textContent='Loading weekly schedule…'; $('#schedule-week').disabled=true; $('#schedule-week').innerHTML='<option>Loading…</option>';
  $('#playoff-picture').innerHTML='<p class="playoff-intro">Loading playoff picture…</p>';
  $('#schedule-strength-tables').innerHTML='<p class="playoff-intro">Loading schedule strength…</p>';
  try {
    // The season-wide scoreboard omits the final week for some years.
    // Fetch each regular-season week and deduplicate before building records.
    const weeks=await getWeeks(season);
    if(request!==seasonRequest)return;
    const events=[...new Map(weeks.flatMap(week=>week.events || []).map(event=>[event.id,event])).values()];
    events.forEach(event => addGame(event,season));
    if (!state.games.length) throw new Error('No completed regular-season games were returned.');
    render(); renderScheduleStrength(events,season); $('#status').textContent=state.unresolved.size ? 'Some ties need official resolution.' : '';
    if(Number(season)===CURRENT_SEASON) runSimulation(season,request);
    loadWeeklySchedule(season,request);
  } catch (error) { if(request!==seasonRequest)return; $('#division-standings').innerHTML=''; $('#playoff-picture').innerHTML='<p class="error">Couldn’t load ESPN data. Please try again.</p>'; $('#schedule-strength-tables').innerHTML='<p class="error">Schedule strength unavailable.</p>'; $('#schedule-status').textContent='Weekly schedule unavailable.'; $('#status').textContent='Data unavailable.'; }
}
const seasonSelect=$('#season'); for(let year=CURRENT_SEASON; year>=2002;year--) seasonSelect.add(new Option(year,year)); seasonSelect.value=CURRENT_SEASON; seasonSelect.addEventListener('change',event=>loadSeason(event.target.value)); loadSeason(CURRENT_SEASON);
