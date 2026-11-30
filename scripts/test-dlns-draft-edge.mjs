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

const logit = p => Math.log(p/(1-p));
const close = (x,y) => assert.ok(Math.abs(x-y)<1e-10,`${x} != ${y}`);
function isolatedCombo(fit,heroes){
  let contribution=0;
  for(let mask=0;mask<2**heroes.length;mask++){
    const subset=heroes.filter((_,i)=>mask&(1<<i));
    contribution+=(-1)**(heroes.length-subset.length)*logit(fit.estimate(subset,[]).share);
  }
  return contribution;
}
const learn=edge.train(newerWins,model), sparse=edge.train(newerWins.slice(0,2),model);
for(const size of [3,4]){
  assert.ok(isolatedCombo(learn,left.slice(0,size))>.001,`fit a real ${size}-hero contribution`);
  close(isolatedCombo(sparse,left.slice(0,size)),0);
}
const l=left.slice(0,5),r=right.slice(0,5),candidates=[left[5],right[5],'Neutral'];
const pool=[...l,...r,...candidates,'Yamato'];
const withBan=learn.project(l,r,{pool,bans:['Yamato']});
assert.notEqual(withBan.share,learn.project(l,r,{pool}).share,'removing a legal option changes the projection');
assert.deepEqual(withBan,learn.project(l,r,{pool:candidates}),'already locked and banned heroes are not in the remaining pool');
const scores=candidates.flatMap(a=>candidates.filter(b=>b!==a).map(b=>logit(learn.estimate([...l,a],[...r,b]).share)));
const locked=logit(learn.estimate(l,r).share);
close(logit(withBan.share),.60*locked+.40*scores.reduce((sum,x)=>sum+x,0)/scores.length);
close(withBan.share+learn.project(r,l,{pool,bans:['Yamato']}).share,1);
assert.equal(withBan.left+withBan.right,100);
assert.deepEqual(learn.project([],[],{pool}),{left:50,right:50,share:.5});
assert.deepEqual(learn.project(left,right,{pool}),learn.estimate(left,right),'no lookahead after the final pick');
assert.deepEqual(learn.project(l,r,{pool:['Neutral']}),learn.estimate(l,r),'no lookahead if both teams cannot finish');
console.log('PASS draft edge: higher-order terms and sparse-history guards, exact legal-completion average, bans, side symmetry, completed drafts, recency, and historical cutoff.');
