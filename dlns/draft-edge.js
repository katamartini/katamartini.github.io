(function (root, factory) {
  const draftEdge = factory();
  if (typeof module === 'object' && module.exports) module.exports = draftEdge;
  else root.DLNSDraftEdge = draftEdge;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  const HALF_LIFE = 12;
  const PENALTIES = [0,100,350,650,1200];
  const POTENTIAL_WEIGHT = .40;
  const TEAM_SIZE = 6;
  const sigmoid = score => 1/(1+Math.exp(-score));
  const unique = values => [...new Set(values.filter(Boolean))];

  function features(heroes) {
    const sorted = unique(heroes).sort(), result = [];
    function add(start, members) {
      if (members.length) result.push([members.join('|'),PENALTIES[members.length]]);
      if (members.length < 4) {
        for (let i = start; i < sorted.length; i++) add(i+1,[...members,sorted[i]]);
      }
    }
    add(0,[]);
    return result;
  }
  function scoreResult(score) {
    const share = sigmoid(score), left = Math.round(100*share);
    return {left,right:100-left,share};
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
    // Don't infer higher-order effects from one or two appearances. Regularize
    // larger combos more strongly, even after clearing that threshold.
    for (const [key,feature] of byFeature) {
      if (feature.penalty >= PENALTIES[3] && feature.rows.length < 3) byFeature.delete(key);
    }
    // No intercept, so swapping sides always reverses the edge.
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
    const coefficients = [...byFeature].map(([key,{value}])=>[key.split('|'),value]).filter(([,value])=>value!==0);
    function remainingStrength(picked, available) {
      const n = available.size, k = TEAM_SIZE-picked.size;
      if (k <= 0 || n < k) return 0;
      // For a specified set of r missing heroes, the chance that all r
      // appear in a uniform k-of-n completion is (k)_r / (n)_r.
      // This is also the marginal for one team in a shared, no-replacement
      // completion of both rosters, so no hero is presumed picked twice.
      const probability = [1];
      for (let r = 1; r <= 4; r++) probability[r] = r<=k ? probability[r-1]*(k-r+1)/(n-r+1) : 0;
      let total = 0;
      for (const [members,value] of coefficients) {
        let missing = 0, fit = true;
        for (const hero of members) {
          if (picked.has(hero)) continue;
          if (!available.has(hero) || ++missing > k) { fit = false; break; }
        }
        if (fit && missing) total += probability[missing]*value;
      }
      return total;
    }
    return {
      matches:examples.length,
      estimate(left,right) {
        return scoreResult(strength(left)-strength(right));
      },
      project(left,right,{pool = [],bans = []} = {}) {
        const l = new Set(unique(left)), r = new Set(unique(right));
        const locked = strength(left)-strength(right);
        const blocked = new Set([...l,...r,...bans]);
        const available = new Set(unique(pool).filter(hero=>!blocked.has(hero)));
        const open = 2*TEAM_SIZE-l.size-r.size;
        const potential = open>0 && available.size>=open
          ? remainingStrength(l,available)-remainingStrength(r,available) : 0;
        return scoreResult(locked+POTENTIAL_WEIGHT*potential);
      }
    };
  }

  return Object.freeze({train});
});
