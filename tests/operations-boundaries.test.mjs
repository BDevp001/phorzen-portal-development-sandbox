import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execute, view, recover, advanceLocalClock } from '../build/domain/service.js';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';

const NOW='2026-10-28T15:25:00.000Z', A='app-avery-united', B='app-jordan-aetna';
const C='client-avery', S='staff-maya', OTHER='staff-noah', SUP='supervisor-jules', ADMIN='admin-robin';
function harness(){let state=syntheticLifecycleSeed(),n=0,now=NOW;const rt={now:()=>now,digest:v=>createHash('sha256').update(v).digest('hex')};return {get state(){return state;},time(value){now=value;},run(c){const out=execute(state,{key:`operations-boundary-${++n}`,...c},rt);state=out.state;return out;},tick(){const out=advanceLocalClock(state,rt);state=out.state;return out;}};}
function rejects(fn,code){assert.throws(fn,error=>code?error?.code===code:typeof error?.code==='string');}
function maintenance(h,enabled=true,extra={}){return h.run({actorId:ADMIN,type:'maintenance.set',practiceId:'p1',enabled,reason:'PRIVATE maintenance choice for synthetic client',...extra});}
function renewal(h,extra={}){return h.run({actorId:S,type:'renewal.record',applicationId:A,episodeKey:'PRIVATE-RENEWAL-EPISODE',reference:'PRIVATE-RENEWAL-REFERENCE',dueAt:'2027-09-15T10:00:00Z',...extra}).result;}
function schedule(h,episodeId,extra={}){return h.run({actorId:ADMIN,type:'renewal.schedule-admin-reminder',episodeId,remindAdminAt:'2026-10-28T15:00:00Z',reason:'PRIVATE explicit admin reminder schedule',...extra});}
function start(h,episodeId,extra={}){return h.run({actorId:S,type:'renewal.start',episodeId,...extra}).result;}
function work(h,episodeId,taskId,extra={}){return h.run({actorId:S,type:'renewal.record-work',episodeId,taskId,occurredAt:NOW,reference:'PRIVATE-RENEWAL-WORK-REFERENCE',summary:'PRIVATE actual renewal source requirements confirmed.',...extra});}
function ownerLeave(h,onLeave=true){return h.run({actorId:SUP,type:'practice.set-leave',practiceId:'p1',onLeave,reason:'Synthetic owner leave context'});}
function coverage(h,taskId){return h.run({actorId:SUP,type:'coverage.assign',practiceId:'p1',taskId,coverageActorId:OTHER,urgent:true,reason:'Explicit urgent renewal task while owner is on leave'});}
function transfer(h,newOwnerId=OTHER){return h.run({actorId:SUP,type:'practice.reassign',practiceId:'p1',newOwnerId,reason:'Explicit whole-practice transfer; preserve actual historic credit'});}
function phoneOutcome(h,extra={}){const result=h.run({actorId:S,type:'payer.outcome',applicationId:A,externalEventId:'SYN-OPERATIONS-CURRENT-PHONE',status:'Active in Network',basis:'phone',reference:'SYN-OPERATIONS-CURRENT-PHONE-REF',occurredAt:NOW,effectiveAt:'2026-11-05T10:00:00Z',sourceSummary:'Synthetic payer final phone confirmation',summary:'Payer confirmed future participation.',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false,...extra}).result;return h.state.payer.outcomes.find(o=>o.id===result.outcomeId);}
function upload(h,req,content='SYNTHETIC operations evidence'){return h.run({actorId:C,type:'upload',requirementId:req,source:'portal',fileName:'synthetic-operations-proof.txt',receivedAt:NOW,syntheticContent:content}).result.versionId;}
function review(h,req,versionId){h.run({actorId:S,type:'review',requirementId:req,versionId,decision:'approved'});return versionId;}
function attach(h,outcome,versionId){return h.run({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:outcome.id,versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:outcome.effectiveAt,occurredAt:NOW});}
function matched(h){const outcome=phoneOutcome(h),versionId=review(h,outcome.proofRequirementId,upload(h,outcome.proofRequirementId));attach(h,outcome,versionId);return {outcome,versionId};}
function assertMinimal(result,taskId){assert.equal(result.taskId,taskId);assert(Object.keys(result).every(k=>['practiceId','taskId','versionId','state'].includes(k)));assert(!JSON.stringify(result).includes('PRIVATE'));}

test('renewal evidence cannot use a written-proof version that is merely reviewed without current explicit matching',()=>{
 const h=harness(),outcome=phoneOutcome(h),versionId=review(h,outcome.proofRequirementId,upload(h,outcome.proofRequirementId));const before=structuredClone(h.state);
 rejects(()=>renewal(h,{reference:undefined,versionId}));assert.deepEqual(h.state,before);assert.equal(h.state.payer.outcomes[0].writtenProofPending,true);
 attach(h,outcome,versionId);const ep=renewal(h,{reference:undefined,versionId});assert.equal(h.state.operations.renewals.find(e=>e.id===ep.episodeId).proofSnapshot.versionId,versionId);
});

test('a current accepted written-proof match remains usable while a replacement is pending, but its unlinked reviewed replacement is not automatically accepted',()=>{
 const h=harness(),{outcome,versionId}=matched(h),replacement=upload(h,outcome.proofRequirementId,'SYNTHETIC pending replacement');
 const first=renewal(h,{reference:undefined,versionId,episodeKey:'SYN-ACCEPTED-WHILE-PENDING'});assert(first.episodeId);
 review(h,outcome.proofRequirementId,replacement);const before=structuredClone(h.state);
 rejects(()=>renewal(h,{reference:undefined,versionId:replacement,episodeKey:'SYN-UNMATCHED-REPLACEMENT'}));assert.deepEqual(h.state,before);
 attach(h,outcome,replacement);const second=renewal(h,{reference:undefined,versionId:replacement,episodeKey:'SYN-MATCHED-REPLACEMENT'});assert(second.episodeId);
 rejects(()=>renewal(h,{reference:undefined,versionId,episodeKey:'SYN-OLD-MATCH-NO-LONGER-CURRENT'}));
});

test('corrected final effective scope invalidates stale written match for new renewal reliance without changing immutable old renewal proof',()=>{
 const h=harness(),{versionId}=matched(h),ep=renewal(h,{reference:undefined,versionId}),original=structuredClone(h.state.operations.renewals.find(e=>e.id===ep.episodeId));
 h.time('2026-10-28T15:26:00Z');phoneOutcome(h,{externalEventId:'SYN-CORRECTED-FUTURE-DATE',reference:'SYN-CORRECTED-FUTURE-REF',occurredAt:'2026-10-28T15:26:00Z',effectiveAt:'2026-11-06T10:00:00Z'});
 const before=structuredClone(h.state);rejects(()=>renewal(h,{reference:undefined,versionId,episodeKey:'SYN-STALE-AFTER-CORRECTION'}));assert.deepEqual(h.state,before);
 assert.deepEqual(h.state.operations.renewals.find(e=>e.id===ep.episodeId),original);
});

test('valid reviewed ordinary scoped evidence still works without inventing a written-proof match gate for every document',()=>{
 const h=harness();const ep=renewal(h,{reference:undefined,versionId:'version-license-1'});assert(ep.episodeId);
 const before=structuredClone(h.state);rejects(()=>renewal(h,{applicationId:B,reference:undefined,versionId:'version-license-1',episodeKey:'SYN-WRONG-APPLICATION'}));assert.deepEqual(h.state,before);
});

test('maintenance disabled after start blocks new work, preserves exact task and deadline, and does not resolve or erase existing responsibility',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),pending=start(h,ep.episodeId),old=structuredClone(h.state.tasks.find(t=>t.id===pending.taskId));maintenance(h,false);
 const held=structuredClone(h.state);rejects(()=>work(h,ep.episodeId,pending.taskId),'MAINTENANCE_DISABLED');assert.deepEqual(h.state,held);
 assert.deepEqual(h.state.tasks.find(t=>t.id===pending.taskId),old);assert.equal(h.state.operations.renewals[0].workLog.length,0);
 maintenance(h);assert.equal(start(h,ep.episodeId).taskId,pending.taskId);assert.equal(h.state.operations.renewals[0].workCycle,1);
});

test('same-key start replay after task completion does not manufacture the next work cycle',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),command={actorId:S,type:'renewal.start',episodeId:ep.episodeId,key:'renewal-start-same-key-boundary'},pending=h.run(command).result;work(h,ep.episodeId,pending.taskId);
 const before=structuredClone(h.state);assert.equal(h.run(command).replayed,true);assert.deepEqual(h.state,before);assert.equal(h.state.operations.renewals[0].workCycle,1);
 assert.equal(recover(h.state,S,command.key).state,'confirmed');
 const next=start(h,ep.episodeId);assert.notEqual(next.taskId,pending.taskId);assert.equal(h.state.operations.renewals[0].workCycle,2);
});

test('saved maintenance command still requires current admin privilege on same-key replay and recovery',()=>{
 const h=harness(),command={actorId:ADMIN,type:'maintenance.set',practiceId:'p1',enabled:true,reason:'Explicit synthetic choice',key:'admin-maintenance-current-role-boundary'};h.run(command);
 h.state.identities.find(a=>a.id===ADMIN).role='supervisor';const before=structuredClone(h.state);
 rejects(()=>h.run(command),'FORBIDDEN');rejects(()=>recover(h.state,ADMIN,command.key),'FORBIDDEN');assert.deepEqual(h.state,before);
});

test('whole-practice reassignment revokes old-owner renewal receipt access and transfers only pending work while preserving actual completion actor',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),completed=start(h,ep.episodeId);const command={actorId:S,type:'renewal.record-work',episodeId:ep.episodeId,taskId:completed.taskId,occurredAt:NOW,reference:'SYN-HISTORIC-ACTOR',summary:'Actual source checked before transfer.',key:'renewal-historic-actor-receipt'};h.run(command);
 const oldLog=structuredClone(h.state.operations.renewals[0].workLog),oldTask=structuredClone(h.state.tasks.find(t=>t.id===completed.taskId));const pending=start(h,ep.episodeId),oldDue=h.state.tasks.find(t=>t.id===pending.taskId).dueAt;
 transfer(h);assert.equal(h.state.tasks.find(t=>t.id===pending.taskId).ownerId,OTHER);assert.equal(h.state.tasks.find(t=>t.id===pending.taskId).dueAt,oldDue);assert.deepEqual(h.state.tasks.find(t=>t.id===completed.taskId),oldTask);assert.deepEqual(h.state.operations.renewals[0].workLog,oldLog);
 rejects(()=>h.run(command),'FORBIDDEN');rejects(()=>recover(h.state,S,command.key),'FORBIDDEN');
 work(h,ep.episodeId,pending.taskId,{actorId:OTHER,reference:'SYN-NEW-ACTOR-WORK',summary:'Actual source checked by incoming owner.'});assert.deepEqual(h.state.operations.renewals[0].workLog.map(w=>w.actorId),[S,OTHER]);
});

test('client projection and exact-task covering projection do not disclose internal renewal episode proof, dates, summaries or other practice work',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),pending=start(h,ep.episodeId);const unrelated=renewal(h,{applicationId:B,episodeKey:'PRIVATE-UNRELATED-RENEWAL',reference:'PRIVATE-UNRELATED-REFERENCE',dueAt:'2028-03-01T10:00:00Z'});ownerLeave(h);coverage(h,pending.taskId);schedule(h,ep.episodeId);h.tick();
 const client=JSON.stringify(view(h.state,C,'p1'));
 for(const value of ['PRIVATE-RENEWAL','PRIVATE maintenance','2027-09-15',ep.episodeId,pending.taskId])assert(!client.includes(value),`Client leaked ${value}`);
 const covering=JSON.stringify(view(h.state,OTHER,'p1'));for(const value of ['PRIVATE-UNRELATED','2028-03-01',unrelated.episodeId])assert(!covering.includes(value),`Task covering view leaked unrelated context ${value}`);
 rejects(()=>view(h.state,C,'p2'),'FORBIDDEN');assert(!JSON.stringify(view(h.state,OTHER,'p2')).includes('PRIVATE-RENEWAL'));
});

test('urgent task coverage cannot record or start any other renewal episode and completion response stays minimal',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),pending=start(h,ep.episodeId),otherEp=renewal(h,{episodeKey:'PRIVATE-SECOND-RENEWAL'}),otherTask=start(h,otherEp.episodeId);ownerLeave(h);coverage(h,pending.taskId);
 rejects(()=>work(h,otherEp.episodeId,otherTask.taskId,{actorId:OTHER}),'FORBIDDEN');rejects(()=>start(h,otherEp.episodeId,{actorId:OTHER}),'FORBIDDEN');rejects(()=>renewal(h,{actorId:OTHER,episodeKey:'SYN-UNGRANTED-CREATE'}),'FORBIDDEN');
 const command={actorId:OTHER,type:'renewal.record-work',episodeId:ep.episodeId,taskId:pending.taskId,occurredAt:NOW,reference:'SYN-EXACT-URGENT-ACTION',summary:'PRIVATE exact urgent action recorded.',key:'urgent-renewal-completion-boundary'};
 assertMinimal(h.run(command).result,pending.taskId);assert.equal(h.state.operations.renewals[0].workLog[0].actorId,OTHER);assert.equal(h.state.tasks.find(t=>t.id===pending.taskId).ownerId,S);
 assertMinimal(recover(h.state,OTHER,command.key).result,pending.taskId);assert.equal(h.run(command).replayed,true);
});

test('ending owner leave revokes exact-task completion recovery without rewriting the completed urgent actor log',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),pending=start(h,ep.episodeId);ownerLeave(h);coverage(h,pending.taskId);
 const command={actorId:OTHER,type:'renewal.record-work',episodeId:ep.episodeId,taskId:pending.taskId,occurredAt:NOW,reference:'SYN-URGENT-RECOVERY-REF',summary:'Actual urgent proof-supported work.',key:'urgent-renewal-revoked-recovery'};h.run(command);const log=structuredClone(h.state.operations.renewals[0].workLog);ownerLeave(h,false);
 rejects(()=>recover(h.state,OTHER,command.key),'FORBIDDEN');rejects(()=>h.run(command),'FORBIDDEN');assert.deepEqual(h.state.operations.renewals[0].workLog,log);assert.equal(h.state.tasks.find(t=>t.id===pending.taskId).completedBy,OTHER);
});

test('admin reminder remains local and cannot create renewal work, sales, client notice or extra submission/contact credit',()=>{
 const h=harness(),tasks=structuredClone(h.state.tasks),effects=structuredClone(h.state.effects),notices=structuredClone(h.state.notices),submissions=structuredClone(h.state.payer.submissions);const ep=renewal(h);schedule(h,ep.episodeId);h.tick();h.tick();
 assert.equal(h.state.operations.adminNotices.length,1);assert.equal(h.state.operations.maintenanceByPractice.p1,undefined);assert.deepEqual(h.state.tasks,tasks);assert.deepEqual(h.state.effects,effects);assert.deepEqual(h.state.notices,notices);assert.deepEqual(h.state.payer.submissions,submissions);assert.equal(h.state.events.filter(e=>e.credit==='submission'||e.credit==='followup').length,0);
});

test('actual renewal work also requires current accepted written proof, not approval alone',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),pending=start(h,ep.episodeId),outcome=phoneOutcome(h),versionId=review(h,outcome.proofRequirementId,upload(h,outcome.proofRequirementId));
 const before=structuredClone(h.state);rejects(()=>work(h,ep.episodeId,pending.taskId,{reference:undefined,versionId}));assert.deepEqual(h.state,before);
 attach(h,outcome,versionId);work(h,ep.episodeId,pending.taskId,{reference:undefined,versionId});
 assert.equal(h.state.operations.renewals.find(e=>e.id===ep.episodeId).workLog[0].proofSnapshot.versionId,versionId);
});

test('a persisted renewal proof receipt remains historical after final-date correction while new reliance on the stale match is rejected',()=>{
 const h=harness(),{versionId}=matched(h),command={actorId:S,type:'renewal.record',applicationId:A,episodeKey:'SYN-IMMUTABLE-PROOF-RECEIPT',versionId,key:'historical-renewal-proof-receipt'};const first=h.run(command).result,old=structuredClone(h.state.operations.renewals.find(e=>e.id===first.episodeId));
 h.time('2026-10-28T15:26:00Z');phoneOutcome(h,{externalEventId:'SYN-HISTORIC-RECEIPT-CORRECTION',reference:'SYN-HISTORIC-CORRECTION',occurredAt:'2026-10-28T15:26:00Z',effectiveAt:'2026-11-06T10:00:00Z'});
 const before=structuredClone(h.state);assert.equal(h.run(command).replayed,true);assert.equal(recover(h.state,S,command.key).state,'confirmed');assert.deepEqual(h.state,before);assert.deepEqual(h.state.operations.renewals.find(e=>e.id===first.episodeId),old);
 rejects(()=>h.run({...command,key:'new-renewal-proof-reliance',episodeKey:'SYN-NEW-RELIANCE'}));
});

test('urgent renewal coverage cannot substitute a covered task identifier for a different episode or maintenance authorization',()=>{
 const h=harness();maintenance(h);const ep=renewal(h),pending=start(h,ep.episodeId),otherEp=renewal(h,{episodeKey:'SYN-OTHER-EPISODE'});start(h,otherEp.episodeId);ownerLeave(h);coverage(h,pending.taskId);
 const before=structuredClone(h.state);rejects(()=>work(h,otherEp.episodeId,pending.taskId,{actorId:OTHER}));assert.deepEqual(h.state,before);
 rejects(()=>maintenance(h,true,{actorId:OTHER,taskId:pending.taskId}),'FORBIDDEN');assert.deepEqual(h.state,before);
});

test('current invalidation of an accepted written proof prevents new work but preserves its original episode snapshot and completion history',()=>{
 const h=harness(),{outcome,versionId}=matched(h);maintenance(h);const ep=renewal(h,{reference:undefined,versionId}),pending=start(h,ep.episodeId),snapshot=structuredClone(h.state.operations.renewals.find(e=>e.id===ep.episodeId));
 h.run({actorId:S,type:'prerequisite.invalidate',requirementId:outcome.proofRequirementId,versionId,reason:'Synthetic proof no longer valid for future reliance.'});const before=structuredClone(h.state);
 rejects(()=>work(h,ep.episodeId,pending.taskId,{reference:undefined,versionId}));assert.deepEqual(h.state,before);assert.deepEqual(h.state.operations.renewals.find(e=>e.id===ep.episodeId),snapshot);
});


test('admin reminder schedule receipts enforce current role and practice scope on replay and recovery',()=>{
 for(const change of ['role','scope']){
  const h=harness(),ep=renewal(h),command={actorId:ADMIN,type:'renewal.schedule-admin-reminder',episodeId:ep.episodeId,remindAdminAt:'2026-11-02T10:00:00Z',reason:'Explicit synthetic admin schedule',key:'admin-renewal-schedule-current-authority'};h.run(command);
  const actor=h.state.identities.find(actor=>actor.id===ADMIN);if(change==='role')actor.role='supervisor';else actor.practiceIds=['p2'];const before=structuredClone(h.state);
  rejects(()=>h.run(command),'FORBIDDEN');rejects(()=>recover(h.state,ADMIN,command.key),'FORBIDDEN');assert.deepEqual(h.state,before);
 }
});

test('staff and supervisor cannot choose automatic renewal reminder timing, including by piggybacking it on record',()=>{
 const h=harness(),ep=renewal(h);
 for(const actorId of [S,SUP]){
  const before=structuredClone(h.state);rejects(()=>schedule(h,ep.episodeId,{actorId}),'FORBIDDEN');rejects(()=>renewal(h,{actorId,episodeKey:'SYN-UNAUTHORIZED-REMINDER',remindAdminAt:NOW}),'FORBIDDEN');assert.deepEqual(h.state,before);
 }
 schedule(h,ep.episodeId);assert.equal(h.state.operations.renewals[0].adminReminderSchedule.changedBy,ADMIN);assert.equal(h.state.operations.renewals[0].remindAdminAt,undefined);
});

test('changing the admin schedule neither rewrites source facts nor grants client access to scheduling or internal renewal details',()=>{
 const h=harness(),ep=renewal(h),source=structuredClone(h.state.operations.renewals[0]),apps=structuredClone(h.state.applications);schedule(h,ep.episodeId,{remindAdminAt:'2026-12-23T07:15:00Z'});
 const {adminReminderSchedule,...unchanged}=h.state.operations.renewals[0];assert.deepEqual(unchanged,source);assert.deepEqual(h.state.applications,apps);assert.equal(adminReminderSchedule.at,'2026-12-23T07:15:00.000Z');
 const client=JSON.stringify(view(h.state,C,'p1'));assert(!client.includes('2026-12-23'));assert(!client.includes('PRIVATE explicit admin'));assert(!client.includes('PRIVATE-RENEWAL'));
});
