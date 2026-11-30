import assert from 'node:assert/strict';
import edge from '../dlns/draft-edge.js';
import model from '../dlns/model.js';

const left=['Abrams','Bebop','Calico','Dynamo','Ivy','Paradox'];
const right=['Billy','Haze','Lash','Mina','Seven','Warden'];
const actions=[...left.map(hero=>({type:'pick',hero,side:'left'})),...right.map(hero=>({type:'pick',hero,side:'right'}))];
function match(week,game,winner){
  return {match_id:week+'-EU-F-'+game,week,game,region:'EU',round:'Finals',winner,actions};
}
const newerWins=Array.from({length:12},(_,i)=>match(50,i+1,'left'));
const olderLosses=Array.from({length:12},(_,i)=>match(1,i+1,'right'));
const latest=match(51,1,'right');
const later=match(52,1,'right');
const history=[...newerWins,...olderLosses,{...latest,winner:''},
  {...latest,match_id:'incomplete',actions:actions.slice(1)},
  {...latest,match_id:'duplicate',actions:[actions[1],...actions.slice(1)]}];

const fitted=edge.train(history,model);
assert.equal(fitted.matches,24);
assert.deepEqual(fitted.estimate([],[]),{left:50,right:50,share:.5});
assert.deepEqual(fitted.estimate(['Unseen Hero'],[]),{left:50,right:50,share:.5});
assert.deepEqual(edge.train([],model).estimate(left,right),{left:50,right:50,share:.5});
const projected=fitted.estimate(left,right),swapped=fitted.estimate(right,left);
assert.ok(projected.left>50,'recent same-draft wins outweigh the older losses');
assert.equal(projected.left+projected.right,100);
assert.equal(projected.left,swapped.right);
assert.equal(projected.right,swapped.left);
assert.notEqual(fitted.estimate(left.slice(0,3),right.slice(0,2)).left,50);
assert.deepEqual(fitted.estimate([...left].reverse(),[...right].reverse()),projected);
assert.deepEqual(edge.train([...history,latest,later],model,latest.match_id).estimate(left,right),projected,
  'reviewing a saved match uses only earlier matches');
const duplicatePicks=[...left,left[0],''];
assert.deepEqual(fitted.estimate(duplicatePicks,right),projected);

const balanced=[...newerWins,...newerWins.map((game,i)=>({...game,match_id:'loss'+i,winner:'right'}))];
assert.deepEqual(edge.train(balanced,model).estimate(left,right),{left:50,right:50,share:.5});
console.log('PASS draft edge: neutral, complementary, side swap, live partial picks, recency, invalid history exclusion, and no future data in review.');
