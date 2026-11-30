(function (root, factory) {
  const prediction = factory();
  if (typeof module === 'object' && module.exports) module.exports = prediction;
  else root.DLNSDraftPrediction = prediction;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  const HALF_LIFE = 6;
  const key = name => String(name || '').trim().toLowerCase();
  const phase = (type,order,bans) => type === 'ban'
    ? (order <= (bans === 3 ? 4 : 2) ? 0 : 1)
    : Math.min(2,Math.floor((order-1)/4));
  const add = (hist,hero,value) => hist.set(hero,(hist.get(hero) || 0)+value);

  // Shrink the observed distribution toward its parent. With no local
  // observations the prediction is exactly the parent distribution.
  function blend(parent, observations, prior) {
    const total = [...observations.values()].reduce((a,b)=>a+b,0);
    if (!total) return parent;
    const out = new Map();
    for (const [hero,p] of parent) out.set(hero,(prior*p+(observations.get(hero)||0))/(prior+total));
    return out;
  }

  function build(matches, model, beforeMatchId = '') {
    const target = beforeMatchId && matches.find(match=>match.match_id===beforeMatchId);
    const cutoff = target ? model.chronology(target) : Infinity;
    const history = matches.filter(match=>match.match_id!==beforeMatchId && model.chronology(match)<cutoff
      && Number.isFinite(model.timelineWeek(match)));
    const latest = history.reduce((max,match)=>Math.max(max,model.timelineWeek(match)),-Infinity);
    const byType = {pick:[],ban:[]};
    for (const match of history) {
      const bans = model.banCount(match.week,match.region);
      const weight = .06+.94*2**(-(latest-model.timelineWeek(match))/HALF_LIFE);
      for (const action of match.actions || []) {
        if (!Object.hasOwn(byType,action.type) || !action.hero || !['left','right'].includes(action.side)) continue;
        const actor = key(match[action.side+'_team']), opponent = key(match[(action.side==='left'?'right':'left')+'_team']);
        const order = Number(action.order);
        if (!Number.isInteger(order) || order<1) continue;
        byType[action.type].push({hero:action.hero,region:match.region,actor,opponent,order,bans,
          phase:phase(action.type,order,bans),weight});
      }
    }
    return function predict({type,order,bans,region,team,opponent,pool,used = []}) {
      if (!Object.hasOwn(byType,type) || !Number.isInteger(order) || order<1) return null;
      const excluded = new Set(used), available = [...new Set(pool)].filter(hero=>hero&&!excluded.has(hero));
      if (!available.length) return null;
      const legal = new Set(available), global = new Map(), regional = new Map(), own = new Map(), matchup = new Map();
      const side = key(team), vs = key(opponent), stage = phase(type,order,bans);
      for (const row of byType[type]) {
        if (!legal.has(row.hero)) continue;
        const comparable = row.phase===stage;
        const exact = row.order===order && row.bans===bans;
        const w = row.weight*(exact ? 1 : comparable ? .35 : .12);
        add(global,row.hero,w);
        if (row.region!==region) continue;
        add(regional,row.hero,w);
        if (!side || row.actor!==side) continue;
        add(own,row.hero,w);
        if (vs && row.opponent===vs) add(matchup,row.hero,w);
      }
      if (!global.size) return null;
      const prior = new Map(available.map(hero=>[hero,1/available.length]));
      let scored = blend(prior,global,3);
      scored = blend(scored,regional,14);
      scored = blend(scored,own,10);
      scored = blend(scored,matchup,10);
      let best = '', top = -1;
      for (const [hero,p] of scored) {
        if (p>top || (p===top && hero<best)) {best=hero;top=p;}
      }
      return best || null;
    };
  }

  return Object.freeze({build});
});
