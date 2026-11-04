import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FileStore} from '../server/store.mjs';
const NOW='2026-10-28T12:40:00.000Z';
const clock={now:()=>NOW,digest:v=>createHash('sha256').update(v).digest('hex')};
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'v2-reviewer-remediate-'));const f={path:join(dir,'state.json'),store:null};f.store=new FileStore(f.path,clock);let serial=0;f.run=c=>f.store.command({key:`independent-operation-${++serial}`,...c});f.restart=()=>{f.store.close();f.store=new FileStore(f.path,clock);};t.after(()=>{f.store.close();rmSync(dir,{recursive:true,force:true});});return f;}
const upload={actorId:'client-avery',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-independent.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC independent remediation receipt'};
function covered(f){const v=f.run(upload).result;f.run({actorId:'supervisor-jules',type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'SYNTHETIC leave'});f.run({actorId:'supervisor-jules',type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:'staff-noah',urgent:true,reason:'SYNTHETIC W9 only'});const c={actorId:'staff-noah',key:'persisted-coverage-review',type:'review',requirementId:'req-w9',versionId:v.versionId,decision:'approved'};f.run(c);return c;}
function minimal(v){assert.deepEqual(Object.keys(v).sort(),['practiceId','state','taskId','versionId']);assert(!JSON.stringify(v).includes('readiness'));}
test('Narrow completed-task confirmation survives restart, without browsing or new commits',t=>{
 const f=fixture(t),c=covered(f);f.restart();const before=readFileSync(f.path,'utf8'),state=structuredClone(f.store.state);
 const r=f.store.recover(c.actorId,c.key);assert.equal(r.state,'confirmed');minimal(r.result);const replay=f.run(c);assert.equal(replay.replayed,true);minimal(replay.result);
 assert.deepEqual(f.store.state,state);assert.equal(readFileSync(f.path,'utf8'),before);assert.throws(()=>f.store.view(c.actorId,'p1'),e=>e.code==='FORBIDDEN');
 assert.throws(()=>f.run({...c,decision:'returned',reason:'SYNTHETIC conflicting payload'}),e=>e.code==='IDEMPOTENCY_CONFLICT');
});
test('Legacy receipt or legacy grant cannot acquire completed-task access after restart',t=>{
 for(const mode of ['receipt','grant']){const f=fixture(t),c=covered(f);if(mode==='receipt')delete f.store.state.receipts[`${c.actorId}:${c.key}`].authorization;else delete f.store.state.coverage[0].grantId;f.store.persist(f.store.state);f.restart();const before=readFileSync(f.path,'utf8');assert.throws(()=>f.store.recover(c.actorId,c.key),e=>e.code==='FORBIDDEN');assert.throws(()=>f.run(c),e=>e.code==='FORBIDDEN');assert.equal(readFileSync(f.path,'utf8'),before);}
});
test('Actual whole-practice owner change revokes former owner full-result receipt access',t=>{
 const f=fixture(t),v=f.run(upload).result,c={actorId:'staff-maya',key:'owner-full-review-result',type:'review',requirementId:'req-w9',versionId:v.versionId,decision:'approved'};const saved=f.run(c);assert('readiness'in saved.result);
 f.run({actorId:'admin-robin',type:'practice.reassign',practiceId:'p1',newOwnerId:'staff-noah',reason:'SYNTHETIC actual owner change'});f.restart();assert.throws(()=>f.store.recover(c.actorId,c.key),e=>e.code==='FORBIDDEN');assert.throws(()=>f.run(c),e=>e.code==='FORBIDDEN');assert.equal(f.store.recover('staff-noah',c.key).state,'unknown');assert(f.store.state.events.some(e=>e.type==='document.reviewed'&&e.actorId==='staff-maya'));
});
test('Scoped pause and pending replacement preserve earned review milestones without unblocking future work',t=>{
 const f=fixture(t);for(const [requirementId,content] of [['req-w9','SYNTHETIC W9'],['req-jordan','SYNTHETIC Jordan']]){const r=f.run({...upload,requirementId,syntheticContent:content}).result;f.run({actorId:'staff-maya',type:'review',requirementId,versionId:r.versionId,decision:'approved'});}
 f.run({actorId:'staff-maya',type:'application.pause',applicationId:'app-avery-united',reason:'SYNTHETIC scoped pause'});
 const replacement=f.run({...upload,requirementId:'req-license',syntheticContent:'SYNTHETIC pending replacement'}).result;
 const v=f.store.view('client-avery');for(const id of ['app-avery-united:reviewed','app-jordan-aetna:reviewed'])assert.equal(v.milestones.find(m=>m.id===id).complete,true);
 assert.equal(v.applications.find(a=>a.id==='app-avery-united').readiness.ready,false);assert.equal(v.applications.find(a=>a.id==='app-jordan-aetna').readiness.ready,true);
 assert.throws(()=>f.run({actorId:'staff-maya',type:'review',requirementId:'req-license',versionId:replacement.versionId,decision:'approved'}),e=>e.code==='WORK_PAUSED');assert.equal(f.store.state.versions.find(v=>v.id==='version-license-1').status,'approved');
});
test('Offset-bearing receipt/review guards compare actual UTC instants at one-millisecond boundaries',t=>{
 const f=fixture(t);let before=readFileSync(f.path,'utf8');assert.throws(()=>f.run({...upload,receivedAt:'2026-10-28T17:40:00.001+05:00'}),e=>e.code==='INVALID_TIME');assert.equal(readFileSync(f.path,'utf8'),before);
 const r=f.run({...upload,receivedAt:'2026-10-28T17:40:00+05:00'}).result;assert.equal(f.store.state.versions.find(v=>v.id===r.versionId).receivedAt,NOW);
 before=readFileSync(f.path,'utf8');const review={actorId:'staff-maya',type:'review',requirementId:'req-w9',versionId:r.versionId,decision:'approved'};
 assert.throws(()=>f.run({...review,occurredAt:'2026-10-28T08:39:59.999-04:00'}),e=>e.code==='INVALID_TIME');assert.equal(readFileSync(f.path,'utf8'),before);
 f.run({...review,occurredAt:'2026-10-28T08:40:00-04:00'});assert.equal(f.store.state.versions.find(v=>v.id===r.versionId).reviewedAt,NOW);
});
