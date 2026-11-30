(function (root, factory) {
  const draftEdge = factory();
  if (typeof module === 'object' && module.exports) module.exports = draftEdge;
  else root.DLNSDraftEdge = draftEdge;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  const HALF_LIFE = 12;
  const HERO_PENALTY = 100, DUO_PENALTY = 350;
  const sigmoid = score => 1/(1+Math.exp(-score));

  function features(heroes) {
    const sorted = [...new Set(heroes.filter(Boolean))].sort(), result = [];
    for (let i = 0; i < sorted.length; i++) {
      result.push([sorted[i],HERO_PENALTY]);
      for (let j = 0; j < i; j++) result.push([sorted[j]+'|'+sorted[i],DUO_PENALTY]);
    }
    return result;
  }

  function train(matches, {chronology, timelineWeek}, beforeMatchId = '') {
    const before = beforeMatchId && matches.find(match => match.match_id === beforeMatchId);
    const cutoff = before ? chronology(before) : Infinity;
    const examples = [];
    for (const match of matches) {
      if (match.winner !== 'left' && match.winner !== 'right') continue;
      if (match.match_id === beforeMatchId || chronology(match) >= cutoff) continue;
      const left = [], right = [];
      for (const {type,hero,side} of match.actions || []) {
        if (type === 'pick' && hero && (side === 'left' || side === 'right')) {
          (side === 'left' ? left : right).push(hero);
        }
      }
      const week = timelineWeek(match);
      if (left.length === 6 && right.length === 6 && new Set(left.concat(right)).size === 12 && Number.isFinite(week)) {
        examples.push({week,left,right,win:match.winner === 'left' ? 1 : 0,score:0});
      }
    }
    const latest = examples.reduce((max,row) => Math.max(max,row.week),-Infinity), byFeature = new Map();
    for (const row of examples) {
      // Keep a historical baseline while emphasizing the recent meta.
      row.weight = .35 + .65 * 2 ** (-(latest-row.week)/HALF_LIFE);
      for (const [heroes,sign] of [[row.left,1],[row.right,-1]]) {
        for (const [key,penalty] of features(heroes)) {
          if (!byFeature.has(key)) byFeature.set(key,{penalty,rows:[],value:0});
          byFeature.get(key).rows.push({row,sign});
        }
      }
    }
    // Ridge logistic fit: each feature compares the two sides within the same match.
    // No intercept, so swapping sides always reverses the edge. Sparse duos are
    // shrunk more strongly than individual heroes.
    for (let pass = 0; pass < 24; pass++) {
      let maxChange = 0;
      for (const feature of byFeature.values()) {
        let gradient = -feature.penalty*feature.value, curvature = feature.penalty;
        for (const {row,sign} of feature.rows) {
          const p = sigmoid(row.score);
          gradient += sign*row.weight*(row.win-p);
          curvature += row.weight*p*(1-p);
        }
        const change = gradient/curvature;
        feature.value += change;
        maxChange = Math.max(maxChange,Math.abs(change));
        for (const {row,sign} of feature.rows) row.score += sign*change;
      }
      if (maxChange < 1e-6) break;
    }
    const strength = heroes => features(heroes).reduce((sum,[key]) => sum+(byFeature.get(key)?.value || 0),0);
    return {
      matches:examples.length,
      estimate(left,right) {
        const share = sigmoid(strength(left)-strength(right));
        const leftPercent = Math.round(100*share);
        return {left:leftPercent,right:100-leftPercent,share};
      }
    };
  }

  return Object.freeze({train});
});
