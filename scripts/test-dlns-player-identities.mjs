import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {Script,createContext} from 'node:vm';

const require=createRequire(import.meta.url);
const model=require('../dlns/model.js');
const history=require('../dlns/published-history.json');
const records=history.matches.flatMap(model.matchToRecords);
const directory=model.playerDirectory(records.map(row=>row.player));
const names=[...directory.values()].map(entry=>entry.name);

for(const [variant,preferred] of [
  [' Lystic ','lystic'],['braeden','Braeden'],['zirbzy','Zirbzy'],['rocaine','Rocaine'],
  ['sanya_sniper','Sanya_sniper'],['whitearmor','Whitearmor'],['average','AVG'],
  ['Aidanthedestroye','aidanthedestroyer'],['so\u00ffer','soyer'],['zxcbobi2011','zxcbobi'],['Adofan11','recon']
]){
  assert.equal(model.playerKey(variant),model.playerKey(preferred));
  assert.equal(model.playerLabel(variant,directory),preferred);
  assert.ok(names.includes(preferred));
}
for(const [a,b] of [['Stryde','Stryder'],['overseas','oses'],['Sniper','Sanya_sniper'],['lekmaluco','bacas']]){
  assert.notEqual(model.playerKey(a),model.playerKey(b));
}
assert.equal(model.playerKey('a.b'),'a.b','arbitrary punctuation is not ignored');
assert.notEqual(model.playerKey('a\u00ff'),model.playerKey('ay'),'accents are only merged by reviewed rules');

for(const match of history.matches){
  const ids=match.actions.filter(action=>action.type==='pick').map(action=>model.playerKey(action.player)).filter(Boolean);
  assert.equal(new Set(ids).size,ids.length,match.match_id+' has an alias collision');
}
const fixed=history.matches.find(match=>match.match_id==='48-NA-C-1');
assert.equal(fixed.actions.find(action=>action.hero==='Viscous').player,'Stryde');
assert.equal(history.matches.find(match=>match.match_id==='23-NA-C-1').actions.find(action=>action.hero==='Paige').player,'Stryder');
const duplicate=structuredClone(fixed), picks=duplicate.actions.filter(action=>action.type==='pick');
picks[0].player='AVG';picks[1].player='average';
assert.ok(model.validateMatch(duplicate).includes('A player cannot be assigned to two heroes.'));

const simulated={region:'NA',left:'Alpha',right:'Beta',slots:{left:{picks:['Haze','Abrams']},right:{picks:['Ivy']}}};
const recent=[
  {region:'NA',team:'Alpha',type:'Pick',hero:'Haze',player:'average',matchid:'60-NA-C-1'},
  {region:'NA',team:'Alpha',type:'Pick',hero:'Abrams',player:'AVG',matchid:'59-NA-C-1'},
  {region:'NA',team:'Beta',type:'Pick',hero:'Ivy',player:'Other',matchid:'60-NA-C-1'}
];
assert.deepEqual(model.suggestDraftPlayers(recent,simulated,{Haze:'average'}),{Ivy:'Other'});
assert.deepEqual(Object.values(model.suggestDraftPlayers(recent,simulated)).sort(),['AVG','Other']);

// Run the production grouping, stats and validation renderers against the full archive.
const html=fs.readFileSync(new URL('../DLNS.html',import.meta.url),'utf8');
const slice=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
const result={innerHTML:''}, flags={innerHTML:'',querySelectorAll:()=>[]}, count={textContent:''};
const context=createContext({
  DLNSModel:model,records,playerDirectory:directory,
  $:id=>({playerStatsResults:result,validationResults:flags,validationCount:count})[id],
  keyOf:values=>values.join('|'),esc:String,fmt:String,num:String,ih:String,
  playerRowsExpanded:false,sortRows(){},markSort(){},sorts:{player:{}},
  timeline:id=>model.timelineWeek(id),mo:id=>model.chronology(id),shiftLabel:d=>d.matchID
});
new Script(slice('function rawPlayerOf(', 'function countMaps(')
  +slice('function renderPlayerHeroPool(', 'function renderSubset(')
  +slice('function renderValidation(', 'function renderRosterMoves(')
  +'\nconst drafts=groupDrafts(false).drafts; renderPlayerStats(drafts); renderValidation(drafts);').runInContext(context);

assert.equal((result.innerHTML.match(/class="r playerStat"/g)||[]).length,directory.size);
const total=raw=>records.filter(r=>r.type==='Pick'&&model.playerKey(r.player)===model.playerKey(raw)).length;
assert.match(result.innerHTML,new RegExp('<b>AVG</b><div class="small muted">Also: average</div><\\/div><div>\\d+<\\/div><div>\\d+<\\/div><div>'+total('AVG')+'<\\/div>'));
assert.match(result.innerHTML,/<b>Stryde<\/b>/);
assert.match(result.innerHTML,/<b>Stryder<\/b>/);
assert.ok((flags.innerHTML.match(/Verified substitution/g)||[]).length>=2);
console.log('DLNS player identities: '+new Set(records.map(row=>row.player).filter(Boolean)).size+' raw names, '+directory.size+' player rows, no alias collisions, '+count.textContent+' validation issues.');
