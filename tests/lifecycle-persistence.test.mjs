import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { FileStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';
import { execute, advanceLocalClock, view } from '../build/domain/service.js';

const NOW='2026-10-28T12:40:00.000Z', A='app-avery-united', B='app-jordan-aetna';
const C='client-avery',S='staff-maya';
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'phorzen-v2-lifecycle-persistence-')),stores=[];let now=NOW;
  const clock={now:()=>now,digest:value=>createHash('sha256').update(value).digest('hex')};
  t.after(()=>{for(const store of stores)store.close();rmSync(dir,{recursive:true,force:true});});
  return {dir,clock,time(value){now=value;},foundation(){const store=new FileStore(join(dir,'local-state.json'),clock);stores.push(store);return store;},open(file='lifecycle-state.json',seed=syntheticLifecycleSeed){const store=new FileStore(join(dir,file),clock,{seed});stores.push(store);return store;}};
}
function upload(store,key,requirementId='req-w9',content='SYNTHETIC PERSISTED LIFECYCLE SAMPLE'){
  return store.command({actorId:C,key,type:'upload',requirementId,source:'portal',fileName:'synthetic-lifecycle-persist.txt',receivedAt:NOW,syntheticContent:content}).result;
}
function reviewed(store,key,requirementId='req-w9',content){const received=upload(store,`${key}-upload`,requirementId,content);store.command({actorId:S,key:`${key}-review`,type:'review',requirementId,versionId:received.versionId,decision:'approved'});return received;}
function ready(store){reviewed(store,'persist-w9');return store;}
function send(store){return store.command({actorId:S,key:'persist-initial-submission',type:'payer.submit',applicationId:A,occurredAt:NOW,method:'portal',reference:'SYN-PERSISTED-SUBMISSION'}).result;}
function finalPhone(store,effectiveAt='2026-10-28T11:40:00Z'){
  return store.command({actorId:S,key:'persist-final-phone',type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-PERSISTED-FINAL',externalEventId:'SYN-PERSISTED-FINAL-EVENT',summary:'Payer confirmed final participation.',sourceSummary:'SYNTHETIC INTERNAL SOURCE',effectiveAt,finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false}).result;
}
const application=store=>store.state.applications.find(a=>a.id===A);

test('foundation and lifecycle state files stay independent across writes and restarts',t=>{
  const f=fixture(t),core=f.foundation(),lifecycle=f.open();
  const beforeCore=readFileSync(core.path,'utf8'),beforeLife=readFileSync(lifecycle.path,'utf8');
  core.command({actorId:S,key:'foundation-only-request',type:'request',requirementId:'req-jordan'});
  assert.equal(readFileSync(lifecycle.path,'utf8'),beforeLife);
  const afterCore=readFileSync(core.path,'utf8');assert.notEqual(afterCore,beforeCore);
  ready(lifecycle);send(lifecycle);finalPhone(lifecycle);
  assert.equal(readFileSync(core.path,'utf8'),afterCore);
  assert.equal(core.state.payer,undefined);assert.equal(lifecycle.state.payer.submissions.length,1);
  lifecycle.close();core.close();
  const restoredLife=f.open(),restoredCore=f.foundation();
  assert.equal(restoredLife.state.payer.outcomes.length,1);assert.equal(restoredCore.state.payer,undefined);
  assert.equal(readFileSync(restoredCore.path,'utf8'),afterCore);
});

test('phone final confirmation and later matching proof remain additive and idempotent after restart',t=>{
  const f=fixture(t);let store=ready(f.open());send(store);const outcome=finalPhone(store);
  const pending=store.state.payer.outcomes.find(o=>o.id===outcome.outcomeId),original=structuredClone(store.state.payer.submissions[0]);
  const pendingTask=store.state.tasks.find(task=>task.id===pending.taskId);assert.equal(pendingTask.ownerId,S);
  const proof=reviewed(store,'persist-final-letter',pending.proofRequirementId,'SYNTHETIC MATCHING WRITTEN FINAL LETTER');
  const attach={actorId:S,key:'persist-matching-confirmation',type:'payer.attach-confirmation',applicationId:A,outcomeId:pending.id,versionId:proof.versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:pending.effectiveAt,occurredAt:NOW};
  const result=store.command(attach).result,prior=structuredClone(store.state);store.close();store=f.open();
  assert.equal(store.recover(S,'persist-final-phone').state,'confirmed');assert.equal(store.recover(C,'persist-final-letter-upload').state,'confirmed');assert.equal(store.recover(S,attach.key).state,'confirmed');
  const replay=store.command(attach);assert.equal(replay.replayed,true);assert.deepEqual(replay.result,result);assert.deepEqual(store.state,prior);
  assert.deepEqual(store.state.payer.submissions[0],original);assert.equal(store.state.payer.evidence.length,1);
  assert.equal(store.state.payer.outcomes[0].reference,'SYN-PERSISTED-FINAL');assert.equal(store.state.payer.outcomes[0].writtenProofPending,false);
  assert.equal(application(store).status,'Active in Network');assert.equal(application(store).submittedAt,NOW);
  assert.equal(store.state.events.filter(e=>e.credit==='submission').length,1);assert.equal(store.state.events.filter(e=>e.credit==='followup').length,1);
  assert.equal(store.state.notices.filter(n=>n.kind==='outcome').length,1);
  assert.equal(store.state.blobs.find(b=>b.id===store.state.versions.find(v=>v.id===proof.versionId).blobId).content,'SYNTHETIC MATCHING WRITTEN FINAL LETTER');
});

test('clock activation and its automatic audit persist once across process restarts',t=>{
  const f=fixture(t);let store=f.open();finalPhone(store,'2026-10-29T12:40:00Z');
  assert.equal(application(store).status,'Approved');store.close();f.time('2026-10-29T12:40:00Z');store=f.open();
  const activated=store.tick();assert.equal(activated.changed,true);assert.equal(application(store).status,'Active in Network');
  assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,1);
  const saved=readFileSync(store.path,'utf8');store.close();store=f.open();
  assert.deepEqual(store.tick(),{changed:false});assert.equal(readFileSync(store.path,'utf8'),saved);
  assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,1);
  assert.equal(store.state.events.find(e=>e.type==='payer.activated').actorId,'system-local-activation');
});

test('S09 failed activation commit retains approved state and audit, blocks automatic retry, resumes only after explicit post-fix action',t=>{
  const f=fixture(t),store=f.open();finalPhone(store,'2026-10-29T12:40:00Z');
  const beforeDisk=readFileSync(store.path,'utf8'),beforeState=structuredClone(store.state);let commitCalls=0;
  store.beforeCommit=()=>{commitCalls++;throw new Error('SYNTHETIC PRIVATE PAYLOAD MUST NOT LEAK');};
  f.time('2026-10-29T12:40:00Z');assert.throws(()=>store.tick());
  assert.equal(store.auditBlocked,true);assert.equal(application(store).status,'Approved');assert.equal(readFileSync(store.path,'utf8'),beforeDisk);assert.deepEqual(store.state,beforeState);
  assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,0);
  const report=JSON.parse(readFileSync(join(f.dir,'audit-persistence-failures.json'),'utf8'));assert.equal(report.occurrences,1);assert.equal(report.diagnostics,'ATOMIC_AUDIT_PERSISTENCE_FAILED');assert(!JSON.stringify(report).includes('PRIVATE PAYLOAD'));
  assert.deepEqual(store.tick(),{changed:false,auditBlocked:true});assert.equal(commitCalls,1);
  store.beforeCommit=undefined;assert.deepEqual(store.tick(),{changed:false,auditBlocked:true});assert.equal(application(store).status,'Approved');
  store.command({actorId:S,key:'explicit-after-audit-fix',type:'request',requirementId:'req-jordan'});
  assert.equal(store.auditBlocked,false);assert.equal(application(store).status,'Approved');
  assert.deepEqual(store.tick(),{changed:true});assert.equal(application(store).status,'Active in Network');assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,1);
});

// Exercise the actual HTTP request handler without opening a socket or enabling a
// listener. Loopback binding/transport is covered by the existing HTTP suite.
async function handlerRequest(server,command){
  const port=4787;server.address=()=>({address:'127.0.0.1',family:'IPv4',port});
  const req=Readable.from([Buffer.from(JSON.stringify(command))]);req.method='POST';req.url='/api/command';req.headers={host:`127.0.0.1:${port}`,origin:`http://127.0.0.1:${port}`,'content-type':'application/json'};
  return new Promise((resolve,reject)=>{
    const headers={};const res={statusCode:200,setHeader(k,v){headers[k]=v;},writeHead(status,more={}){this.statusCode=status;Object.assign(headers,more);},end(body){try{resolve({status:this.statusCode,headers,body:JSON.parse(body)});}catch(error){reject(error);}}};
    server.emit('request',req,res);
  });
}

test('client HTTP command cannot impersonate automatic activation system identity',async t=>{
  const f=fixture(t),prepared=f.open();finalPhone(prepared);const disk=readFileSync(prepared.path,'utf8');assert(prepared.state.identities.some(i=>i.id==='system-local-activation'));prepared.close();
  const app=createApp({statePath:prepared.path,clock:f.clock,slice:'lifecycle'});t.after(()=>{app.server.emit('close');app.store.close();});
  const response=await handlerRequest(app.server,{actorId:'system-local-activation',role:'admin',key:'forged-system-command',type:'request',requirementId:'req-w9'});
  assert.equal(response.status,403);assert.equal(response.body.code,'FORBIDDEN');assert.equal(readFileSync(app.store.path,'utf8'),disk);
  assert.equal(app.store.recover('client-avery','forged-system-command').state,'unknown');
});

test('foundation HTTP mode cannot enable payer commands or mutate its accepted synthetic state',async t=>{
  const f=fixture(t),prepared=f.foundation();const before=readFileSync(prepared.path,'utf8');prepared.close();
  const app=createApp({statePath:prepared.path,clock:f.clock,slice:'foundation'});t.after(()=>app.server.emit('close'));
  const response=await handlerRequest(app.server,{actorId:'admin-robin',key:'foundation-mode-cannot-enable-payer',type:'payer.outcome',applicationId:A});
  assert.equal(response.status,400);assert.equal(response.body.code,'COMMAND_DISABLED');assert.equal(app.store.state.payer,undefined);assert.equal(readFileSync(app.store.path,'utf8'),before);
});

test('lifecycle seeded persistence contains only synthetic bytes and local disabled integration settings',t=>{
  const f=fixture(t),store=ready(f.open());send(store);finalPhone(store);
  assert(store.state.blobs.every(blob=>blob.synthetic===true&&blob.content.startsWith('SYNTHETIC')));
  assert.equal(store.state.settings.delivery,'local-simulation');assert.equal(store.state.settings.taskDistribution,false);
  assert(store.state.effects.every(effect=>effect.environment==='local-v2'&&effect.state==='pending'));
  assert(!existsSync(join(f.dir,'.env')));assert(!existsSync(join(f.dir,'production-state.json')));
});

test('normal review of an activation prerequisite clears only its scoped activation gate without fake sending',()=>{
  let state=syntheticLifecycleSeed(),n=0,now=NOW;
  const rt={now:()=>now,digest:s=>createHash('sha256').update(s).digest('hex')};
  const run=c=>{const out=execute(state,{key:`activation-prereq-${++n}`,...c},rt);state=out.state;return out.result;};
  const request=run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-NORMAL-ACTIVATION-PREREQ',title:'Actual final-condition proof',reason:'Specific payer activation prerequisite',stage:'activation',blocking:true});
  run({actorId:S,type:'payer.document-request',applicationId:B,requestId:'SYN-UNRELATED-ACTIVATION-PREREQ',title:'Other application proof',reason:'Unrelated final condition',stage:'activation',blocking:true});
  run({actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-ACTIVATION-PREREQ-FINAL',externalEventId:'SYN-ACTIVATION-PREREQ-EVENT',summary:'Payer confirmed final participation.',sourceSummary:'Internal source',effectiveAt:'2026-10-28T11:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false});
  assert.equal(state.applications.find(a=>a.id===A).status,'Approved');
  const received=run({actorId:C,type:'upload',requirementId:request.requirementId,source:'portal',fileName:'synthetic-activation-prereq.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC ACTUAL ACTIVATION PREREQUISITE'});
  assert.equal(state.applications.find(a=>a.id===A).status,'Approved');
  run({actorId:S,type:'review',requirementId:request.requirementId,versionId:received.versionId,decision:'approved'});
  state=advanceLocalClock(state,rt).state;
  const projected=view(state,C).applications;
  assert.equal(projected.find(a=>a.id===A).lifecycle.blockers.find(b=>b.id===request.blockerId).status,'resolved');
  assert.equal(projected.find(a=>a.id===B).lifecycle.blockers[0].status,'open');
  assert.equal(state.applications.find(a=>a.id===A).status,'Active in Network');assert.equal(state.applications.find(a=>a.id===B).status,'Pending');
  assert.equal(state.payer.submissions.length,0);assert.equal(state.payer.supplementalSends.length,0);assert.equal(state.events.filter(e=>e.credit==='submission').length,0);
});

test('already active final confirmation rejects new routine final event and staff deactivation-by-future-date',t=>{
  const f=fixture(t),store=f.open();finalPhone(store);const before=structuredClone(store.state);f.time('2026-10-28T13:40:00Z');
  const base={actorId:S,key:'active-final-new-source',type:'payer.outcome',applicationId:A,occurredAt:'2026-10-28T13:40:00Z',status:'Active in Network',basis:'phone',reference:'SYN-NEW-ACTIVE-REFERENCE',externalEventId:'SYN-NEW-ACTIVE-EVENT',summary:'Actual further confirmation.',sourceSummary:'Internal source',effectiveAt:'2026-10-28T11:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false};
  assert.throws(()=>store.command(base),e=>e.code==='FINAL_EVIDENCE_ONLY');
  assert.throws(()=>store.command({...base,key:'active-final-future-source',effectiveAt:'2026-10-30T12:40:00Z'}),e=>e.code==='ADMIN_APPROVAL_REQUIRED');
  assert.deepEqual(store.state,before);assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,1);
});

test('legacy active state cannot be used to invent a new activation history',t=>{
  const f=fixture(t),store=f.open('legacy-lifecycle.json',()=>{const s=syntheticLifecycleSeed();const a=s.applications.find(a=>a.id===A);a.status='Active in Network';a.networkParticipation='in_network';return s;});
  const before=readFileSync(store.path,'utf8');assert.throws(()=>finalPhone(store),e=>e.code==='LEGACY_CONTEXT_REQUIRED');
  assert.equal(readFileSync(store.path,'utf8'),before);assert.equal(store.state.payer.outcomes.length,0);assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,0);
  assert.deepEqual(store.tick(),{changed:false});assert.equal(application(store).submittedAt,undefined);
});

test('required-audit failure recovery latch survives restart and cannot auto-activate before explicit repaired retry',t=>{
  const f=fixture(t);let store=f.open();finalPhone(store,'2026-10-29T12:40:00Z');f.time('2026-10-29T12:40:00Z');
  store.beforeCommit=()=>{throw new Error('SYNTHETIC INJECTED FAILURE');};assert.throws(()=>store.tick());
  const blocked=readFileSync(store.path,'utf8');assert(existsSync(store.recoveryMarker));store.close();
  store=f.open();assert.equal(store.auditBlocked,true);assert.deepEqual(store.tick(),{changed:false,auditBlocked:true});
  assert.equal(readFileSync(store.path,'utf8'),blocked);assert.equal(application(store).status,'Approved');
  store.command({actorId:S,key:'explicit-repaired-restart-retry',type:'request',requirementId:'req-jordan'});
  assert.equal(existsSync(store.recoveryMarker),false);assert.equal(store.auditBlocked,false);assert.deepEqual(store.tick(),{changed:true});
  assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,1);
});

test('admin can retry a repaired activation job without fabricating other business work, and replay stays once-only',t=>{
  const f=fixture(t),store=f.open();finalPhone(store,'2026-10-29T12:40:00Z');f.time('2026-10-29T12:40:00Z');
  store.beforeCommit=()=>{throw new Error('SYNTHETIC AUDIT FAILURE');};assert.throws(()=>store.tick());store.beforeCommit=undefined;
  const before=structuredClone(store.state),credits=store.state.events.filter(e=>e.credit).length;
  for(const actorId of ['client-avery','staff-maya'])assert.throws(()=>store.command({actorId,key:`unauthorized-recovery-${actorId}`,type:'local.retry-activation',practiceId:'p1'}),e=>e.code==='FORBIDDEN');
  assert.deepEqual(store.state,before);assert.equal(store.auditBlocked,true);
  const command={actorId:'admin-robin',key:'explicit-admin-activation-recovery',type:'local.retry-activation',practiceId:'p1'};
  store.command(command);assert.equal(store.auditBlocked,false);assert.equal(application(store).status,'Active in Network');
  assert.equal(store.state.events.filter(e=>e.type==='local.audit-recovery-retried').length,1);assert.equal(store.state.events.filter(e=>e.type==='payer.activated').length,1);
  assert.equal(store.state.events.filter(e=>e.credit).length,credits);assert.equal(store.state.requirements.length,before.requirements.length);
  assert(!JSON.stringify(store.view('client-avery')).includes('Local activation audit recovery retry requested'));
  const saved=readFileSync(store.path,'utf8');assert.equal(store.command(command).replayed,true);assert.equal(readFileSync(store.path,'utf8'),saved);
});
