/* Project rank changes without mutating the published history or blocking the UI. */
(function (root) {
  'use strict';
  const fields = ['heroes','duos','trios','quads','fives','sixes'];
  const keyOf = heroes => [...heroes].sort((a,b)=>a.localeCompare(b)).join('|');

  function subsets(n,k,visit) {
    const selected = [];
    function walk(start) {
      if (selected.length === k) { visit(selected); return; }
      for (let i=start; i<=n-k+selected.length; i++) {
        selected.push(i); walk(i+1); selected.pop();
      }
    }
    walk(0);
  }

  // Aggregate additions and replacements so opening a saved, unchanged draft is a no-op.
  function countChanges(removed, added) {
    const changes = fields.map(()=>new Map());
    for (const [teams, delta] of [[removed,-1],[added,1]]) for (const heroes of teams) {
      for (let size=1; size<=heroes.length; size++) subsets(heroes.length,size,indices=>{
        const key = keyOf(indices.map(i=>heroes[i])), map = changes[size-1];
        const count = (map.get(key)||0)+delta;
        if (count) map.set(key,count); else map.delete(key);
      });
    }
    return Object.fromEntries(fields.map((field,i)=>[field,changes[i]]));
  }

  function prepare(heroes,maps,changes,weights) {
    const ids = new Map(heroes.map((hero,i)=>[hero,i]));
    const choose = Array.from({length:7},()=>new Float64Array(heroes.length+1));
    choose[0].fill(1);
    for(let k=1;k<=6;k++) for(let n=k;n<=heroes.length;n++) choose[k][n]=choose[k-1][n-1]+choose[k][n-1];

    // Index ascending hero subsets by their combinatorial index; no strings in the hot loop.
    const index = combo => {
      let sum=0;
      for(let k=0;k<combo.length;k++)sum+=choose[k+1][combo[k]];
      return sum;
    };
    const lookup = key => {
      const combo=key.split('|').map(hero=>ids.get(hero)).sort((a,b)=>a-b);
      return combo.every(Number.isInteger) ? index(combo) : -1;
    };
    const seen = [], logs = [];
    fields.forEach((field,i)=>{
      const counts = new Map(maps[field]);
      for (const [key,delta] of changes[field]) counts.set(key,(counts.get(key)||0)+delta);
      const used = seen[i] = new Set();
      const values = logs[i] = i<5 ? new Float64Array(choose[i+1][heroes.length]) : null;
      for (const [key,count] of counts) {
        if (count<=0) continue;
        const j=lookup(key);
        if (j<0) continue;
        used.add(j);
        if (values) values[j]=Math.log1p(count);
      }
    });

    return function rank(size,targets) {
      const largest = size<4 ? 2 : Math.min(size,5);
      const coefficients = size<4 ? [1,2] : fields.map(field=>weights[field]);
      const selectors = [];
      for (let k=1;k<=largest;k++) {
        const group=[];
        subsets(size,k,positions=>group.push([...positions]));
        selectors.push(group);
      }
      function score(combo) {
        let total=0;
        for(let k=0;k<largest;k++) {
          const positions=selectors[k], values=logs[k];
          let sum=0;
          for(let s=0;s<positions.length;s++){
            const p=positions[s];
            let j=0;
            for(let i=0;i<p.length;i++) j+=choose[i+1][combo[p[i]]];
            sum+=values[j];
          }
          total+=coefficients[k]*(sum/positions.length);
        }
        return total;
      }
      const results = {}, live = [], membership = seen[size-1];
      for (const key of targets) {
        const combo=key.split('|').map(hero=>ids.get(hero)).sort((a,b)=>a-b);
        if (membership.has(index(combo))) results[key]={seen:true};
        else live.push({key,combo,total:score(combo)});
      }
      if (!live.length) return results;
      const tieOrder = (a,b) => {
        if (size>=4) return a.key.localeCompare(b.key);
        for (let i=0;i<size;i++) if (a.combo[i]!==b.combo[i]) return a.combo[i]-b.combo[i];
        return 0;
      };
      live.sort((a,b)=>b.total-a.total||tieOrder(a,b));
      const starts = new Float64Array(live.length+1);
      subsets(heroes.length,size,combo=>{
        if(membership.has(index(combo)))return;
        const total=score(combo);
        let lo=0, hi=live.length, key;
        while(lo<hi){
          const mid=(lo+hi)>>>1, target=live[mid];
          const order=total===target.total
            ? tieOrder({combo,get key(){return key??=keyOf(combo.map(i=>heroes[i]));}},target)
            : target.total-total;
          if(order<0)hi=mid;else lo=mid+1;
        }
        starts[lo]++;
      });
      let count=0;
      live.forEach((item,i)=>{count+=starts[i];results[item.key]={rank:count+1};});
      return results;
    };
  }

  if (typeof module==='object' && module.exports) module.exports={countChanges,prepare};
  else if (typeof document==='object') root.DLNSRankProjection={countChanges};
  else {
    let rank;
    root.onmessage=({data})=>{
      if(data.heroes) rank=prepare(data.heroes,data.maps,data.changes,data.weights);
      else root.postMessage({size:data.size,results:rank(data.size,data.targets)});
    };
  }
})(typeof self==='object'?self:globalThis);
