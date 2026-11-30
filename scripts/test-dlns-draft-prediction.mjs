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
console.log('PASS next-slot prediction: recency, region and team fallback, matchup, draft order, legal heroes, and historical cutoff.');
