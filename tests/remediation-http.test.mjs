import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createApp} from '../server/app.mjs';
const NOW='2026-10-28T12:40:00.000Z';
const clock={now:()=>NOW,digest:s=>createHash('sha256').update(s).digest('hex')};
async function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'phorzen-remediation-http-'));const app=createApp({statePath:join(dir,'state.json'),clock});
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>{app.server.closeAllConnections();app.server.close(()=>{rmSync(dir,{recursive:true,force:true});resolve();});}));
  const origin=`http://127.0.0.1:${app.server.address().port}`;
  return {...app,post:async command=>{const response=await fetch(origin+'/api/command',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(command)});return {status:response.status,body:await response.json()};},get:async path=>{const response=await fetch(origin+path);return {status:response.status,body:await response.json()};}};
}
const upload={actorId:'client-avery',key:'remediation-http-upload',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-remediation.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC REMEDIATION HTTP'};
test('R1/R2 HTTP covered review, receipt recovery and replay return only own confirmation; revocation still denies',async t=>{
  const app=await fixture(t);const saved=await app.post(upload);assert.equal(saved.status,200);
  for(const command of [
    {actorId:'staff-maya',key:'remediate-http-other-invalid',type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'Other requirement'},
    {actorId:'supervisor-jules',key:'remediate-http-leave',type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'Leave'},
    {actorId:'supervisor-jules',key:'remediate-http-coverage',type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:'staff-noah',urgent:true,reason:'Urgent W9 only'}
  ])assert.equal((await app.post(command)).status,200);
  const command={actorId:'staff-noah',key:'remediate-http-review',type:'review',requirementId:'req-w9',versionId:saved.body.result.versionId,decision:'approved'};
  const done=await app.post(command),recovery=await app.get('/api/recovery?actorId=staff-noah&key=remediate-http-review'),retry=await app.post(command);
  assert.equal(done.body.view,undefined,'Closed task confirmation cannot substitute another practice projection.');
  for(const response of [done,recovery,retry]){assert.equal(response.status,200);assert(!JSON.stringify(response.body.result).includes('Texas license'));assert(!('readiness'in response.body.result));}
  assert.equal(recovery.body.state,'confirmed');assert.equal(retry.body.replayed,true);
  assert.equal((await app.get('/api/view?actorId=staff-noah&practiceId=p1')).status,403);
  await app.post({actorId:'supervisor-jules',key:'remediate-http-end-leave',type:'practice.set-leave',practiceId:'p1',onLeave:false,reason:'Owner returned'});
  assert.equal((await app.get('/api/recovery?actorId=staff-noah&key=remediate-http-review')).status,403);
});
test('R3 HTTP pause separates current readiness from earned reviewed milestone',async t=>{
  const app=await fixture(t),saved=await app.post(upload);
  await app.post({actorId:'staff-maya',key:'remediate-http-owner-review',type:'review',requirementId:'req-w9',versionId:saved.body.result.versionId,decision:'approved'});
  const pause=await app.post({actorId:'staff-maya',key:'remediate-http-pause',type:'application.pause',applicationId:'app-avery-united',reason:'Actual scoped pause'});assert.equal(pause.status,200);
  const client=(await app.get('/api/view?actorId=client-avery')).body;
  assert.equal(client.applications.find(a=>a.id==='app-avery-united').readiness.ready,false);
  assert.equal(client.milestones.find(m=>m.id==='app-avery-united:reviewed').complete,true);
});
test('R4 HTTP impossible receipt dates reject atomically; real offset-crossing provenance remains exact',async t=>{
  const app=await fixture(t);const before=readFileSync(app.store.path,'utf8');
  for(const receivedAt of ['2026-02-30T12:00:00Z','2026-04-31T12:00:00+05:00']){
    const rejected=await app.post({...upload,key:`bad-date-${receivedAt.slice(0,10)}`,receivedAt});assert.equal(rejected.status,400);assert.equal(rejected.body.code,'INVALID_TIME');assert.equal(readFileSync(app.store.path,'utf8'),before);
  }
  const valid=await app.post({...upload,key:'valid-offset-local-calendar',receivedAt:'2026-02-28T23:30:00-02:00'});assert.equal(valid.status,200);
  assert.equal(app.store.state.versions.find(v=>v.id===valid.body.result.versionId).receivedAt,'2026-03-01T01:30:00.000Z');
});
