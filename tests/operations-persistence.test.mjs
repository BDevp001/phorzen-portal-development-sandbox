import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { FileStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';
import { resolveActionLink } from '../build/domain/service.js';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';
import { syntheticSeed } from '../build/domain/seed.js';

const NOW='2026-10-28T15:20:00.000Z',A='app-avery-united',C='client-avery',S='staff-maya',OTHER='staff-noah',SUP='supervisor-jules',ADMIN='admin-robin';
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'phorzen-operations-persistence-')),stores=[];let now=NOW;const clock={now:()=>now,digest:v=>createHash('sha256').update(v).digest('hex')};t.after(()=>{for(const s of stores)s.close();rmSync(dir,{recursive:true,force:true});});return {dir,clock,time(v){now=v;},path(name='operations-state.json'){return join(dir,name);},open(name='operations-state.json',seed=syntheticLifecycleSeed){const path=join(dir,name),s=new FileStore(path,clock,{seed,failureSinkPath:`${path}.failures.json`});stores.push(s);return s;}};}
function thread(store,key='ops-persist-support'){return store.command({actorId:C,key,type:'support.open',applicationId:A,subject:'Synthetic linked support',text:'Please use the existing required action.'}).result;}
function linkCommand(threadId,extra={}){return {actorId:S,key:'ops-persist-action-link',type:'support.link-action',threadId,targetType:'requirement',targetId:'req-w9',reason:'Existing synthetic requirement action',...extra};}
function uploaded(store,requirementId='req-w9',key='ops-persist-upload',content='SYNTHETIC operations persisted evidence'){return store.command({actorId:C,key,type:'upload',requirementId,source:'portal',fileName:'synthetic-operations-persistence.txt',receivedAt:NOW,syntheticContent:content}).result;}
function reviewed(store,requirementId='req-w9',prefix='ops-ready'){const r=uploaded(store,requirementId,`${prefix}-upload`);store.command({actorId:S,key:`${prefix}-review`,type:'review',requirementId,versionId:r.versionId,decision:'approved'});return r;}
function sent(store){reviewed(store);store.command({actorId:S,key:'ops-initial-send',type:'payer.submit',applicationId:A,occurredAt:NOW,method:'portal',reference:'SYN-OPS-INITIAL-SEND'});}
function renewCommand(extra={}){return {actorId:S,key:'ops-persist-renewal',type:'renewal.record',applicationId:A,episodeKey:'SYN-OPS-RENEWAL-EPISODE',reference:'SYN-OPS-RENEWAL-SOURCE',dueAt:'2027-10-01T15:20:00Z',...extra};}
function maintenance(store,enabled=true,key='ops-maintenance-enable'){return store.command({actorId:ADMIN,key,type:'maintenance.set',practiceId:'p1',enabled,reason:'Explicit synthetic per-practice maintenance setting'});}
function scheduleAdmin(store,episodeId,extra={}){return store.command({actorId:ADMIN,key:'ops-admin-reminder-schedule',type:'renewal.schedule-admin-reminder',episodeId,remindAdminAt:'2026-10-28T16:20:00Z',reason:'Explicit administrator company reminder schedule',...extra});}
function leaveAndCover(store,taskId){store.command({actorId:SUP,key:`leave-${taskId}`,type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'Synthetic owner leave'});store.command({actorId:SUP,key:`grant-${taskId}`,type:'coverage.assign',practiceId:'p1',taskId,coverageActorId:OTHER,urgent:true,reason:'Urgent exact task only'});}
function minimal(result,taskId){assert.equal(result.taskId,taskId);assert(Object.keys(result).every(k=>['practiceId','taskId','versionId','state'].includes(k)));assert(!JSON.stringify(result).includes('PRIVATE'));assert(!('readiness'in result));}
function finalPhone(store,extra={}){return store.command({actorId:S,key:'ops-proof-final',type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-OPS-FINAL-PHONE',externalEventId:'SYN-OPS-FINAL-EVENT',summary:'Final participation confirmed.',sourceSummary:'PRIVATE exact source context',effectiveAt:'2026-10-29T15:20:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false,...extra}).result;}

test('operations files and failures remain isolated from freshly created foundation and lifecycle stores',t=>{
  const f=fixture(t),foundation=f.open('local-state.json',syntheticSeed),lifecycle=f.open('lifecycle-state.json'),ops=f.open();
  const coreBytes=readFileSync(foundation.path,'utf8'),payerBytes=readFileSync(lifecycle.path,'utf8');
  const support=thread(ops);ops.command(linkCommand(support.threadId));ops.command(renewCommand());maintenance(ops);
  assert.equal(readFileSync(foundation.path,'utf8'),coreBytes);assert.equal(readFileSync(lifecycle.path,'utf8'),payerBytes);assert.equal(foundation.state.operations,undefined);assert.equal(lifecycle.state.operations,undefined);
  assert.notEqual(ops.path,foundation.path);assert.notEqual(ops.path,lifecycle.path);assert.equal(ops.state.threads[0].actionLinks.length,1);assert.equal(ops.state.operations.renewals.length,1);
});

test('linked action and receipt survive restart and read-only resolution changes no saved bytes',t=>{
  const f=fixture(t);let store=f.open();const t1=thread(store),command=linkCommand(t1.threadId),saved=store.command(command).result;const snapshot=readFileSync(store.path,'utf8');store.close();store=f.open();
  assert.equal(store.recover(S,command.key).state,'confirmed');assert.equal(store.command(command).replayed,true);assert.equal(readFileSync(store.path,'utf8'),snapshot);
  const resolved=resolveActionLink(store.state,C,t1.threadId,saved.linkId);assert.equal(resolved.state,'open');assert.equal(resolved.route.requirementId,'req-w9');assert.equal(resolved.route.screen,'documents');assert.equal(readFileSync(store.path,'utf8'),snapshot);
});

test('atomic link/audit failure commits no link and unchanged same-key draft succeeds once after repair and restart',t=>{
  const f=fixture(t);let store=f.open();const t1=thread(store),command=linkCommand(t1.threadId),before=readFileSync(store.path,'utf8'),memory=structuredClone(store.state);
  store.beforeCommit=()=>{throw new Error('PRIVATE SYNTHETIC support reason must not appear in diagnostics');};assert.throws(()=>store.command(command));assert.throws(()=>store.command(command));
  assert.equal(readFileSync(store.path,'utf8'),before);assert.deepEqual(store.state,memory);assert.equal(store.recover(S,command.key).state,'unknown');assert(existsSync(store.recoveryMarker));
  const diagnostics=JSON.parse(readFileSync(store.failureSinkPath,'utf8'));assert.equal(diagnostics.occurrences,2);assert(!JSON.stringify(diagnostics).includes('PRIVATE SYNTHETIC'));store.close();store=f.open();
  assert.equal(store.auditBlocked,true);assert.equal((store.state.threads[0].actionLinks??[]).length,0);const linked=store.command(command);assert.equal(linked.replayed,false);assert.equal(store.auditBlocked,false);assert.equal(store.state.threads[0].actionLinks.length,1);assert.equal(store.state.events.filter(e=>e.type==='support.action-linked').length,1);
});

test('renewal work, actual actor and original enrollment survive restart without duplicate completion',t=>{
  const f=fixture(t);let store=f.open();sent(store);const initial=structuredClone(store.state.payer.submissions),episode=store.command(renewCommand()).result;maintenance(store);const task=store.command({actorId:S,key:'ops-renewal-start',type:'renewal.start',episodeId:episode.episodeId}).result;
  const command={actorId:S,key:'ops-renewal-complete',type:'renewal.record-work',episodeId:episode.episodeId,taskId:task.taskId,occurredAt:NOW,reference:'SYN-OPS-ACTUAL-RENEWAL',summary:'Actual synthetic renewal work completed.'};store.command(command);const saved=structuredClone(store.state);store.close();store=f.open();
  assert.equal(store.command(command).replayed,true);assert.equal(store.recover(S,command.key).state,'confirmed');assert.deepEqual(store.state,saved);assert.deepEqual(store.state.payer.submissions,initial);assert.equal(store.state.operations.renewals[0].workLog.length,1);assert.equal(store.state.operations.renewals[0].workLog[0].actorId,S);assert.equal(store.state.events.filter(e=>e.credit==='submission').length,1);
});

test('failed renewal completion does not persist task completion, work credit or receipt before explicit repaired retry',t=>{
  const f=fixture(t);let store=f.open();const episode=store.command(renewCommand()).result;maintenance(store);const task=store.command({actorId:S,key:'ops-failing-renewal-start',type:'renewal.start',episodeId:episode.episodeId}).result;
  const command={actorId:S,key:'ops-failing-renewal-complete',type:'renewal.record-work',episodeId:episode.episodeId,taskId:task.taskId,occurredAt:NOW,reference:'SYN-RENEWAL-RETRY',summary:'Actual renewal work awaiting durable save.'},bytes=readFileSync(store.path,'utf8');
  store.beforeCommit=()=>{throw new Error('SYNTHETIC injected atomic failure');};assert.throws(()=>store.command(command));assert.equal(readFileSync(store.path,'utf8'),bytes);assert.equal(store.state.tasks.find(t=>t.id===task.taskId).status,'open');assert.equal(store.state.operations.renewals[0].workLog.length,0);store.close();store=f.open();
  assert.equal(store.recover(S,command.key).state,'unknown');store.command(command);assert.equal(store.state.operations.renewals[0].workLog.length,1);assert.equal(store.state.tasks.find(t=>t.id===task.taskId).completedBy,S);assert.equal(store.auditBlocked,false);
});

test('renewal admin reminder tick is atomic, restart-safe, local-only and does not start maintenance work',t=>{
  const f=fixture(t);let store=f.open();const episode=store.command(renewCommand()).result;scheduleAdmin(store,episode.episodeId);const tasks=structuredClone(store.state.tasks),effects=structuredClone(store.state.effects);f.time('2026-10-28T16:20:00Z');assert.equal(store.tick().changed,true);assert.equal(store.state.operations.adminNotices.length,1);assert.deepEqual(store.state.tasks,tasks);assert.deepEqual(store.state.effects,effects);assert.equal(store.state.operations.maintenanceByPractice.p1,undefined);
  const bytes=readFileSync(store.path,'utf8');store.close();store=f.open();assert.equal(store.tick().changed,false);assert.equal(readFileSync(store.path,'utf8'),bytes);assert.equal(store.state.operations.adminNotices[0].state,'simulated');
});

test('failed renewal tick audit blocks automatic retry across restart until explicit repair command',t=>{
  const f=fixture(t);let store=f.open();const episode=store.command(renewCommand()).result;scheduleAdmin(store,episode.episodeId);const bytes=readFileSync(store.path,'utf8');f.time('2026-10-28T16:20:00Z');store.beforeCommit=()=>{throw new Error('SYNTHETIC tick persistence failure');};assert.throws(()=>store.tick());assert.equal(readFileSync(store.path,'utf8'),bytes);assert.equal(store.state.operations.adminNotices.length,0);store.close();store=f.open();
  assert.deepEqual(store.tick(),{changed:false,auditBlocked:true});assert.equal(store.state.operations.adminNotices.length,0);maintenance(store,false,'ops-explicit-post-repair-setting');assert.equal(store.auditBlocked,false);assert.equal(store.tick().changed,true);assert.equal(store.state.operations.adminNotices.length,1);
});

test('covered payer followup minimal result and own-operation recovery persist while future work remains owner-only',t=>{
  const f=fixture(t);let store=f.open();sent(store);const task=store.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');leaveAndCover(store,task.id);
  const command={actorId:OTHER,key:'ops-persist-covered-followup',type:'payer.followup.record',applicationId:A,taskId:task.id,occurredAt:NOW,channel:'phone',reference:'SYN-OPS-COVERED-CALL',externalEventId:'SYN-OPS-COVERED-EVENT',summary:'Payer confirmed current review.',sourceSummary:'PRIVATE covered source',nextAction:'PRIVATE future owner-only action',nextFollowupAt:'2026-11-05T15:20:00Z'};minimal(store.command(command).result,task.id);store.close();store=f.open();
  minimal(store.recover(OTHER,command.key).result,task.id);assert.equal(store.command(command).replayed,true);assert.equal(store.state.payer.followups.length,1);assert.equal(store.state.payer.followups[0].actorId,OTHER);assert.equal(store.state.tasks.find(t=>t.id===task.id).completedBy,OTHER);assert.equal(store.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open').ownerId,S);
  store.command({actorId:SUP,key:'ops-persist-leave-ended',type:'practice.set-leave',practiceId:'p1',onLeave:false,reason:'Synthetic leave ended'});assert.throws(()=>store.recover(OTHER,command.key),e=>e.code==='FORBIDDEN');
});

// HTTP-handler tests execute the actual adapter with synthetic streams and no
// socket/listener. Existing transport tests separately cover loopback binding.
async function request(server,method,path,body){server.address=()=>({address:'127.0.0.1',family:'IPv4',port:4788});const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);req.method=method;req.url=path;req.headers={host:'127.0.0.1:4788',origin:'http://127.0.0.1:4788','content-type':'application/json'};return new Promise((resolve,reject)=>{const headers={};const res={statusCode:200,setHeader(k,v){headers[k]=v;},writeHead(n,more={}){this.statusCode=n;Object.assign(headers,more);},end(raw){try{resolve({status:this.statusCode,headers,body:JSON.parse(raw)});}catch(e){reject(e);}}};server.emit('request',req,res);});}
function appFixture(t,f,slice){const app=createApp({statePath:f.path(`${slice}-http-state.json`),clock:f.clock,slice});t.after(()=>{app.server.emit('close');app.store.close();});return app;}
const actionPath=(actorId,threadId,linkId)=>`/api/action?${new URLSearchParams({actorId,threadId,linkId})}`;

test('foundation and lifecycle HTTP modes reject operations writes and action endpoint without state changes',async t=>{
  const f=fixture(t);
  for(const slice of ['foundation','lifecycle']){
    const app=appFixture(t,f,slice),before=readFileSync(app.store.path,'utf8');
    for(const command of [linkCommand('synthetic-no-thread'),{actorId:ADMIN,key:'non-ops-maintenance',type:'maintenance.set',practiceId:'p1',enabled:true,reason:'Must not execute outside operations mode'},{actorId:S,key:'non-ops-renewal',type:'renewal.record',applicationId:A,episodeKey:'SYN-NO-MODE',reference:'SYN-NO-MODE'}]){
      const response=await request(app.server,'POST','/api/command',command);assert.equal(response.status,400);assert.equal(response.body.code,'COMMAND_DISABLED');
    }
    const action=await request(app.server,'GET',actionPath(C,'synthetic-thread','synthetic-link'));assert.equal(action.status,400);assert.equal(action.body.code,'COMMAND_DISABLED');assert.equal(readFileSync(app.store.path,'utf8'),before);
  }
});

test('operations HTTP saves linked actions and GET resolves current permission read-only across transfer',async t=>{
  const f=fixture(t),app=appFixture(t,f,'operations');const session=await request(app.server,'GET','/api/session');assert.equal(session.body.slice,'operations');
  let response=await request(app.server,'POST','/api/command',{actorId:C,key:'ops-http-thread',type:'support.open',applicationId:A,subject:'Synthetic HTTP support',text:'Existing requirement action.'});assert.equal(response.status,200);const threadId=response.body.result.threadId;
  response=await request(app.server,'POST','/api/command',linkCommand(threadId));assert.equal(response.status,200);const linkId=response.body.result.linkId,before=readFileSync(app.store.path,'utf8');
  response=await request(app.server,'GET',actionPath(C,threadId,linkId));assert.equal(response.status,200);assert.equal(response.body.route.requirementId,'req-w9');assert.equal(response.body.state,'open');assert.equal(readFileSync(app.store.path,'utf8'),before);assert.match(response.headers['Content-Security-Policy'],/connect-src 'self'/);
  assert.equal((await request(app.server,'GET',actionPath('client-other',threadId,linkId))).status,403);
  app.store.command({actorId:SUP,key:'ops-http-transfer',type:'practice.reassign',practiceId:'p1',newOwnerId:OTHER,reason:'Explicit transfer revokes old link access'});assert.equal((await request(app.server,'GET',actionPath(S,threadId,linkId))).status,403);assert.equal((await request(app.server,'GET',actionPath(OTHER,threadId,linkId))).status,200);
});

test('completed review target resolves as a read-only view, never another current review action',async t=>{
  const f=fixture(t),app=appFixture(t,f,'operations'),threadId=thread(app.store).threadId,link=app.store.command(linkCommand(threadId)).result;reviewed(app.store);
  const before=readFileSync(app.store.path,'utf8'),response=await request(app.server,'GET',actionPath(S,threadId,link.linkId));assert.equal(response.status,200);assert.equal(response.body.state,'complete');assert.equal(response.body.route.action,'view');assert.equal(readFileSync(app.store.path,'utf8'),before);
});

test('written-proof action link uses current accepted match rather than superseded approved evidence',async t=>{
  const f=fixture(t),app=appFixture(t,f,'operations');finalPhone(app.store);const old=structuredClone(app.store.state.payer.outcomes[0]);app.store.command({actorId:S,key:'ops-proof-old-match',type:'payer.attach-confirmation',applicationId:A,outcomeId:old.id,versionId:'version-license-1',matching:true,confirmedApplicationId:A,confirmedEffectiveAt:old.effectiveAt,occurredAt:NOW});
  f.time('2026-10-28T16:20:00Z');finalPhone(app.store,{key:'ops-proof-corrected-final',occurredAt:'2026-10-28T16:20:00Z',reference:'SYN-OPS-CORRECTED-FINAL',externalEventId:'SYN-OPS-CORRECTED-FINAL-EVENT',effectiveAt:'2026-10-30T15:20:00Z'});const current=app.store.state.payer.outcomes.at(-1),support=thread(app.store,'ops-proof-support'),link=app.store.command(linkCommand(support.threadId,{key:'ops-proof-action-link',targetId:current.proofRequirementId})).result;
  const before=readFileSync(app.store.path,'utf8'),response=await request(app.server,'GET',actionPath(C,support.threadId,link.linkId));assert.equal(response.status,200);assert.equal(response.body.state,'open');assert.equal(response.body.route.requirementId,current.proofRequirementId);assert.equal(readFileSync(app.store.path,'utf8'),before);assert.equal(current.writtenProofPending,true);assert.equal(app.store.state.payer.evidence[0].outcomeId,old.id);
});

test('admin reminder schedule persists separately from staff-recorded renewal source facts',t=>{
  const f=fixture(t);let store=f.open();const recorded=store.command(renewCommand()).result,source=structuredClone(store.state.operations.renewals[0]);
  assert.equal(source.remindAdminAt,undefined);assert.equal(source.adminReminderSchedule,undefined);
  for(const actorId of [S,SUP,C])assert.throws(()=>scheduleAdmin(store,recorded.episodeId,{actorId,key:`rejected-schedule-${actorId}`}),e=>e.code==='FORBIDDEN');
  const command={actorId:ADMIN,key:'ops-admin-reminder-schedule',type:'renewal.schedule-admin-reminder',episodeId:recorded.episodeId,remindAdminAt:'2026-10-28T16:20:00Z',reason:'Explicit administrator company reminder schedule'};store.command(command);
  const {adminReminderSchedule,...preserved}=store.state.operations.renewals[0];assert.deepEqual(preserved,source);assert.equal(adminReminderSchedule.at,'2026-10-28T16:20:00.000Z');assert.equal(adminReminderSchedule.changedBy,ADMIN);assert.equal(adminReminderSchedule.changedAt,NOW);assert.equal(adminReminderSchedule.reason,command.reason);
  const saved=readFileSync(store.path,'utf8');store.close();store=f.open();assert.equal(store.command(command).replayed,true);assert.equal(readFileSync(store.path,'utf8'),saved);assert.equal(store.state.operations.renewals[0].recordedBy,S);assert.equal(store.state.operations.renewals[0].remindAdminAt,undefined);
  assert.equal(store.command({...renewCommand(),key:'staff-source-retry-after-admin-schedule'}).result.episodeId,recorded.episodeId);assert.equal(store.state.operations.renewals.length,1);assert.equal(store.state.operations.adminNotices.length,0);
});

test('failed admin reminder schedule commits no schedule or audit and same-key repaired retry preserves source facts',t=>{
  const f=fixture(t);let store=f.open();const recorded=store.command(renewCommand()).result,source=structuredClone(store.state.operations.renewals[0]),bytes=readFileSync(store.path,'utf8');
  store.beforeCommit=()=>{throw new Error('PRIVATE SYNTHETIC scheduling diagnostic');};assert.throws(()=>scheduleAdmin(store,recorded.episodeId));assert.equal(readFileSync(store.path,'utf8'),bytes);assert.deepEqual(store.state.operations.renewals[0],source);assert.equal(store.recover(ADMIN,'ops-admin-reminder-schedule').state,'unknown');assert(store.auditBlocked);store.close();
  store=f.open();assert(store.auditBlocked);scheduleAdmin(store,recorded.episodeId);assert.equal(store.auditBlocked,false);const {adminReminderSchedule,...preserved}=store.state.operations.renewals[0];assert.deepEqual(preserved,source);assert.equal(adminReminderSchedule.changedBy,ADMIN);assert.equal(store.recover(ADMIN,'ops-admin-reminder-schedule').state,'confirmed');assert.equal(store.state.operations.adminNotices.length,0);
});

test('staff cannot set an initial reminder time; later admin schedule overrides timing without rewriting original source',t=>{
  const f=fixture(t),store=f.open(),before=readFileSync(store.path,'utf8');
  assert.throws(()=>store.command(renewCommand({remindAdminAt:'2026-10-28T16:20:00Z'})),e=>e.code==='FORBIDDEN');assert.equal(readFileSync(store.path,'utf8'),before);
  const recorded=store.command(renewCommand({actorId:ADMIN,key:'admin-initial-renewal-source',remindAdminAt:'2026-10-28T16:20:00Z'})).result;scheduleAdmin(store,recorded.episodeId,{remindAdminAt:'2026-10-28T17:20:00Z'});
  assert.equal(store.state.operations.renewals[0].remindAdminAt,'2026-10-28T16:20:00.000Z');f.time('2026-10-28T16:20:00Z');assert.equal(store.tick().changed,false);assert.equal(store.state.operations.adminNotices.length,0);
  f.time('2026-10-28T17:20:00Z');assert.equal(store.tick().changed,true);assert.equal(store.state.operations.adminNotices.length,1);const afterNotice=readFileSync(store.path,'utf8');assert.throws(()=>scheduleAdmin(store,recorded.episodeId,{key:'admin-schedule-after-notice',remindAdminAt:'2026-10-28T18:20:00Z'}),e=>e.code==='REMINDER_ALREADY_RECORDED');assert.equal(readFileSync(store.path,'utf8'),afterNotice);f.time('2026-10-28T18:20:00Z');assert.equal(store.tick().changed,false);assert.equal(store.state.operations.adminNotices.length,1);
});
