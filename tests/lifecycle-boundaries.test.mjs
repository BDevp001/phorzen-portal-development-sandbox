import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execute, view, advanceLocalClock } from '../build/domain/service.js';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';

const NOW='2026-10-28T12:40:00.000Z',A='app-avery-united',C='client-avery',S='staff-maya';
function harness(){let state=syntheticLifecycleSeed(),serial=0,now=NOW;const rt={now:()=>now,digest:s=>createHash('sha256').update(s).digest('hex')};return {get state(){return state;},time(value){now=value;},run(c){const out=execute(state,{key:`boundary-operation-${++serial}`,...c},rt);state=out.state;return out.result;},tick(){const out=advanceLocalClock(state,rt);state=out.state;return out;}};}
const app=h=>h.state.applications.find(a=>a.id===A);
const code=(fn,wanted)=>assert.throws(fn,e=>e?.code===wanted);
function contact(h,extra={}){return h.run({actorId:S,type:'payer.followup.record',applicationId:A,occurredAt:NOW,channel:'phone',reference:'SYN-BOUNDARY-CALL',externalEventId:'SYN-BOUNDARY-CALL-EVENT',summary:'Payer confirmed the application is being reviewed.',sourceSummary:'SYNTHETIC internal actual call context',nextAction:'SYNTHETIC current next action',internalNote:'SYNTHETIC protected internal note',nextFollowupAt:'2026-11-05T12:40:00Z',...extra});}
function outcome(h,extra={}){return h.run({actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-BOUNDARY-FINAL',externalEventId:'SYN-BOUNDARY-FINAL-EVENT',summary:'Payer confirmed final participation.',sourceSummary:'SYNTHETIC final phone context',effectiveAt:'2026-10-29T12:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false,...extra});}
function upload(h,requirementId='req-w9',extra={}){return h.run({actorId:C,type:'upload',requirementId,source:'portal',fileName:'synthetic-boundary-evidence.txt',receivedAt:NOW,syntheticContent:`SYNTHETIC boundary evidence ${requirementId}`,...extra});}
function review(h,requirementId='req-w9',extra={}){const r=upload(h,requirementId,extra);h.run({actorId:S,type:'review',requirementId,versionId:r.versionId,decision:'approved'});return r;}
function attach(h,o,versionId,extra={}){return h.run({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:o.id,versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:o.effectiveAt,occurredAt:NOW,...extra});}
function current(h){return h.state.payer.outcomes.filter(o=>o.applicationId===A).at(-1);}
const followupCredit=h=>h.state.events.filter(e=>e.credit==='followup').length;
function correctedFuture(h){h.time('2026-10-28T13:40:00Z');return outcome(h,{occurredAt:'2026-10-28T13:40:00Z',effectiveAt:'2026-10-30T12:40:00Z',reference:'SYN-CORRECTED-BOUNDARY-FINAL',externalEventId:'SYN-CORRECTED-BOUNDARY-EVENT',summary:'Payer corrected the verified future effective date.'});}
function assertSnapshot(h,snapshot,versionId){const version=h.state.versions.find(v=>v.id===versionId),blob=h.state.blobs.find(b=>b.id===version.blobId);assert(snapshot,'A protected exact proof snapshot is required');assert.deepEqual(snapshot,{versionId:version.id,requirementId:version.requirementId,blobId:blob.id,digest:blob.digest,approvedBy:version.reviewerId,approvedAt:version.reviewedAt,applicationId:A});}

test('late historical contact records actual credit/time without replacing current open work or deadline',()=>{
  const h=harness();contact(h);const tasks=structuredClone(h.state.tasks),next=structuredClone(view(h.state,S).applications.find(a=>a.id===A).lifecycle.internal);
  contact(h,{occurredAt:'2026-10-26T20:30:00Z',reference:'SYN-LATE-HISTORICAL-CALL',externalEventId:'SYN-LATE-HISTORICAL-EVENT',summary:'Earlier actual payer contact recorded late.',sourceSummary:'SYNTHETIC older source context',nextAction:'SYNTHETIC obsolete historical next action',nextFollowupAt:'2026-10-29T12:40:00Z'});
  assert.deepEqual(h.state.tasks,tasks,'Late entry cannot complete/reschedule the newer open occurrence');
  assert.equal(view(h.state,S).applications.find(a=>a.id===A).lifecycle.internal.nextFollowupAt,next.nextFollowupAt);
  const late=h.state.payer.followups.find(f=>f.externalEventId==='SYN-LATE-HISTORICAL-EVENT');assert.equal(late.occurredAt,'2026-10-26T20:30:00.000Z');assert.equal(late.recordedAt,NOW);
  assert.equal(h.state.events.find(e=>e.details.followupId===late.id).details.staffCreditDay,'2026-10-27');assert.equal(followupCredit(h),2);
});

test('late historical contact with no future schedule still cannot close the current occurrence',()=>{
  const h=harness();contact(h);const tasks=structuredClone(h.state.tasks);
  contact(h,{occurredAt:'2026-10-27T12:40:00Z',reference:'SYN-OLDER-NO-SCHEDULE',externalEventId:'SYN-OLDER-NO-SCHEDULE-EVENT',nextFollowupAt:undefined,nextAction:'Earlier context only'});
  assert.deepEqual(h.state.tasks,tasks);assert.equal(followupCredit(h),2);
});

for(const [label,changed] of [
  ['summary',{summary:'Changed client summary under the same payer event.'}],
  ['source context',{sourceSummary:'Changed internal source context'}],
  ['internal note',{internalNote:'Changed protected note'}],
  ['next action',{nextAction:'Changed future staff action'}],
  ['next schedule',{nextFollowupAt:'2026-11-06T12:40:00Z'}],
  ['actual date',{occurredAt:'2026-10-28T12:39:00Z'}],
])test(`same real direct followup with changed ${label} is a correction conflict, not a silent replay`,()=>{
  const h=harness();contact(h);const before=structuredClone(h.state);
  code(()=>contact(h,changed),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);assert.equal(followupCredit(h),1);
});

test('same proof/time identity under another entry ID cannot hide changed direct-followup facts',()=>{
  const h=harness();contact(h);const before=structuredClone(h.state);
  code(()=>contact(h,{externalEventId:'SYN-SECOND-ENTRY-ID',summary:'Attempted rewritten actual contact.'}),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

test('identical direct followup facts across operation keys remain idempotent',()=>{
  const h=harness(),first=contact(h),record=structuredClone(h.state.payer.followups[0]),tasks=structuredClone(h.state.tasks);
  const again=contact(h);assert.equal(again.followupId,first.followupId);assert.deepEqual(h.state.payer.followups[0],record);assert.deepEqual(h.state.tasks,tasks);assert.equal(followupCredit(h),1);
});

test('outcome cross-entry of the same actual phone interaction deduplicates while preserving original contact',()=>{
  const h=harness();contact(h,{reference:'SYN-CROSS-ENTRY',externalEventId:'SYN-CROSS-REAL-EVENT',summary:'Actual contact already recorded.',sourceSummary:'Original actual contact source',nextAction:'Original next action',internalNote:'Original contact protected note'});
  const original=structuredClone(h.state.payer.followups[0]);
  outcome(h,{reference:'SYN-CROSS-ENTRY',externalEventId:'SYN-CROSS-REAL-EVENT',summary:'Final payer confirmation from the same call.',sourceSummary:'Outcome context differs without rewriting the contact'});
  assert.equal(h.state.payer.followups.length,1);assert.equal(followupCredit(h),1);assert.deepEqual(h.state.payer.followups[0],original);assert.equal(h.state.payer.outcomes.length,1);
});

test('superseded final outcome cannot consume proof or close the current written-proof responsibility',()=>{
  const h=harness(),letter=review(h);outcome(h);const old=structuredClone(current(h));correctedFuture(h);const active=current(h),task=structuredClone(h.state.tasks.find(t=>t.id===active.taskId));
  const before=structuredClone(h.state);
  code(()=>attach(h,old,letter.versionId,{occurredAt:'2026-10-28T13:40:00Z'}),'SUPERSEDED_OUTCOME');
  assert.deepEqual(h.state,before);assert.deepEqual(h.state.tasks.find(t=>t.id===active.taskId),task);assert.equal(current(h).writtenProofPending,true);
  assert(h.state.versions.some(v=>v.id===letter.versionId&&v.status==='approved'),'The uploaded reviewed evidence must stay available for the correct context');
});

test('corrected final confirmation reuses one open proof requirement and consistent current task pointers',()=>{
  const h=harness();outcome(h);const first=structuredClone(current(h));correctedFuture(h);const revised=current(h),r=h.state.requirements.find(r=>r.id===revised.proofRequirementId);
  assert.equal(revised.proofRequirementId,first.proofRequirementId);assert.equal(revised.taskId,first.taskId);assert.equal(r.taskId,revised.taskId);
  assert.equal(h.state.tasks.find(t=>t.id===revised.taskId).requirementId,r.id);
  assert.equal(h.state.tasks.filter(t=>t.requirementId===r.id&&t.status==='open').length,1);
});

test('corrected confirmation after completed proof creates one fresh linked responsibility without orphan review tasks',()=>{
  const h=harness(),oldLetter=review(h);outcome(h);const old=structuredClone(current(h));attach(h,old,oldLetter.versionId);const historicTask=structuredClone(h.state.tasks.find(t=>t.id===old.taskId));
  assert.equal(historicTask.status,'complete');correctedFuture(h);const revised=current(h),r=h.state.requirements.find(r=>r.id===revised.proofRequirementId);
  assert.equal(r.id,old.proofRequirementId);assert.notEqual(revised.taskId,old.taskId);assert.equal(r.taskId,revised.taskId);assert.equal(h.state.tasks.find(t=>t.id===revised.taskId).requirementId,r.id);
  assert.deepEqual(h.state.tasks.find(t=>t.id===old.taskId),historicTask);assert.equal(h.state.tasks.filter(t=>t.requirementId===r.id&&t.status==='open').length,1);
  const newLetter=review(h,r.id,{syntheticContent:'SYNTHETIC CORRECTED MATCHING WRITTEN LETTER'});attach(h,revised,newLetter.versionId,{occurredAt:'2026-10-28T13:40:00Z'});
  assert.equal(h.state.tasks.filter(t=>t.requirementId===r.id&&t.status==='open').length,0);assert.equal(current(h).writtenProofPending,false);assert.equal(h.state.payer.evidence.length,2);
});

for(const [field,change] of [
  ['provider identity',a=>{a.providerId='synthetic-different-provider';}],
  ['payer identity',a=>{a.payerId='synthetic-different-payer';}],
  ['state scope',a=>{a.state='California';}],
  ['plan scope',a=>{a.planId='synthetic-different-plan';}],
  ['location scope',a=>{a.locationIds=['synthetic-different-location'];}],
  ['removed plan scope',a=>{delete a.planId;}],
])test(`drift in ${field} after verified future confirmation blocks automatic activation without rewriting proof history`,()=>{
  const h=harness();app(h).planId='synthetic-original-plan';outcome(h);const recorded=structuredClone(h.state.payer.outcomes);change(app(h));h.time('2026-10-29T12:40:00Z');
  assert.equal(h.tick().changed,false);assert.equal(app(h).status,'Approved');assert.equal(h.state.events.filter(e=>e.type==='payer.activated').length,0);assert.deepEqual(h.state.payer.outcomes,recorded);
  assert.equal(view(h.state,C).applications.find(a=>a.id===A).lifecycle.effective.state,'hold');
});

test('display-name changes do not invent authoritative scope drift or rewrite verified source scope',()=>{
  const h=harness();outcome(h);const recorded=structuredClone(current(h).scope);app(h).provider='New display spelling';app(h).payer='Updated payer display name';h.time('2026-10-29T12:40:00Z');
  assert.equal(h.tick().changed,true);assert.equal(app(h).status,'Active in Network');assert.deepEqual(current(h).scope,recorded);
});

test('document-backed actual followup retains an immutable reviewed-proof snapshot after replacement/invalidation',()=>{
  const h=harness();contact(h,{channel:'portal',reference:undefined,versionId:'version-license-1'});const original=h.state.payer.followups[0];assertSnapshot(h,original.proofSnapshot,'version-license-1');const snap=structuredClone(original.proofSnapshot);
  h.run({actorId:S,type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'Known source correction for future work'});
  review(h,'req-license',{syntheticContent:'SYNTHETIC REPLACEMENT LICENSE FOR FUTURE WORK'});
  assert.deepEqual(h.state.payer.followups[0].proofSnapshot,snap);assert.equal(h.state.payer.followups[0].versionId,'version-license-1');
});

test('document-backed payer outcome retains immutable reviewed-proof snapshot and original reference',()=>{
  const h=harness();outcome(h,{status:'Approved',basis:'document',versionId:'version-license-1',reference:'SYN-DOCUMENT-OUTCOME-REFERENCE'});assertSnapshot(h,current(h).proofSnapshot,'version-license-1');const snap=structuredClone(current(h).proofSnapshot);
  h.run({actorId:S,type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'Evidence invalid for future work'});review(h,'req-license',{syntheticContent:'SYNTHETIC LATER LICENSE VERSION'});
  assert.deepEqual(current(h).proofSnapshot,snap);assert.equal(current(h).reference,'SYN-DOCUMENT-OUTCOME-REFERENCE');assert.equal(current(h).versionId,'version-license-1');
});

test('matching written confirmation stores immutable proof snapshot independent of later document versions',()=>{
  const h=harness();outcome(h);const o=current(h),letter=review(h,o.proofRequirementId);attach(h,o,letter.versionId);const evidence=h.state.payer.evidence[0];assertSnapshot(h,evidence.proofSnapshot,letter.versionId);const snap=structuredClone(evidence.proofSnapshot);
  h.run({actorId:S,type:'prerequisite.invalidate',requirementId:o.proofRequirementId,versionId:letter.versionId,reason:'Later prospective evidence issue'});review(h,o.proofRequirementId,{syntheticContent:'SYNTHETIC LATER LETTER VERSION'});
  assert.deepEqual(h.state.payer.evidence[0].proofSnapshot,snap);assert.equal(h.state.payer.evidence[0].versionId,letter.versionId);assert.equal(h.state.payer.evidence.length,1);
});

test('date correction while written upload awaits review preserves one current review task and pending version',()=>{
  const h=harness();outcome(h);const original=structuredClone(current(h));
  const pending=upload(h,original.proofRequirementId,{syntheticContent:'SYNTHETIC PENDING LETTER — effective date 2026-10-30'});
  const reviewTask=h.state.tasks.find(t=>t.id===pending.taskId);assert.equal(reviewTask.kind,'review');assert.equal(reviewTask.status,'open');
  correctedFuture(h);const revised=current(h),r=h.state.requirements.find(r=>r.id===revised.proofRequirementId);
  assert.equal(revised.proofRequirementId,original.proofRequirementId);assert.equal(revised.taskId,pending.taskId);assert.equal(r.taskId,pending.taskId);
  assert.equal(h.state.tasks.filter(t=>t.requirementId===r.id&&t.status==='open').length,1);assert.equal(h.state.tasks.filter(t=>t.applicationId===A&&t.kind==='written-proof'&&t.status==='open').length,0);
  assert.equal(h.state.versions.find(v=>v.id===pending.versionId).status,'pending');assert.equal(revised.writtenProofPending,true);
  h.run({actorId:S,type:'review',requirementId:r.id,versionId:pending.versionId,decision:'approved'});
  attach(h,revised,pending.versionId,{occurredAt:'2026-10-28T13:40:00Z'});
  assert.equal(current(h).writtenProofPending,false);assert.equal(h.state.tasks.filter(t=>t.requirementId===r.id&&t.status==='open').length,0);assert.equal(h.state.payer.evidence.length,1);
});
