import assert from 'node:assert/strict';
import prediction from '../dlns/draft-prediction.js';
import model from '../dlns/model.js';
const {build}=prediction;

const pool=['Abrams','Bebop','Ivy','Pocket','Warden','Yamato','Paradox'];
let serial=0;
function series(count,{week=68,region='EU',left='Alpha',right='Bravo',actions}){
  return Array.from({length:count},()=>({match_id:'fixture-'+(++serial),week,region,
    round:'Finals',game:serial,left_team:left,right_team:right,actions:actions.map(([type,order,hero,side='left'])=>({type,order,hero,side}))}));
}
const a=(name,order=1)=>[['pick',order,name]];
const q={pool,region:'EU',type:'pick',order:1,bans:3};
const history=[
  ...series(60,{left:'Fixture',actions:a('Pocket')}),
  ...series(30,{region:'NA',left:'Fixture',actions:a('Yamato')}),
  ...series(15,{left:'Alpha',right:'Bravo',actions:a('Ivy')}),
  ...series(15,{left:'Alpha',right:'Charlie',actions:a('Abrams')}),
  ...series(15,{left:'Alpha',actions:[['ban',1,'Warden']]}),
  ...series(15,{left:'Alpha',actions:[['ban',5,'Bebop']]})
];
const next=build(history,model);
assert.equal(next(q),'Pocket','regional fallback when team unknown');
assert.equal(next({...q,region:'NA'}),'Yamato','NA and EU can prefer different heroes');
assert.equal(next({...q,team:'alpha',opponent:'Bravo'}),'Ivy','team and opponent history matter');
assert.equal(next({...q,team:'Alpha',opponent:'Charlie'}),'Abrams');
assert.notEqual(next({...q,team:'Alpha',opponent:'Bravo',used:['Ivy']}),'Ivy');
assert.notEqual(next({...q,team:'Alpha',opponent:'Bravo',pool:pool.filter(h=>h!=='Ivy')}),'Ivy');
assert.equal(next({...q,type:'ban',team:'Alpha'}),'Warden','bans and picks have separate histories');
assert.equal(next({...q,type:'ban',order:5,team:'Alpha'}),'Bebop','mid-draft and opening bans differ');
assert.equal(next({...q,pool:[]}),null);
assert.equal(next({...q,used:pool}),null);
assert.equal(next({...q,pool:['Paradox']}),null,'do not show a hero without matching evidence');
assert.equal(build([],model)(q),null);

const old=series(35,{week:10,actions:a('Abrams')});
const recent=series(10,{week:65,actions:a('Ivy')});
const saved=series(1,{week:66,actions:a('Bebop')})[0];
const future=series(30,{week:67,actions:a('Pocket')});
assert.equal(build([...old,...recent],model)(q),'Ivy','recent frequencies outweigh stale ones');
assert.equal(build([...old,...recent,saved,...future],model,saved.match_id)({...q,used:['Ivy']}),'Abrams',
  'historic review cannot see the saved or later matches');
const reversed=series(10,{actions:[['pick',1,'Ivy','right']],right:'Alpha'});
assert.equal(build(reversed,model)({...q,team:'Alpha'}),'Ivy','team evidence follows identity, not its screen side');

function lineup(candidate, anchors=[]){
  const left=[...anchors,...Array.from({length:5-anchors.length},(_,i)=>'Left filler '+i)];
  return [...left.map((hero,i)=>['pick',[1,4,6,8,9][i],hero]),
    ['pick',11,candidate],
    ...Array.from({length:6},(_,i)=>['pick',[2,3,5,7,10,12][i],'Right filler '+i,'right'])];
}
const subtlePair=build([
  ...series(12,{actions:lineup('Pocket',['Ivy'])}),
  ...series(12,{actions:lineup('Warden')}),
  ...series(1,{actions:a('Warden',11)})
],model);
const end={...q,order:11,team:'Alpha',opponent:'Bravo',pool:['Pocket','Warden']};
assert.equal(subtlePair(end),'Warden','slightly more common standalone pick');
assert.equal(subtlePair({...end,allyPicks:['Ivy']}),'Pocket','a common same-team duo can change the forecast');
assert.equal(subtlePair({...end,enemyPicks:['Ivy']}),'Warden','enemy picks are not allies for pick forecasts');
assert.equal(subtlePair({...end,allyPicks:['Ivy'],used:['Pocket']}),'Warden','combo cannot revive a banned or picked hero');

const triadHistory=[
  ...series(12,{actions:lineup('Pocket',['Ivy','Abrams'])}),
  ...series(12,{actions:lineup('Pocket')}),
  ...series(12,{actions:lineup('Warden',['Ivy'])}),
  ...series(12,{actions:lineup('Warden',['Abrams'])}),
  ...series(1,{actions:a('Warden',11)}),
  ...series(5,{left:'Bravo',right:'Alpha',actions:[['ban',5,'Pocket']]}),
  ...series(6,{left:'Bravo',right:'Alpha',actions:[['ban',5,'Warden']]})
];
const triad=build(triadHistory,model);
assert.equal(triad({...end,allyPicks:['Ivy']}),'Warden','neither pair on its own favors Pocket');
assert.equal(triad({...end,allyPicks:['Abrams']}),'Warden');
assert.equal(triad({...end,allyPicks:['Ivy','Abrams']}),'Pocket','the trio adds evidence beyond the individual duos');
const ban={...end,team:'Bravo',opponent:'Alpha',type:'ban',order:5};
assert.equal(triad(ban),'Warden');
assert.equal(triad({...ban,enemyPicks:['Ivy','Abrams']}),'Pocket','a ban can deny a known enemy trio');
assert.equal(triad({...ban,allyPicks:['Ivy','Abrams']}),'Warden','bans do not deny combos on the acting team');
console.log('PASS next-slot prediction: recency, region and team fallback, matchup, draft order, legal heroes, historical cutoff, and duo/trio pick and ban adjustments.');
