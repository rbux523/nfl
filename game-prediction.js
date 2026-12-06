// ESPN reports pregame projections as percentages and in-game probabilities as fractions.
function parseGamePrediction(summary, event, home, away) {
  if (event.competitions?.[0]?.status?.type?.state === 'in') {
    const points=Array.isArray(summary.winprobability)?summary.winprobability:[];
    for(let i=points.length-1;i>=0;i--) {
      const point=points[i], h=point?.homeWinPercentage, t=point?.tiePercentage ?? 0;
      if(typeof h==='number' && Number.isFinite(h) && h>=0 && h<=1 && typeof t==='number' && Number.isFinite(t) && t>=0 && t<=1 && h+t<=1) {
        return {home:h*100, away:(1-h-t)*100, tie:t*100, live:true};
      }
    }
  }
  const predictor=summary.predictor, hp=Number(predictor?.homeTeam?.gameProjection), ap=Number(predictor?.awayTeam?.gameProjection);
  if (!predictor || String(predictor.homeTeam?.id)!==String(home.team.id) || String(predictor.awayTeam?.id)!==String(away.team.id) || !Number.isFinite(hp) || !Number.isFinite(ap) || hp<0 || ap<0 || hp+ap<99 || hp+ap>100.1) return null;
  return {home:hp,away:ap,tie:Math.max(0,100-hp-ap),live:false};
}
