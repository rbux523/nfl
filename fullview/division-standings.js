// Match the main page's current division standings, including its tiebreakers.
function calculateCurrentStandings(teams, completed, selected = []) {
  const state = { teams: new Map(), unresolved: new Set(), hasUnscoredGames: selected.length > 0 };
  teams.forEach(team => state.teams.set(team.id, { ...team, games: [] }));
  [...completed, ...selected].forEach(({a, b, scores, result}) => {
    const home = state.teams.get(a), away = state.teams.get(b);
    if (!home || !away) return;
    [[home, away, 0, 1], [away, home, 1, 0]].forEach(([team, opponent, own, other]) => {
      team.games.push({ opponent: opponent.id, result: scores ? (scores[own] === scores[other] ? 'T' : scores[own] > scores[other] ? 'W' : 'L') : (result === (own === 0 ? 1 : -1) ? 'W' : 'L'), for: scores ? scores[own] : 0, against: scores ? scores[other] : 0, td: 0 });
    });
  });
function pct(w,l,t) { const n = w + l + t; return n ? (w + .5 * t) / n : 0; }
function record(games) { let w=0,l=0,t=0,pf=0,pa=0,td=0; games.forEach(g => { if (g.result === 'W') w++; else if (g.result === 'L') l++; else t++; pf += g.for; pa += g.against; td += g.td || 0; }); return { w,l,t,pct:pct(w,l,t),pf,pa,td }; }
function teamRecord(team, predicate = () => true) { return record(team.games.filter(predicate)); }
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
    !state.hasUnscoredGames ? t => pointRankValue(t,'conference') : null, !state.hasUnscoredGames ? t => pointRankValue(t,'league') : null,
    !state.hasUnscoredGames && mode === 'division' && commonOK ? t => { const r=vsSet(t,common); return r.pf-r.pa; } : null,
    !state.hasUnscoredGames && mode === 'conference' ? t => { const r=teamRecord(t,g => state.teams.get(g.opponent)?.conference === t.conference); return r.pf-r.pa; } : null,
    !state.hasUnscoredGames ? t => { const r=teamRecord(t); return r.pf-r.pa; } : null,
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
  const order = new Map();
  for (const division of new Set(teams.map(team => team.division))) {
    rank([...state.teams.values()].filter(team => team.division === division), 'division')
      .forEach((team, position) => order.set(team.id, position));
  }
  function playoffOrder(clubs, wildcard) {
    const remaining = [...clubs], ordered = [];
    while (remaining.length) {
      const best = Math.max(...remaining.map(team => teamRecord(team).pct));
      let tied = remaining.filter(team => Math.abs(teamRecord(team).pct - best) < 1e-8);
      if (wildcard && tied.length > 1) {
        const divisions = new Map();
        tied.forEach(team => { if (!divisions.has(team.division)) divisions.set(team.division, []); divisions.get(team.division).push(team); });
        tied = [...divisions.values()].map(group => rank(group, 'division')[0]);
      }
      const winner = tied.length === 1 ? tied[0] : resolveTie(tied, 'conference')[0];
      ordered.push(winner);
      remaining.splice(remaining.indexOf(winner), 1);
    }
    return ordered;
  }
  // Draft ties use the lower-ranked club after the applicable standings tiebreaker.
  // A score-level tie that needs net touchdowns or a coin toss remains unresolved.
  function draftTiebreakOrder(ids,season) {
    const remaining=ids.map(id=>state.teams.get(id)).filter(Boolean),ordered=[],unresolved=new Set();
    function lowest(clubs) {
      if(clubs.length===1)return clubs[0];
      state.unresolved.clear();
      let ranking;
      if(clubs.every(team=>team.division===clubs[0].division))ranking=rank(clubs,'division');
      else ranking=playoffOrder(clubs,true);
      for(const id of state.unresolved)unresolved.add(id);
      return ranking[ranking.length-1];
    }
    function interconference(clubs) {
      if(clubs.length===1)return clubs[0];
      if(season<2019){clubs.forEach(team=>unresolved.add(team.id));return [...clubs].sort((a,b)=>a.name.localeCompare(b.name))[0];}
      let candidates=[...clubs];
      const common=commonOpponents(candidates);
      const commonOK=common.size && candidates.every(team=>team.games.filter(game=>common.has(game.opponent)).length>=4);
      const measures=[team=>headToHeadScore(team,candidates),commonOK?team=>vsSet(team,common).pct:null,team=>opponentPercentage(team,true),team=>pointRankValue(team,'league'),team=>{const r=teamRecord(team);return r.pf-r.pa;}].filter(Boolean);
      for(const measure of measures) {
        const values=candidates.map(measure);if(values.some(value=>value==null))continue;
        const worst=Math.min(...values),next=candidates.filter((_,i)=>Math.abs(values[i]-worst)<1e-8);
        if(next.length===1)return next[0];
        if(next.length<candidates.length)return interconference(next);
      }
      candidates.forEach(team=>unresolved.add(team.id));
      return [...candidates].sort((a,b)=>a.name.localeCompare(b.name))[0];
    }
    while(remaining.length) {
      const divisions=new Map();
      remaining.forEach(team=>{if(!divisions.has(team.division))divisions.set(team.division,[]);divisions.get(team.division).push(team);});
      const perDivision=[...divisions.values()].map(lowest),conferences=new Map();
      perDivision.forEach(team=>{if(!conferences.has(team.conference))conferences.set(team.conference,[]);conferences.get(team.conference).push(team);});
      const perConference=[...conferences.values()].map(lowest),chosen=interconference(perConference);
      ordered.push(chosen.id);remaining.splice(remaining.indexOf(chosen),1);
    }
    return {order:ordered,unresolved};
  }
  const conferences = ['AFC', 'NFC'].map(conf => {
    const clubs = [...state.teams.values()].filter(team => team.conference === conf);
    const leaders = [...new Set(clubs.map(team => team.division))].map(division => rank(clubs.filter(team => team.division === division), 'division')[0]).filter(Boolean);
    const ids = new Set(leaders.map(team => team.id));
    return [...playoffOrder(leaders, false), ...playoffOrder(clubs.filter(team => !ids.has(team.id)), true)].map(team => team.id);
  });
  return { divisionOrder: order, conferences, records: new Map([...state.teams.values()].map(team => [team.id, teamRecord(team)])),
    divisionRecords: new Map([...state.teams.values()].map(team => [team.id, teamRecord(team, game => state.teams.get(game.opponent)?.division === team.division)])),
    conferenceRecords: new Map([...state.teams.values()].map(team => [team.id, teamRecord(team, game => state.teams.get(game.opponent)?.conference === team.conference)])), draftTiebreakOrder, unresolved: state.unresolved };
}
function divisionStandingsOrder(teams, completed) { return calculateCurrentStandings(teams, completed).divisionOrder; }
