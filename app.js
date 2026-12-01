/* ESPN's public scoreboard endpoint is undocumented; see the note in index.html. */
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const CURRENT_SEASON = new Date().getMonth() < 6 ? new Date().getFullYear() - 1 : new Date().getFullYear();
const DIVISIONS = ['AFC East','AFC North','AFC South','AFC West','NFC East','NFC North','NFC South','NFC West'];
const TEAM_ALIGNMENT = {
  ARI:['NFC','NFC West'],ATL:['NFC','NFC South'],BAL:['AFC','AFC North'],BUF:['AFC','AFC East'],CAR:['NFC','NFC South'],CHI:['NFC','NFC North'],CIN:['AFC','AFC North'],CLE:['AFC','AFC North'],DAL:['NFC','NFC East'],DEN:['AFC','AFC West'],DET:['NFC','NFC North'],GB:['NFC','NFC North'],HOU:['AFC','AFC South'],IND:['AFC','AFC South'],JAX:['AFC','AFC South'],KC:['AFC','AFC West'],LV:['AFC','AFC West'],LAC:['AFC','AFC West'],LAR:['NFC','NFC West'],MIA:['AFC','AFC East'],MIN:['NFC','NFC North'],NE:['AFC','AFC East'],NO:['NFC','NFC South'],NYG:['NFC','NFC East'],NYJ:['AFC','AFC East'],PHI:['NFC','NFC East'],PIT:['AFC','AFC North'],SF:['NFC','NFC West'],SEA:['NFC','NFC West'],TB:['NFC','NFC South'],TEN:['AFC','AFC South'],WSH:['NFC','NFC East']
};
const DIVISION_RULES = ['Head-to-head','Division record','Common games (min. 4)','Conference record','Strength of victory','Strength of schedule','Conference points rank','League points rank','Net points, common games','Net points','Net touchdowns','Coin toss'];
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
  if (tied.length === 2) return record(games).pct;
  if (!requireSweep) return record(games).pct;
  // In a multi-club Wild Card tie, this test only applies when a club swept every other tied club.
  const swept = tied.filter(other => other.id !== team.id).every(other => games.some(g => g.opponent === other.id && g.result === 'W'));
  return swept ? 1 : null;
}
function criteria(tied, mode) {
  const common = commonOpponents(tied);
  const commonOK = common.size && tied.every(team => team.games.filter(g => common.has(g.opponent)).length >= 4);
  const regular = mode === 'division'
    ? [
        t => headToHeadScore(t,tied),
        t => vsSet(t,new Set([...state.teams.values()].filter(other => other.division === t.division && other.id !== t.id).map(other=>other.id))).pct,
        commonOK ? t => vsSet(t,common).pct : null,
        t => teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference).pct,
      ]
    : [t => headToHeadScore(t,tied,true), t => teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference).pct, commonOK ? t => vsSet(t,common).pct : null];
  return [...regular.filter(Boolean),
    t => opponentPercentage(t,true), t => opponentPercentage(t),
    t => pointRankValue(t,'conference'), t => pointRankValue(t,'league'),
    mode === 'division' && commonOK ? t => { const r=vsSet(t,common); return r.pf-r.pa; } : null,
    mode === 'conference' ? t => { const r=teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference); return r.pf-r.pa; } : null,
    t => { const r=teamRecord(t); return r.pf-r.pa; },
    t => teamRecord(t).td
  ].filter(Boolean);
}
function resolveTie(teams, mode) {
  if (teams.length < 2) return teams;
  for (const measure of criteria(teams,mode)) {
    const values = teams.map(team => measure(team));
    if (values.some(value => value === null || value === undefined)) continue;
    const distinct = new Set(values.map(value => Number(value).toFixed(8)));
    if (distinct.size < 2) continue;
    const buckets = new Map(); teams.forEach((team,index) => { const key=Number(values[index]).toFixed(8); (buckets.get(key) || buckets.set(key,[]).get(key)).push(team); });
    return [...buckets.entries()].sort((a,b) => Number(b[0])-Number(a[0])).flatMap(([,bucket]) => resolveTie(bucket,mode));
  }
  // Get game summaries only for the extremely rare ties that reach net touchdowns.
  teams.forEach(team => state.unresolved.add(team.id));
  return [...teams].sort((a,b) => a.name.localeCompare(b.name)); // Coin toss remains outside data-based calculation.
}
function rank(teams, mode) {
  const primary = new Map(); teams.forEach(t => { const key=teamRecord(t).pct.toFixed(8); (primary.get(key) || primary.set(key,[]).get(key)).push(t); });
  return [...primary.entries()].sort((a,b)=>Number(b[0])-Number(a[0])).flatMap(([,tied]) => resolveTie(tied,mode));
}
function row(team, position, leader = false) { const r=teamRecord(team); const conf=teamRecord(team,g=>state.teams.get(g.opponent)?.conference===team.conference); const div=teamRecord(team,g=>state.teams.get(g.opponent)?.division===team.division); return `<tr class="${leader?'leader':''}"><td class="rank">${position}</td><td class="team">${team.logo ? `<img class="team-logo" src="${team.logo}" alt="" loading="lazy">` : ''}<abbr title="${team.name}">${team.short}</abbr> ${team.name.replace(/^.*?\s/, '')}</td><td>${r.w}-${r.l}${r.t?`-${r.t}`:''}</td><td>${r.pct.toFixed(3).replace(/^0/,'')}</td><td>${conf.w}-${conf.l}${conf.t?`-${conf.t}`:''}</td><td>${div.w}-${div.l}${div.t?`-${div.t}`:''}</td><td>${r.pf-r.pa > 0 ? '+' : ''}${r.pf-r.pa}</td></tr>`; }
function table(title, teams, rules, leaders = new Set()) { return `<article class="standing-card"><div class="card-title"><h3>${title}</h3><span>${teams.length} teams</span></div><div class="table-wrap"><table><thead><tr><th>#</th><th>Team</th><th>W-L</th><th>Pct</th><th>Conf</th><th>Div</th><th>Diff</th></tr></thead><tbody>${teams.map((team,i)=>row(team,i+1,leaders.has(team.id))).join('')}</tbody></table></div><p class="criteria"><strong>Order:</strong> ${rules.join(' · ')}</p></article>`; }
function render() {
  const teams=[...state.teams.values()];
  ['AFC','NFC'].forEach(conference => { const conferenceTeams=teams.filter(t=>t.conference===conference); $(`#${conference.toLowerCase()}-standings`).innerHTML=table(`${conference} conference`,rank(conferenceTeams,'conference'),CONFERENCE_RULES); });
  $('#division-standings').innerHTML=DIVISIONS.map(division => { const divisionTeams=teams.filter(t=>t.division===division); const ordered=rank(divisionTeams,'division'); return table(division,ordered,DIVISION_RULES,new Set(ordered.slice(0,1).map(t=>t.id))); }).join('');
}
async function loadSeason(season) {
  state.teams.clear(); state.games=[]; state.unresolved.clear(); $('#status').textContent=`Loading ${season} completed regular-season games…`;
  try {
    const response=await fetch(`${ESPN}?limit=1000&dates=${season}&seasontype=2`);
    if (!response.ok) throw new Error(`ESPN returned ${response.status}`);
    const data=await response.json(); (data.events || []).forEach(event => addGame(event,season));
    if (!state.games.length) throw new Error('No completed regular-season games were returned.');
    render(); $('#status').textContent=`${state.games.length} completed regular-season games loaded · Updated ${new Date().toLocaleString([], { dateStyle:'medium', timeStyle:'short' })}`;
    if (state.unresolved.size) hydrateTouchdowns();
  } catch (error) { $('#afc-standings').innerHTML=`<p class="error">Couldn’t load ESPN data: ${error.message}</p>`; $('#nfc-standings').innerHTML=''; $('#division-standings').innerHTML=''; $('#status').textContent='Data unavailable.'; }
}
async function hydrateTouchdowns() {
  const affected = new Set(state.unresolved);
  const games = state.games.filter(game => affected.has(game.a) || affected.has(game.b));
  $('#status').textContent += ' · Checking touchdown tiebreaker…';
  await Promise.all(games.map(async game => {
    try {
      const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${game.id}`);
      if (!response.ok) return;
      const data = await response.json();
      (data.scoringPlays || []).filter(play => play.scoringType?.name === 'touchdown').forEach(play => {
        const team = [...state.teams.values()].find(candidate => candidate.short === play.team?.abbreviation);
        const entry = team?.games.find(item => item.id === game.id);
        if (entry) entry.td += 1;
      });
    } catch { /* The already-rendered standings remain useful if a detail call fails. */ }
  }));
  state.unresolved.clear(); render();
  $('#status').textContent=`${state.games.length} completed regular-season games loaded · Updated ${new Date().toLocaleString([], { dateStyle:'medium', timeStyle:'short' })}`;
}
const seasonSelect=$('#season'); for(let year=CURRENT_SEASON; year>=2002;year--) seasonSelect.add(new Option(year,year)); seasonSelect.value=CURRENT_SEASON; seasonSelect.addEventListener('change',event=>loadSeason(event.target.value)); loadSeason(CURRENT_SEASON);
