import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execute, view, recover, readiness } from '../build/domain/service.js';
import { syntheticSeed } from '../build/domain/seed.js';
import { instant, staffCreditDay, localParts, businessMinutesBetween, responseTargetMinutes } from '../build/domain/time.js';

const NOW = '2026-10-28T12:40:00.000Z';
const C = 'client-avery', S = 'staff-maya', OTHER = 'staff-noah', SUP = 'supervisor-jules', ADMIN = 'admin-robin';
function harness() {
  let state = syntheticSeed(), serial = 0, now = NOW;
  const runtime = { now: () => now, digest: value => createHash('sha256').update(value).digest('hex') };
  return {
    get state() { return state; },
    set state(value) { state = value; },
    time(value) { now = value; },
    run(command) { const result = execute(state, {key: `test-operation-${++serial}`, ...command}, runtime); state = result.state; return result; },
  };
}
function upload(h, actorId=C, requirementId='req-w9', extra={}) {
  return h.run({actorId, type:'upload', requirementId, source:actorId===C?'portal':'email', fileName:'synthetic-document.txt', receivedAt:NOW, syntheticContent:'SYNTHETIC W9 SAMPLE', ...extra});
}
function review(h, versionId, requirementId='req-w9', extra={}) {
  return h.run({actorId:S,type:'review',requirementId,versionId,decision:'approved',...extra});
}
function lastEvent(h) { return h.state.events.at(-1); }
const denies = (fn, code='FORBIDDEN') => assert.throws(fn, error => error?.code === code);

// Tests exercise observable permission, recovery and workflow outcomes, rather than private helpers.
test('unknown and forged identities cannot read or review another role/practice', () => {
  const h=harness();
  denies(()=>view(h.state,'missing-identity'),'UNAUTHORIZED');
  denies(()=>view(h.state,'client-other','p1'));
  denies(()=>view(h.state,OTHER,'p1'));
  const received=upload(h).result;
  const snapshot=structuredClone(h.state);
  denies(()=>h.run({actorId:C,role:'admin',type:'review',requirementId:'req-w9',versionId:received.versionId,decision:'approved'}));
  denies(()=>upload(h,C,'req-cedar'));
  assert.deepEqual(h.state,snapshot,'Denied commands must not alter state');
});

test('portal and external email receipts share the same exact-version review gate', () => {
  for (const actor of [C,S]) {
    const h=harness();
    const result=upload(h,actor).result;
    const version=h.state.versions.find(v=>v.id===result.versionId);
    assert.equal(version.status,'pending');
    assert.equal(version.source,actor===C?'portal':'email');
    assert.equal(version.uploaderId,actor);
    assert.equal(version.onBehalfOfId,C);
    assert.equal(version.receivedAt,NOW);
    assert.equal(readiness(h.state,'app-avery-united').ready,false);
    assert.equal(h.state.reminders.find(r=>r.id==='reminder-w9').state,'cancelled');
    review(h,result.versionId);
    assert.equal(readiness(h.state,'app-avery-united').ready,true);
    assert.equal(h.state.events.filter(e=>e.credit==='submission').length,0);
  }
});

test('clients cannot claim email provenance and staff cannot omit external provenance', () => {
  const h=harness();
  denies(()=>upload(h,C,'req-w9',{source:'email'}));
  denies(()=>upload(h,S,'req-w9',{source:'portal'}),'INVALID_INPUT');
  denies(()=>upload(h,C,'req-w9',{syntheticContent:'real-looking content'}),'SYNTHETIC_ONLY');
  denies(()=>upload(h,C,'req-w9',{fileName:'../../synthetic-bad.txt'}),'SYNTHETIC_ONLY');
  assert.equal(h.state.versions.length,1);
});

test('one reviewed version has one decision and one review credit across different retry keys', () => {
  const h=harness(), received=upload(h).result;
  review(h,received.versionId);
  const first=h.state.versions.find(v=>v.id===received.versionId);
  const eventCount=h.state.events.length;
  const creditCount=h.state.events.filter(e=>e.credit==='review').length;
  review(h,received.versionId);
  assert.equal(h.state.events.length,eventCount);
  assert.equal(h.state.events.filter(e=>e.credit==='review').length,creditCount);
  assert.deepEqual(h.state.versions.find(v=>v.id===received.versionId),first);
  denies(()=>review(h,received.versionId,'req-w9',{decision:'returned',reason:'Contradictory retry'}),'VERSION_PROTECTED');
});

test('repeat request detection reuses one task, service notice, effect and reminder', () => {
  const h=harness();
  const first=h.run({actorId:S,type:'request',requirementId:'req-w9'}).result;
  const second=h.run({actorId:S,type:'request',requirementId:'req-w9'}).result;
  assert.equal(second.taskId,first.taskId);
  assert.equal(h.state.tasks.filter(t=>t.requirementId==='req-w9'&&t.status==='open').length,1);
  assert.equal(h.state.notices.length,1);
  assert.deepEqual(h.state.notices[0].channels,['in-app','email']);
  assert.equal(h.state.effects.length,1);
  assert.equal(h.state.reminders.filter(r=>r.requirementId==='req-w9'&&r.state==='scheduled').length,1);
  assert.equal(h.state.events.filter(e=>e.type==='document.requested').length,1);
});

test('upload retries across distinct keys keep one persisted version and one receipt event', () => {
  const h=harness();
  const first=upload(h).result;
  const second=upload(h).result;
  assert.equal(first.versionId,second.versionId);
  assert.equal(h.state.versions.filter(v=>v.requirementId==='req-w9').length,1);
  assert.equal(h.state.events.filter(e=>e.type==='document.received').length,1);
  assert.equal(h.state.tasks.filter(t=>t.requirementId==='req-w9'&&t.status==='open').length,1);
  h.run({actorId:S,type:'request',requirementId:'req-w9'});
  assert.equal(h.state.notices.length,0,'A persisted pending receipt must not ask client to upload again');
});

test('idempotency replay is stable and changing payload under the same key is rejected', () => {
  const h=harness();
  const cmd={actorId:S,type:'request',requirementId:'req-w9',key:'fixed-request-key'};
  const first=h.run(cmd), revision=h.state.revision;
  const second=h.run(cmd);
  assert.equal(second.replayed,true);
  assert.deepEqual(second.result,first.result);
  assert.equal(h.state.revision,revision);
  denies(()=>h.run({...cmd,requirementId:'req-jordan'}),'IDEMPOTENCY_CONFLICT');
});

test('a valid older approved version still satisfies readiness while replacement is pending or returned', () => {
  const h=harness();
  const w9=upload(h).result;review(h,w9.versionId);
  assert.equal(readiness(h.state,'app-avery-united').ready,true);
  const replacement=upload(h,C,'req-license',{syntheticContent:'SYNTHETIC REPLACEMENT LICENSE'}).result;
  assert.equal(readiness(h.state,'app-avery-united').ready,true);
  assert.equal(view(h.state,C).requirements.find(r=>r.id==='req-license').approvedVersionId,'version-license-1');
  review(h,replacement.versionId,'req-license',{decision:'returned',reason:'Wrong synthetic sample'});
  assert.equal(readiness(h.state,'app-avery-united').ready,true);
  assert.equal(h.state.versions.find(v=>v.id==='version-license-1').status,'approved');
  assert.equal(h.state.versions.find(v=>v.id==='version-license-1').valid,true);
});

test('known invalid prerequisite affects only dependent readiness and preserves approved history', () => {
  const h=harness();
  const first=upload(h).result;review(h,first.versionId);
  const other=upload(h,C,'req-jordan',{syntheticContent:'SYNTHETIC JORDAN W9'}).result;review(h,other.versionId,'req-jordan');
  const before=structuredClone(h.state.applications);
  h.run({actorId:S,type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'Known incorrect evidence recorded'});
  assert.equal(readiness(h.state,'app-avery-united').ready,false);
  assert.deepEqual(readiness(h.state,'app-avery-united').blockers,['Texas license']);
  assert.equal(readiness(h.state,'app-jordan-aetna').ready,true);
  assert.equal(h.state.versions.find(v=>v.id==='version-license-1').status,'approved');
  assert.deepEqual(h.state.applications,before,'Prerequisite issue cannot silently rewrite payer outcomes');
});

test('pending placement correction preserves origin/uploader and requires new context review', () => {
  const h=harness(), uploaded=upload(h).result;
  h.run({actorId:S,type:'document.correct-placement',requirementId:'req-w9',targetRequirementId:'req-jordan',versionId:uploaded.versionId,reason:'Wrong context selected'});
  const moved=h.state.versions.find(v=>v.id===uploaded.versionId);
  assert.equal(moved.requirementId,'req-jordan');
  assert.equal(moved.originRequirementId,'req-w9');
  assert.equal(moved.uploaderId,C);
  assert.equal(moved.status,'pending');
  assert.equal(readiness(h.state,'app-jordan-aetna').ready,false);
  assert.equal(readiness(h.state,'app-avery-united').ready,false);
  const audit=lastEvent(h);
  assert.equal(audit.details.fromRequirementId,'req-w9');
  assert.equal(audit.details.toRequirementId,'req-jordan');
  assert.equal(audit.details.correctionActorId,S);
  review(h,uploaded.versionId,'req-jordan');
  assert.equal(readiness(h.state,'app-jordan-aetna').ready,true);
});

test('placement correction cannot expand practice scope or move protected approved evidence', () => {
  const h=harness(), received=upload(h).result;
  denies(()=>h.run({actorId:S,type:'document.correct-placement',requirementId:'req-w9',targetRequirementId:'req-cedar',versionId:received.versionId,reason:'Not authorized'}));
  denies(()=>h.run({actorId:S,type:'document.correct-placement',requirementId:'req-license',targetRequirementId:'req-jordan',versionId:'version-license-1',reason:'Must preserve approved history'}),'VERSION_PROTECTED');
  assert.equal(h.state.versions.find(v=>v.id===received.versionId).requirementId,'req-w9');
});

test('pending void requires admin/designated supervisor and never voids approved history', () => {
  for (const actorId of [ADMIN,SUP]) {
    const h=harness(), received=upload(h).result;
    denies(()=>h.run({actorId:S,type:'document.replace-pending',requirementId:'req-w9',versionId:received.versionId,reason:'Wrong file'}));
    h.run({actorId,type:'document.replace-pending',requirementId:'req-w9',versionId:received.versionId,reason:'Wrong pending file'});
    assert.equal(h.state.versions.find(v=>v.id===received.versionId).status,'void');
    assert.equal(h.state.blobs.length,2,'Void must retain original persisted content');
    denies(()=>h.run({actorId,type:'document.replace-pending',requirementId:'req-license',versionId:'version-license-1',reason:'Attempted historical rewrite'}),'VERSION_PROTECTED');
  }
  const h=harness(), received=upload(h).result;
  h.state.identities.find(a=>a.id===SUP).designated=false;
  denies(()=>h.run({actorId:SUP,type:'document.replace-pending',requirementId:'req-w9',versionId:received.versionId,reason:'Not designated'}));
});

test('whole-practice reassignment transfers all open work, retains deadlines and actual historic credit', () => {
  const h=harness();
  h.state.tasks.find(t=>t.id==='task-w9').dueAt='2026-10-29T12:00:00.000Z';
  const oldCommand={actorId:S,type:'request',requirementId:'req-w9',key:'pre-transfer-request'};
  h.run(oldCommand);
  const oldEvent=structuredClone(h.state.events[0]);
  const completed=structuredClone(h.state.tasks.find(t=>t.id==='task-license'));
  h.run({actorId:C,type:'support.open',subject:'Document help',text:'Synthetic question'});
  denies(()=>h.run({actorId:S,type:'practice.reassign',newOwnerId:OTHER,reason:'Self assignment prohibited'}));
  h.run({actorId:SUP,type:'practice.reassign',newOwnerId:OTHER,reason:'Whole practice transfer'});
  assert.equal(h.state.practices.find(p=>p.id==='p1').ownerId,OTHER);
  assert(h.state.tasks.filter(t=>t.practiceId==='p1'&&t.status==='open').every(t=>t.ownerId===OTHER));
  assert.equal(h.state.tasks.find(t=>t.id==='task-w9').dueAt,'2026-10-29T12:00:00.000Z');
  assert.deepEqual(h.state.tasks.find(t=>t.id==='task-license'),completed);
  assert.deepEqual(h.state.events[0],oldEvent);
  assert.equal(view(h.state,OTHER,'p1').internalHistory[0].actorId,S);
  denies(()=>view(h.state,S,'p1'));
  denies(()=>h.run(oldCommand));
  denies(()=>recover(h.state,S,'pre-transfer-request'));
});

test('urgent leave coverage is supervisor-assigned and limited to one open task', () => {
  const h=harness();
  const assign={actorId:SUP,type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:OTHER,urgent:true,reason:'Urgent leave coverage'};
  denies(()=>h.run(assign));
  h.run({actorId:SUP,type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'Owner on leave'});
  denies(()=>h.run({...assign,actorId:ADMIN}));
  denies(()=>h.run({...assign,urgent:false}));
  h.run(assign);
  const receipt=upload(h,OTHER).result;
  assert.equal(h.state.versions.find(v=>v.id===receipt.versionId).uploaderId,OTHER);
  denies(()=>upload(h,OTHER,'req-jordan'));
  assert.deepEqual(view(h.state,OTHER,'p1').requirements.map(r=>r.id),['req-w9']);
  review(h,receipt.versionId,'req-w9',{actorId:OTHER});
  assert.equal(h.state.tasks.find(t=>t.id==='task-w9').completedBy,OTHER);
  assert.equal(h.state.practices.find(p=>p.id==='p1').ownerId,S);
  h.run({actorId:SUP,type:'practice.set-leave',practiceId:'p1',onLeave:false,reason:'Owner returned'});
  assert.equal(h.state.coverage.length,0);
});

test('client history excludes discrepancy notes, raw internal detail and future task dates', () => {
  const h=harness();
  const secret='INTERNAL ONLY SYNTHETIC STRATEGY';
  h.state.tasks[0].dueAt='2027-02-01T12:00:00.000Z';
  h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',internalNote:secret});
  h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',reference:'SYN-REF-17',summary:'Payer confirmed receipt.',internalNote:secret});
  const client=view(h.state,C), staff=view(h.state,S);
  assert(!('internalHistory' in client));
  assert(!('credit' in client));
  assert(!JSON.stringify(client).includes(secret));
  assert(!JSON.stringify(client).includes('2027-02-01'));
  assert(client.history.some(e=>e.reference==='SYN-REF-17'&&e.summary==='Payer confirmed receipt.'));
  assert(!client.history.some(e=>e.summary==='Unverified internal note.'));
  assert(staff.internalHistory.some(e=>e.details.internalNote===secret));
});

test('unsupported followup note earns no verified credit; tracking proof does, within application scope', () => {
  const h=harness();
  h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',internalNote:'No tracking or document available'});
  assert.equal(lastEvent(h).type,'followup.discrepancy');
  assert.equal(lastEvent(h).credit,null);
  assert.equal(lastEvent(h).clientVisible,false);
  h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',reference:'SYNTHETIC-CALL-9',summary:'Confirmed receipt, pending payer review.'});
  assert.equal(lastEvent(h).credit,'followup');
  assert.equal(lastEvent(h).clientVisible,true);
  denies(()=>h.run({actorId:S,type:'followup.record',applicationId:'app-jordan-aetna',versionId:'version-license-1',summary:'Incorrect cross-application proof'}),'INVALID_EVIDENCE');
  assert.equal(h.state.events.filter(e=>e.credit==='submission').length,0);
});

test('late actual occurrence retains recorded time and Karachi work day without blocking a later action', () => {
  const h=harness();
  h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',reference:'SYNTHETIC-LATE-1',summary:'Earlier confirmed contact.',occurredAt:'2026-10-26T20:30:00+00:00'});
  const earlier=lastEvent(h);
  assert.equal(earlier.occurredAt,'2026-10-26T20:30:00.000Z');
  assert.equal(earlier.recordedAt,NOW);
  assert.equal(earlier.details.staffCreditDay,'2026-10-27');
  h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',reference:'SYNTHETIC-TODAY-2',summary:'Current confirmed contact.'});
  assert.equal(lastEvent(h).recordedAt,NOW);
  assert.equal(lastEvent(h).details.staffCreditDay,'2026-10-28');
  assert.equal(staffCreditDay('2026-10-27T19:01:00Z'),'2026-10-28');
  assert.equal(instant('2026-10-28T17:40:00+05:00'),NOW);
  denies(()=>instant('2026-10-28T12:40:00'),'INVALID_TIME');
  denies(()=>h.run({actorId:S,type:'followup.record',applicationId:'app-avery-united',reference:'SYN-FUTURE',summary:'Future work cannot be completed.',occurredAt:'2026-10-29T12:40:00Z'}),'INVALID_TIME');
});

test('support business time pauses overnight, on configured holidays and across DST weekends', () => {
  const calendar=syntheticSeed().settings.supportCalendar;
  // Dec 24 16:00 CST to Dec 28 10:00 CST: one hour Thursday, holiday Friday, weekend, one hour Monday.
  assert.equal(businessMinutesBetween('2026-12-24T22:00:00Z','2026-12-28T16:00:00Z',calendar),120);
  // DST ends Nov 1. Business Friday afternoon and Monday morning remain two real hours.
  assert.equal(businessMinutesBetween('2026-10-30T21:00:00Z','2026-11-02T16:00:00Z',calendar),120);
  assert.equal(localParts('2026-10-30T14:00:00Z','America/Chicago').minute,540);
  assert.equal(localParts('2026-11-02T15:00:00Z','America/Chicago').minute,540);
  assert.equal(responseTargetMinutes(calendar),240);
  assert.equal(responseTargetMinutes({...calendar,response:{value:45,unit:'minutes'}}),45);
  assert.equal(responseTargetMinutes({...calendar,response:{value:2,unit:'days'}}),960);
});

test('support stays one thread, waiting does not resolve it, reopening creates one new response cycle', () => {
  const h=harness();
  const opened=h.run({actorId:C,type:'support.open',subject:'W-9 help',text:'Which synthetic file?',applicationId:'app-avery-united'}).result;
  assert.equal(h.state.threads[0].status,'waiting-on-team');
  h.run({actorId:S,type:'support.reply',threadId:opened.threadId,text:'Please use the current sample.'});
  assert.equal(h.state.threads[0].status,'waiting-on-client');
  assert.equal(h.state.tasks.find(t=>t.id===opened.taskId).status,'open');
  h.run({actorId:C,type:'support.reply',threadId:opened.threadId,text:'I have another question.'});
  assert.equal(h.state.threads[0].status,'waiting-on-team');
  h.run({actorId:S,type:'support.resolve',threadId:opened.threadId,reason:'Question answered'});
  assert.equal(h.state.tasks.find(t=>t.id===opened.taskId).completedBy,S);
  const reopened=h.run({actorId:C,type:'support.reopen',threadId:opened.threadId}).result;
  h.run({actorId:C,type:'support.reopen',threadId:opened.threadId});
  assert.equal(h.state.threads.length,1);
  assert.equal(h.state.threads[0].cycle,2);
  assert.equal(h.state.threads[0].messages.length,3);
  assert.notEqual(reopened.taskId,opened.taskId);
  assert.equal(h.state.tasks.filter(t=>t.threadId===opened.threadId&&t.status==='open').length,1);
  assert.equal(h.state.events.filter(e=>e.type==='support.reopened').length,1);
  assert.equal(h.state.events.filter(e=>e.credit==='submission').length,0);
  denies(()=>h.run({actorId:C,type:'support.open',subject:'Wrong context',text:'Do not cross practices.',applicationId:'app-cedar'}));
});

test('lost confirmation recovery distinguishes persisted receipt, unknown key and incomplete file finalization', () => {
  const h=harness(), key='recover-upload-operation';
  assert.deepEqual(recover(h.state,C,key),{state:'unknown'});
  const result=upload(h,C,'req-w9',{key}).result;
  assert.deepEqual(recover(h.state,C,key),{state:'confirmed',result});
  assert.deepEqual(recover(h.state,'client-other',key),{state:'unknown'});
  const blobId=h.state.versions.find(v=>v.id===result.versionId).blobId;
  h.state.blobs=h.state.blobs.filter(b=>b.id!==blobId);
  assert.deepEqual(recover(h.state,C,key),{state:'pending-finalization'});
  assert.equal(h.state.versions.filter(v=>v.requirementId==='req-w9').length,1);
});

test('effect failure preserves business write and repeated failure/retry cannot duplicate work or delivery jobs', () => {
  const h=harness();
  h.run({actorId:S,type:'request',requirementId:'req-w9'});
  const job=h.state.effects[0], originalTasks=structuredClone(h.state.tasks), notices=structuredClone(h.state.notices);
  denies(()=>h.run({actorId:S,type:'effect.run',jobId:job.id,simulateFailure:true}));
  h.run({actorId:ADMIN,type:'effect.run',jobId:job.id,simulateFailure:true});
  h.run({actorId:ADMIN,type:'effect.run',jobId:job.id,simulateFailure:true});
  assert.deepEqual(h.state.tasks,originalTasks);
  assert.deepEqual(h.state.notices,notices);
  assert.equal(h.state.effects.length,1);
  assert.equal(h.state.effects[0].state,'pending');
  assert.equal(h.state.failureReports.length,1);
  assert.equal(h.state.failureReports[0].occurrences,2);
  assert.equal(h.state.failureReports[0].environment,'local-v2');
  assert.equal(h.state.failureReports[0].state,'open');
  h.run({actorId:ADMIN,type:'effect.run',jobId:job.id,simulateFailure:false});
  const completedEventCount=h.state.events.length;
  assert.equal(h.state.effects[0].state,'complete');
  assert.equal(h.state.failureReports[0].state,'recovered');
  assert.equal(h.state.effects[0].attempts,3);
  h.run({actorId:ADMIN,type:'effect.run',jobId:job.id,simulateFailure:false});
  assert.equal(h.state.events.length,completedEventCount);
  assert.equal(h.state.effects[0].attempts,3);
  assert.deepEqual(h.state.tasks,originalTasks);
  assert.equal(h.state.versions.length,1);
  assert(!('effects' in view(h.state,C)));
});

test('placement correction into a context with older approved evidence remains reviewable despite version-number collision', () => {
  const h=harness(), received=upload(h).result;
  // Both origin chains currently have version number 1. Moving the pending file
  // must not make an older approved target version appear to be the newest work.
  h.run({actorId:S,type:'document.correct-placement',requirementId:'req-w9',targetRequirementId:'req-license',versionId:received.versionId,reason:'Pending replacement belongs with license'});
  assert.equal(view(h.state,S).requirements.find(r=>r.id==='req-license').currentVersionId,received.versionId);
  review(h,received.versionId,'req-license');
  assert.equal(h.state.versions.find(v=>v.id===received.versionId).status,'approved');
  assert.equal(h.state.versions.find(v=>v.id==='version-license-1').status,'approved');
});

test('returning a requested upload issues one new exact-version notice while retries remain deduplicated', () => {
  const h=harness();
  h.run({actorId:S,type:'request',requirementId:'req-w9'});
  const originalTaskId=h.state.requirements.find(r=>r.id==='req-w9').taskId;
  const received=upload(h).result;
  review(h,received.versionId,'req-w9',{decision:'returned',reason:'Please update the synthetic sample.'});
  assert.equal(h.state.notices.length,2,'A return is a new actionable client request, distinct from initial request');
  assert.notEqual(h.state.notices[0].key,h.state.notices[1].key);
  assert.equal(h.state.requirements.find(r=>r.id==='req-w9').taskId,originalTaskId,'Return must reuse the existing actionable task');
  assert.equal(h.state.effects.length,2);
  review(h,received.versionId,'req-w9',{decision:'returned',reason:'Please update the synthetic sample.'});
  assert.equal(h.state.notices.length,2);
  assert.equal(h.state.effects.length,2);
  assert.equal(h.state.reminders.filter(r=>r.requirementId==='req-w9'&&r.state==='scheduled').length,1);
});

test('late review uses actual receipt and occurrence rather than today’s upload-entry time',()=>{
  const h=harness();
  const received=upload(h,S,'req-w9',{receivedAt:'2026-10-26T18:00:00Z'}).result;
  review(h,received.versionId,'req-w9',{occurredAt:'2026-10-27T19:30:00Z'});
  assert.equal(lastEvent(h).occurredAt,'2026-10-27T19:30:00.000Z');
  assert.equal(lastEvent(h).recordedAt,NOW);assert.equal(lastEvent(h).details.staffCreditDay,'2026-10-28');
});

test('temporary coverage read projection exposes only covered requirement, no unrelated application blockers or support',()=>{
  const h=harness();
  h.run({actorId:SUP,type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'Synthetic leave'});
  h.run({actorId:SUP,type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:OTHER,urgent:true,reason:'Urgent W9 deadline'});
  const v=view(h.state,OTHER,'p1');
  assert.deepEqual(v.requirements.map(r=>r.id),['req-w9']);assert.deepEqual(v.tasks.map(t=>t.id),['task-w9']);
  assert(!JSON.stringify(v).includes('Jordan'));assert(!JSON.stringify(v).includes('Texas license'));assert.equal(v.threads.length,0);
});
