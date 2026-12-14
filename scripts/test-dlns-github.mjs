import assert from 'node:assert/strict';
import fs from 'node:fs';
import {archiveSnapshot,githubWriteFixture} from './test-dlns-fixture.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),model=require('../dlns/model.js');
const validate=require('../dlns/local-store.js')(model,null).validate;
const create=require('../dlns/github-store.js');
const original=githubWriteFixture();
let data=structuredClone(original),sha='sha1',owner=66887569,writeError=0,networkError=false,writes=0,requests=[];
const response=(body,status=200)=>({ok:status===200,status,json:async()=>body,text:async()=>JSON.stringify(body)});
const fake=async(url,options)=>{
 requests.push({url,options});assert.ok(url.startsWith('https://api.github.com/'));assert.equal(options.redirect,'error');
 if(url.endsWith('/user'))return response({id:owner,login:'katamartini'});
 if(url.endsWith('/katamartini.github.io'))return response({owner:{id:66887569},full_name:'katamartini/katamartini.github.io',permissions:{push:true}});
 if(options.method==='PUT'){
   writes++; if(networkError)throw Error('fake network failure');if(writeError)return response({},writeError);
   const payload=JSON.parse(options.body);assert.equal(payload.sha,sha);data=JSON.parse(Buffer.from(payload.content,'base64').toString());sha='sha'+(writes+1);
   assert.equal(data.changes,undefined);assert.equal(data.provenance,undefined);return response({content:{sha},commit:{sha:'commit'+writes}});
 }
 return response({type:'file',sha,encoding:'base64',content:Buffer.from(JSON.stringify(data)).toString('base64')});
};
const store=create(model,validate,fake);
await assert.rejects(store.connect('invalid'),/fine-grained/);assert.equal(requests.length,0);
owner=1;await assert.rejects(store.connect('github_pat_TEST'),/Only/);assert.equal(store.user,null);owner=66887569;
let state=await store.connect('github_pat_TEST');assert.equal(state.matches.length,original.matches.length);
assert.equal(store.user.id,66887569);
const match=structuredClone(state.matches[0]);match.winner=match.winner==='left'?'right':'left';
state=await store.saveMatch(match,1,match.match_id,state.version);assert.equal(state.matches.find(m=>m.match_id===match.match_id).revision,2);
assert.equal(state.matches.length,original.matches.length);assert.deepEqual(state.matches.filter(m=>m.match_id!==match.match_id),original.matches.filter(m=>m.match_id!==match.match_id));
await assert.rejects(store.saveMatch(match,1,match.match_id,state.version),/changed/);
await assert.rejects(store.saveMatch(match,null,null,state.version),/exists/);
await assert.rejects(store.saveMatch({...match,actions:[]},2,match.match_id,state.version),/Complete/);
await assert.rejects(store.saveMatch(match,2,match.match_id,'old'),/History changed/);
assert.equal(writes,1);
const added={name:'日本語 team',region:'EU'};
state=await store.addTeam(added.name,added.region,state.version);
assert.deepEqual(state.teams.filter(team=>team.name===added.name),[added]);
assert.deepEqual(state.teams.filter(team=>team.name!==added.name),original.teams);
writeError=409;await assert.rejects(store.saveMatch(match,2,match.match_id,state.version),/rejected/);assert.equal(store.uncertain,false);assert.equal(writes,3);
writeError=0;state=await store.connect('github_pat_TEST');networkError=true;
await assert.rejects(store.saveMatch(match,2,match.match_id,state.version),/unknown/);assert.equal(store.uncertain,true);networkError=false;
store.disconnect();assert.equal(store.user,null);await assert.rejects(store.read(),/Connect/);
assert.ok(!fs.readFileSync(new URL('../dlns/github-store.js',import.meta.url),'utf8').includes('localStorage'));
// Validate the real maintained snapshot separately without mocking its contents.
const published=validate(JSON.parse(fs.readFileSync(new URL('../dlns/published-history.json',import.meta.url))));
const archive=new Map(archiveSnapshot().matches.map(match=>[match.match_id,match]));
// Only these independently verified historical fields may differ from the archive.
const corrections=new Map([
  ['44-NA-F-1',[{order:3,side:'right',field:'player',before:'Lomein',after:'AVG'}]],
  ['45-NA-F-3',[{order:10,side:'right',field:'player',before:'Saiah',after:'Fishcake'}]],
  ['48-NA-C-1',[{order:3,side:'right',field:'player',before:'Stryder',after:'Stryde'}]],
  ['53-EU-F-1',[
    {order:11,side:'right',field:'hero',before:'Paradox',after:'Mirage'},
    {order:12,side:'left',field:'hero',before:'Mirage',after:'Paradox'}
  ]]
]);
// These three broadcast-verified side corrections predate the identity cleanup.
const sideCorrections=new Set(['48-NA-C-1','49-NA-C-1','50-EU-F-1']);
const other=side=>side==='left'?'right':'left';
function restoreArchiveSides(match){
  if(!sideCorrections.has(match.match_id))return;
  match.first_pick=other(match.first_pick);
  for(const action of match.actions)action.side=other(action.side);
  if(match.match_id!=='49-NA-C-1')return;
  [match.left_team,match.right_team]=[match.right_team,match.left_team];
  match.winner=other(match.winner);
  // Shift 49 also rebuilt the order of each pick/ban pair.
  for(let i=0;i<match.actions.length;i+=2){
    const left=match.actions[i],right=match.actions[i+1];
    [left.hero,right.hero]=[right.hero,left.hero];
    [left.player,right.player]=[right.player,left.player];
  }
}
const verifiedCorrections=new Set();
for(const match of published.matches){
  if(match.source!=='google-sheet')continue;
  const baseline=archive.get(match.match_id);
  assert.ok(baseline,match.match_id);
  const restored=structuredClone(match);
  restoreArchiveSides(restored);
  let filled=0;
  for(const [i,action] of restored.actions.entries()){
    const prior=baseline.actions[i];
    if(prior?.type==='pick' && !prior.player && action.player){
      action.player=prior.player;
      filled++;
    }
  }
  const fixes=corrections.get(match.match_id);
  if(fixes){
    for(const {order,side,field,before,after} of fixes){
      const i=baseline.actions.findIndex(action=>action.type==='pick'&&action.order===order&&action.side===side);
      assert.notEqual(i,-1,match.match_id);
      assert.equal(baseline.actions[i][field],before,match.match_id);
      assert.equal(restored.actions[i][field],after,match.match_id);
      restored.actions[i][field]=before;
    }
    verifiedCorrections.add(match.match_id);
  }
  if(filled||fixes||sideCorrections.has(match.match_id)){
    const preRevisionBackfill=sideCorrections.has(match.match_id)&&!fixes&&match.revision===baseline.revision;
    if(!preRevisionBackfill)assert.ok(match.revision>baseline.revision && Number.isFinite(Date.parse(match.updated_at)),match.match_id);
    restored.revision=baseline.revision;
    if(Object.hasOwn(baseline,'updated_at'))restored.updated_at=baseline.updated_at;
    else delete restored.updated_at;
  }
  assert.deepEqual(restored,baseline,match.match_id);
}
assert.deepEqual(verifiedCorrections,new Set(corrections.keys()));
console.log('PASS GitHub owner/token validation, public dataset preservation, UTF-8, revisions, duplicate/invalid/stale rejection, conflict and ambiguous-write lockout, disconnect, and original snapshot preservation with blank-only player backfills and explicit historical corrections.');
