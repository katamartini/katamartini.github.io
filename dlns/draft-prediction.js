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

  // Estimate co-draft frequency, not win rate. Compare with each hero's
  // baseline pick rate so that a generally popular hero isn't double-counted.
  function comboBoosts(lineups, legal, anchors, region, team) {
    const locked = [...new Set(anchors.filter(Boolean))];
    if (!locked.length || locked.length>=6) return new Map();
    const contexts = [];
    for (const [i,hero] of locked.entries()) {
      contexts.push({heroes:[hero],mass:0,hits:new Map(),counts:new Map()});
      for (const other of locked.slice(i+1)) {
        contexts.push({heroes:[hero,other],mass:0,hits:new Map(),counts:new Map()});
      }
    }
    let total=0;
    const baseline=new Map();
    for (const row of lineups) {
      const local=row.region===region, w=row.weight*(local?1.8:1)*(local&&row.team===team?2.2:1);
      total+=w;
      const comparable=contexts.filter(context=>context.heroes.every(hero=>row.heroes.has(hero)));
      for (const context of comparable) context.mass+=w;
      for (const hero of row.heroes) {
        if (!legal.has(hero)) continue;
        add(baseline,hero,w);
        for (const context of comparable) {
          add(context.hits,hero,w);
          add(context.counts,hero,1);
        }
      }
    }
    const boosts=new Map();
    for (const hero of legal) {
      const base=((baseline.get(hero)||0)+1)/(total+2);
      let duo=0,trio=0;
      for (const context of contexts) {
        const pair=context.heroes.length===1;
        if ((context.counts.get(hero)||0)<(pair?2:3)) continue;
        const prior=pair?12:20;
        const conditional=(prior*base+context.hits.get(hero))/(prior+context.mass);
        const lift=Math.max(0,Math.log(conditional/base));
        if (pair) duo=Math.max(duo,lift); else trio=Math.max(trio,lift);
      }
      boosts.set(hero,Math.exp(Math.min(Math.log(2),.60*duo+.50*trio)));
    }
    return boosts;
  }

  function build(matches, model, beforeMatchId = '') {
    const target = beforeMatchId && matches.find(match=>match.match_id===beforeMatchId);
    const cutoff = target ? model.chronology(target) : Infinity;
    const history = matches.filter(match=>match.match_id!==beforeMatchId && model.chronology(match)<cutoff
      && Number.isFinite(model.timelineWeek(match)));
    const latest = history.reduce((max,match)=>Math.max(max,model.timelineWeek(match)),-Infinity);
    const byType = {pick:[],ban:[]}, lineups = [];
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
      const picks=(match.actions||[]).filter(action=>action.type==='pick');
      if (picks.length===12 && new Set(picks.map(action=>action.hero).filter(Boolean)).size===12) {
        for (const side of ['left','right']) {
          const heroes=new Set(picks.filter(action=>action.side===side).map(action=>action.hero));
          if (heroes.size===6) lineups.push({heroes,team:key(match[side+'_team']),region:match.region,weight});
        }
      }
    }
    return function predict({type,order,bans,region,team,opponent,pool,used = [],allyPicks = [],enemyPicks = []}) {
      if (!Object.hasOwn(byType,type) || !Number.isInteger(order) || order<1) return null;
      const excluded = new Set([...used,...allyPicks,...enemyPicks]), available = [...new Set(pool)].filter(hero=>hero&&!excluded.has(hero));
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
      const boosts=comboBoosts(lineups,legal,type==='pick'?allyPicks:enemyPicks,region,type==='pick'?side:vs);
      let best = '', top = -1;
      for (const [hero,prior] of scored) {
        const p=prior*(boosts.get(hero)||1);
        if (p>top || (p===top && hero<best)) {best=hero;top=p;}
      }
      return best || null;
    };
  }

  return Object.freeze({build});
});
