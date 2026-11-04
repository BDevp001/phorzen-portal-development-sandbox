import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execute, view, advanceLocalClock } from '../build/domain/service.js';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';
import { syntheticSeed } from '../build/domain/seed.js';

const NOW='2026-10-28T12:40:00.000Z', A='app-avery-united', B='app-jordan-aetna';
const C='client-avery',S='staff-maya',ADMIN='admin-robin',SUP='supervisor-jules';
function harness(initial=syntheticLifecycleSeed()) {
  let state=initial,n=0,now=NOW;
  const rt={now:()=>now,digest:value=>createHash('sha256').update(value).digest('hex')};
  return {get state(){return state;},set state(v){state=v;},time(value){now=value;},
    run(c){const out=execute(state,{key:`lifecycle-operation-${++n}`,...c},rt);state=out.state;return out;},
    tick(){const out=advanceLocalClock(state,rt);state=out.state;return out;}};
}
const denies=(fn,code)=>assert.throws(fn,e=>code?e?.code===code:!!e?.code);
const app=(h,id=A)=>h.state.applications.find(a=>a.id===id);
function uploaded(h,req='req-w9',extra={}){return h.run({actorId:C,type:'upload',requirementId:req,source:'portal',fileName:'synthetic-lifecycle.txt',receivedAt:NOW,syntheticContent:`SYNTHETIC LIFECYCLE ${req}`, ...extra}).result;}
function reviewed(h,req='req-w9',extra={}){const r=uploaded(h,req,extra);h.run({actorId:S,type:'review',requirementId:req,versionId:r.versionId,decision:'approved'});return r;}
function ready(h){reviewed(h);return h;}
function sent(h,extra={}){return h.run({actorId:S,type:'payer.submit',applicationId:A,occurredAt:NOW,method:'portal',reference:'SYN-SUBMISSION-1',...extra}).result;}
function contact(h,extra={}){return h.run({actorId:S,type:'payer.followup.record',applicationId:A,occurredAt:NOW,channel:'phone',reference:'SYN-CALL-1',externalEventId:'SYN-EXTERNAL-CALL-1',sourceSummary:'INTERNAL SOURCE CONTEXT',nextAction:'INTERNAL NEXT ACTION',...extra}).result;}
function outcome(h,extra={}){return h.run({actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-FINAL-1',externalEventId:'SYN-EXTERNAL-FINAL-1',summary:'Payer confirmed final participation.',sourceSummary:'INTERNAL FINAL CONTEXT',effectiveAt:'2026-10-28T11:40:00.000Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false,...extra}).result;}
const submissionCount=h=>h.state.events.filter(e=>e.credit==='submission').length;
const contactCount=h=>h.state.events.filter(e=>e.credit==='followup').length;
const notices=h=>h.state.notices.filter(n=>n.kind==='outcome').length;

test('older first-slice state remains readable and clock no-op creates no invented payer history',()=>{
  const h=harness(syntheticSeed()),before=structuredClone(h.state);
  view(h.state,C);const tick=h.tick();
  assert.equal(tick.changed,false);assert.deepEqual(h.state,before);assert.equal(h.state.payer,undefined);
});

test('actual initial submission records one original date and immutable reviewed-version set',()=>{
  const h=ready(harness());assert.equal(submissionCount(h),0);
  const first=sent(h),snapshot=structuredClone(h.state.payer.submissions[0]);
  assert.equal(app(h).submittedAt,NOW);assert.equal(app(h).status,'Application Submitted');
  assert.equal(submissionCount(h),1);assert.equal(snapshot.sentVersions.length,2);
  assert(snapshot.sentVersions.every(v=>v.approvedAt<=snapshot.occurredAt));
  const second=sent(h,{reference:'SYN-LATER-TRACK',occurredAt:'2026-10-28T12:39:00.000Z'});
  assert.equal(second.submissionId,first.submissionId);assert.equal(submissionCount(h),1);
  assert.deepEqual(h.state.payer.submissions[0],snapshot);assert.equal(app(h).submittedAt,NOW);
  assert.equal(h.state.tasks.filter(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open').length,1);
});

test('initial submission rejects missing prerequisites and actual sending before the reviewed versions existed',()=>{
  const h=harness();denies(()=>sent(h),'PREREQUISITES_REQUIRED');ready(h);
  denies(()=>sent(h,{occurredAt:'2026-10-27T12:00:00.000Z'}));
  assert.equal(h.state.payer.submissions.length,0);assert.equal(submissionCount(h),0);assert.equal(app(h).submittedAt,undefined);
});

test('client and unassigned staff cannot submit, add payer outcomes or inspect another practice',()=>{
  const h=ready(harness()),before=structuredClone(h.state);
  denies(()=>sent(h,{actorId:C,role:'admin'}),'FORBIDDEN');
  denies(()=>outcome(h,{actorId:'staff-noah'}),'FORBIDDEN');
  denies(()=>view(h.state,'client-other','p1'),'FORBIDDEN');
  assert.deepEqual(h.state,before);
});

test('unknown legacy history stays unknown when recording a current actual payer interaction',()=>{
  const h=harness();app(h).status='Active in Network';app(h).submittedAt=undefined;
  contact(h);assert.equal(app(h).submittedAt,undefined);assert.equal(app(h).status,'Active in Network');
  assert.equal(h.state.payer.submissions.length,0);assert.equal(submissionCount(h),0);
  denies(()=>sent(h),'LEGACY_CONTEXT_REQUIRED');
});

test('referenced phone case ID alone qualifies once and early response resolves only its matching followup',()=>{
  const h=ready(harness());sent(h);
  const original=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');original.dueAt='2026-11-03T12:40:00.000Z';
  const unrelated={id:'synthetic-unrelated-followup',practiceId:'p1',applicationId:B,kind:'followup',title:'Other payer task',status:'open',ownerId:S,dueAt:'2026-11-04T12:40:00.000Z'};h.state.tasks.push(unrelated);
  const first=contact(h,{nextFollowupAt:'2026-11-05T12:40:00.000Z'});
  const second=contact(h,{externalEventId:'SYN-SAME-REAL-CALL-DIFFERENT-ENTRY',nextFollowupAt:'2026-11-05T12:40:00.000Z'});
  assert.equal(first.followupId,second.followupId);assert.equal(contactCount(h),1);
  assert.equal(h.state.tasks.find(t=>t.id===original.id).status,'complete');
  assert.equal(h.state.tasks.find(t=>t.id===original.id).dueAt,'2026-11-03T12:40:00.000Z');
  assert.equal(h.state.tasks.filter(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open').length,1);
  assert.deepEqual(h.state.tasks.find(t=>t.id===unrelated.id),unrelated);assert.equal(submissionCount(h),1);
});

test('unsupported notes and vague attempts are not qualifying payer followups',()=>{
  const h=harness();
  denies(()=>contact(h,{reference:undefined,summary:'We tried calling.'}),'PROOF_REQUIRED');
  for(const summary of ['No response','Left message','Unsuccessful attempt'])denies(()=>contact(h,{summary}),'VAGUE_OUTCOME');
  assert.equal(h.state.payer.followups.length,0);assert.equal(contactCount(h),0);
});

test('same interaction identity with conflicting time or proof is rejected rather than overwritten',()=>{
  const h=harness();contact(h);const before=structuredClone(h.state.payer.followups);
  denies(()=>contact(h,{reference:'SYN-DIFFERENT-REF'}),'SOURCE_EVENT_CONFLICT');
  denies(()=>contact(h,{occurredAt:'2026-10-28T12:39:00.000Z'}),'SOURCE_EVENT_CONFLICT');
  assert.deepEqual(h.state.payer.followups,before);assert.equal(contactCount(h),1);
});

test('internal source notes, raw notes, next actions and future followup time remain absent from client projections',()=>{
  const h=harness();
  contact(h,{internalNote:'INTERNAL RAW NOTE',nextFollowupAt:'2026-11-09T12:40:00.000Z'});
  const client=JSON.stringify(view(h.state,C));
  for(const privateValue of ['INTERNAL SOURCE CONTEXT','INTERNAL RAW NOTE','INTERNAL NEXT ACTION','2026-11-09'])assert(!client.includes(privateValue),`Client leaked ${privateValue}`);
  const staff=JSON.stringify(view(h.state,S));assert(staff.includes('INTERNAL SOURCE CONTEXT'));assert(staff.includes('2026-11-09'));
  assert(client.includes('SYN-CALL-1'));
});

test('late actual payer contact keeps UTC occurrence distinct from recording time and Karachi credit day',()=>{
  const h=harness();contact(h,{occurredAt:'2026-10-26T20:30:00+00:00'});
  const record=h.state.payer.followups[0],event=h.state.events.find(e=>e.type==='payer.followup-completed');
  assert.equal(record.occurredAt,'2026-10-26T20:30:00.000Z');assert.equal(record.recordedAt,NOW);
  assert.equal(event.details.staffCreditDay,'2026-10-27');
  contact(h,{externalEventId:'SYN-TODAY-CALL',reference:'SYN-TODAY-REF'});assert.equal(contactCount(h),2);
  assert.equal(view(h.state,C).practice.timeZone,'America/Chicago');
});

test('optional document request is non-blocking; actual submission prerequisite blocks only its application',()=>{
  const optional=ready(harness());
  optional.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-OPTIONAL',title:'Optional payer extra',reason:'Informational extra',stage:'submission'});
  sent(optional);assert.equal(submissionCount(optional),1);
  const required=ready(harness());reviewed(required,'req-jordan');
  const request=required.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-REQUIRED',title:'Actual initial prerequisite',reason:'Payer requires this before sending',blocking:true,stage:'submission'}).result;
  denies(()=>sent(required),'PREREQUISITES_REQUIRED');
  sent(required,{applicationId:B,reference:'SYN-JORDAN-SEND'});assert.equal(submissionCount(required),1);
  reviewed(required,request.requirementId);sent(required);assert.equal(submissionCount(required),2);
});

test('activation-only dependency does not block actual initial submission',()=>{
  const h=ready(harness());
  h.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-ACTIVATION-ONLY',title:'Later activation prerequisite',reason:'Needed only at final activation',blocking:true,stage:'activation'});
  sent(h);assert.equal(app(h).status,'Application Submitted');assert.equal(submissionCount(h),1);
});

test('duplicate exact payer document request reuses requirement/task/deadline while changed facts conflict',()=>{
  const h=harness(),command={actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-REQ-ONCE',title:'Synthetic signed page',reason:'Actual payer instruction',stage:'supplemental-response',dueAt:'2026-11-02T12:40:00.000Z'};
  const first=h.run(command).result,second=h.run(command).result;
  assert.equal(first.blockerId,second.blockerId);assert.equal(first.requirementId,second.requirementId);
  assert.equal(h.state.payer.blockers.length,1);assert.equal(h.state.tasks.filter(t=>t.requirementId===first.requirementId).length,1);
  denies(()=>h.run({...command,dueAt:'2026-11-03T12:40:00.000Z'}),'SOURCE_EVENT_CONFLICT');
});

test('supplemental response requires normal review and adds no first/full resend credit or date reset',()=>{
  const h=ready(harness());sent(h);const original=structuredClone(h.state.payer.submissions[0]);
  const request=h.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-SUPPLEMENT',title:'Requested page',reason:'Payer requested an additional page',stage:'supplemental-response',dueAt:'2026-11-02T12:40:00.000Z'}).result;
  const command={actorId:S,type:'payer.supplemental-send',applicationId:A,blockerId:request.blockerId,occurredAt:NOW,method:'portal',reference:'SYN-SUPPLEMENT-SEND'};
  const receipt=uploaded(h,request.requirementId);
  denies(()=>h.run(command),'REVIEW_REQUIRED');
  h.run({actorId:S,type:'review',requirementId:request.requirementId,versionId:receipt.versionId,decision:'approved'});
  const first=h.run(command).result,second=h.run(command).result;
  assert.equal(first.sendId,second.sendId);assert.equal(h.state.payer.supplementalSends.length,1);
  assert.equal(h.state.payer.blockers.find(b=>b.id===request.blockerId).status,'resolved');
  assert.equal(h.state.payer.blockers.find(b=>b.id===request.blockerId).dueAt,'2026-11-02T12:40:00.000Z');
  assert.equal(submissionCount(h),1);assert.equal(app(h).submittedAt,NOW);assert.deepEqual(h.state.payer.submissions[0],original);
  assert.equal(h.state.payer.submissions.length,1);
});

test('supplemental send cannot claim a version reviewed after its actual send instant',()=>{
  const h=ready(harness());sent(h);
  const request=h.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-SUPPLEMENT-TIME',title:'Requested later page',reason:'Actual request',stage:'supplemental-response'}).result;
  reviewed(h,request.requirementId);
  denies(()=>h.run({actorId:S,type:'payer.supplemental-send',applicationId:A,blockerId:request.blockerId,occurredAt:'2026-10-28T12:39:00.000Z',method:'portal',reference:'SYN-IMPOSSIBLE-SEND'}));
  assert.equal(h.state.payer.supplementalSends.length,0);
});

test('exact initial sent-version snapshots survive later approved replacements unchanged',()=>{
  const h=ready(harness());sent(h);const snapshot=structuredClone(h.state.payer.submissions[0].sentVersions);
  const newer=uploaded(h,'req-license',{syntheticContent:'SYNTHETIC NEW LICENSE'});
  h.run({actorId:S,type:'review',requirementId:'req-license',versionId:newer.versionId,decision:'approved'});
  assert.deepEqual(h.state.payer.submissions[0].sentVersions,snapshot);
  assert(snapshot.some(v=>v.versionId==='version-license-1'));
  assert(!snapshot.some(v=>v.versionId===newer.versionId));
});

test('final phone confirmation requires referenced actual final scope and written-proof request',()=>{
  const h=harness();
  denies(()=>outcome(h,{reference:undefined}),'PROOF_REQUIRED');
  denies(()=>outcome(h,{finalConfirmation:false}),'FINAL_CONFIRMATION_REQUIRED');
  denies(()=>outcome(h,{writtenProofRequested:false}),'WRITTEN_PROOF_REQUEST_REQUIRED');
  assert.equal(h.state.payer.outcomes.length,0);assert.equal(contactCount(h),0);
});

test('referenced final phone confirmation activates once and retains one same-owner written-proof responsibility',()=>{
  const h=ready(harness());sent(h);const result=outcome(h);
  assert.equal(app(h).status,'Active in Network');assert.equal(app(h).networkParticipation,'in_network');
  assert.equal(h.state.payer.outcomes[0].writtenProofPending,true);
  const proofTasks=h.state.tasks.filter(t=>t.applicationId===A&&t.kind==='written-proof'&&t.status==='open');
  assert.equal(proofTasks.length,1);assert.equal(proofTasks[0].ownerId,S);
  assert.equal(contactCount(h),1);assert.equal(submissionCount(h),1);assert.equal(notices(h),1);
  const again=outcome(h);assert.equal(again.outcomeId,result.outcomeId);
  assert.equal(h.state.payer.outcomes.length,1);assert.equal(contactCount(h),1);assert.equal(notices(h),1);
  assert.equal(h.state.events.filter(e=>e.type==='payer.activated').length,1);assert.equal(h.tick().changed,false);
});

test('future verified effective instant activates on local clock without new staff contact or approval',()=>{
  const h=harness();outcome(h,{effectiveAt:'2026-10-29T12:40:00.000Z'});
  assert.equal(app(h).status,'Approved');assert.notEqual(app(h).networkParticipation,'in_network');
  assert.equal(view(h.state,C).applications.find(a=>a.id===A).lifecycle.effective.state,'verified-future');
  const beforeContact=contactCount(h),beforeNotices=notices(h);
  assert.equal(h.tick().changed,false);h.time('2026-10-29T12:40:00.000Z');assert.equal(h.tick().changed,true);
  assert.equal(app(h).status,'Active in Network');assert.equal(contactCount(h),beforeContact);assert.equal(notices(h),beforeNotices);
  assert.equal(h.state.events.find(e=>e.type==='payer.activated').actorId,'system-local-activation');
  assert.equal(h.tick().changed,false);
});

test('holds, unmet conditions, pauses and scoped activation prerequisite prevent activation',()=>{
  for(const change of ['outcome-hold','outcome-conditions','app-hold','app-conditions','app-pause','activation-blocker']){
    const h=harness();
    if(change==='app-hold')app(h).hold=true;
    if(change==='app-conditions')app(h).conditionsMet=false;
    if(change==='activation-blocker')h.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-ACT-BLOCK',title:'Final condition evidence',reason:'Actual prerequisite',stage:'activation',blocking:true});
    outcome(h,{contradictoryHold:change==='outcome-hold',conditionsSatisfied:change!=='outcome-conditions',effectiveAt:'2026-10-29T12:40:00.000Z'});
    if(change==='app-pause')app(h).pause={reason:'Recorded staff pause',actorId:S,at:NOW};
    h.time('2026-10-29T13:00:00.000Z');assert.equal(h.tick().changed,false,change);
    assert.notEqual(app(h).status,'Active in Network',change);
    assert.equal(view(h.state,C).applications.find(a=>a.id===A).lifecycle.effective.state,'hold',change);
  }
});

test('later matching reviewed letter adds evidence/history without status/date/credit reset or second alert',()=>{
  const h=ready(harness());sent(h);const result=outcome(h),record=h.state.payer.outcomes.find(o=>o.id===result.outcomeId);
  const firstSubmission=structuredClone(h.state.payer.submissions[0]),firstContact=contactCount(h),firstNotices=notices(h),firstEffective=app(h).effectiveAt;
  const receipt=uploaded(h,record.proofRequirementId,{syntheticContent:'SYNTHETIC MATCHING FINAL LETTER'});
  const command={actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:record.id,versionId:receipt.versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:firstEffective,occurredAt:NOW};
  denies(()=>h.run(command),'INVALID_EVIDENCE');
  h.run({actorId:S,type:'review',requirementId:record.proofRequirementId,versionId:receipt.versionId,decision:'approved'});
  const attached=h.run(command).result,retry=h.run(command).result;
  assert.equal(attached.evidenceId,retry.evidenceId);assert.equal(h.state.payer.evidence.length,1);
  assert.equal(app(h).status,'Active in Network');assert.equal(app(h).effectiveAt,firstEffective);assert.equal(app(h).submittedAt,NOW);
  assert.deepEqual(h.state.payer.submissions[0],firstSubmission);assert.equal(contactCount(h),firstContact);assert.equal(notices(h),firstNotices);
  assert.equal(h.state.payer.outcomes.find(o=>o.id===record.id).writtenProofPending,false);
  assert.equal(h.state.events.filter(e=>e.type==='payer.written-confirmation-received').length,1);
  assert(view(h.state,C).history.some(e=>e.summary==='Matching written payer confirmation received.'));
  assert.equal(h.state.tasks.find(t=>t.id===record.taskId).status,'complete');
});

test('contradictory effective date or other application document cannot take matching-proof shortcut',()=>{
  const h=harness();outcome(h);const record=h.state.payer.outcomes[0];
  const proof=reviewed(h,record.proofRequirementId,{syntheticContent:'SYNTHETIC CONTRADICTORY LETTER'});
  const command={actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:record.id,versionId:proof.versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:'2026-10-30T12:40:00Z',occurredAt:NOW};
  denies(()=>h.run(command),'CONTRADICTORY_EVIDENCE');
  const other=reviewed(h,'req-jordan');
  denies(()=>h.run({...command,versionId:other.versionId,confirmedEffectiveAt:record.effectiveAt}),'INVALID_EVIDENCE');
  assert.equal(h.state.payer.evidence.length,0);assert.equal(app(h).status,'Active in Network');
});

test('approval remains scoped and does not imply participation or complete sibling applications',()=>{
  const h=harness();
  outcome(h,{status:'Approved',basis:'document',versionId:'version-license-1',reference:undefined,externalEventId:'SYN-PARTIAL-APPROVAL'});
  assert.equal(app(h).status,'Approved');assert.notEqual(app(h).networkParticipation,'in_network');
  assert.equal(app(h,B).status,'Pending');assert.equal(h.state.payer.outcomes.length,1);assert.equal(submissionCount(h),0);
  assert.equal(h.state.tasks.filter(t=>t.applicationId===A&&t.kind==='activation'&&t.status==='open').length,1);
});

test('same real denial with exact scope/time/evidence is one event; distinct date/evidence are retained',()=>{
  const h=harness(),base={status:'Denied',basis:'document',versionId:'version-license-1',reference:'SYN-DENIAL-1',externalEventId:'SYN-DENIAL-EVENT',reason:'Actual payer denial',summary:'Payer denied this application.'};
  outcome(h,base);outcome(h,{...base,externalEventId:'SYN-DUPLICATE-ENTRY'});
  assert.equal(h.state.payer.outcomes.length,1);assert.equal(notices(h),1);
  denies(()=>outcome(h,{...base,summary:'Different facts under same source event.'}),'SOURCE_EVENT_CONFLICT');
  outcome(h,{...base,occurredAt:'2026-10-27T12:40:00Z',externalEventId:'SYN-DIFFERENT-DATE'});
  outcome(h,{...base,reference:'SYN-DIFFERENT-EVIDENCE',externalEventId:'SYN-DIFFERENT-EVIDENCE-EVENT'});
  assert.equal(h.state.payer.outcomes.length,3);assert.equal(app(h).status,'Denied');assert.equal(submissionCount(h),0);
});

test('final reversal requires admin with reason and preserves original outcome and evidence',()=>{
  const h=harness();const denied=outcome(h,{status:'Denied',basis:'document',versionId:'version-license-1',reason:'Actual denial',externalEventId:'SYN-FIRST-DENIAL',summary:'Payer denied application.'});
  const original=structuredClone(h.state.payer.outcomes[0]);
  const reversal={status:'Approved',basis:'document',versionId:'version-license-1',reference:'SYN-OVERTURN-REF',externalEventId:'SYN-OVERTURN',summary:'Payer overturned prior denial.'};
  denies(()=>outcome(h,reversal),'ADMIN_APPROVAL_REQUIRED');denies(()=>outcome(h,{...reversal,actorId:SUP}),'ADMIN_APPROVAL_REQUIRED');
  denies(()=>outcome(h,{...reversal,actorId:ADMIN}),'INVALID_INPUT');
  const accepted=outcome(h,{...reversal,actorId:ADMIN,adminApprovalReason:'Verified payer letter overturning prior denial'});
  assert.notEqual(accepted.outcomeId,denied.outcomeId);assert.deepEqual(h.state.payer.outcomes[0],original);
  assert.equal(h.state.payer.outcomes[1].supersedesId,denied.outcomeId);assert.equal(h.state.payer.outcomes[1].actorId,ADMIN);assert.equal(app(h).status,'Approved');
});

test('generic status control cannot bypass final evidence or reverse protected final outcome',()=>{
  const h=harness();
  denies(()=>h.run({actorId:S,type:'payer.status',applicationId:A,status:'Active in Network',reference:'SYN-FAKE-FINAL',sourceSummary:'Raw note',occurredAt:NOW}),'INVALID_TRANSITION');
  outcome(h,{status:'Denied',basis:'document',versionId:'version-license-1',reason:'Actual denial',summary:'Denied by payer.'});
  denies(()=>h.run({actorId:S,type:'payer.status',applicationId:A,status:'In Review',reference:'SYN-RESET',sourceSummary:'Cannot reset final',occurredAt:NOW}),'FINAL_PROTECTED');
  assert.equal(app(h).status,'Denied');assert.equal(h.state.payer.outcomes.length,1);
});

test('ordinary status and outcome source context are internal while safe actual history remains visible',()=>{
  const h=harness();h.run({actorId:S,type:'payer.status',applicationId:A,status:'In Review',reference:'SYN-INREVIEW',sourceSummary:'PRIVATE STATUS SOURCE',occurredAt:NOW});
  outcome(h,{sourceSummary:'PRIVATE OUTCOME SOURCE'});
  const client=JSON.stringify(view(h.state,C));assert(!client.includes('PRIVATE STATUS SOURCE'));assert(!client.includes('PRIVATE OUTCOME SOURCE'));assert(!client.includes('INTERNAL FINAL CONTEXT'));
  assert(client.includes('SYN-INREVIEW'));assert(client.includes('Payer confirmed final participation.'));
  const staff=JSON.stringify(view(h.state,S));assert(staff.includes('PRIVATE STATUS SOURCE'));assert(staff.includes('PRIVATE OUTCOME SOURCE'));
});

test('one actual phone interaction entered as both contact and final outcome earns one contact credit',()=>{
  const h=harness();
  contact(h,{reference:'SYN-SHARED-PHONE',externalEventId:'SYN-SHARED-REAL-EVENT',summary:'Payer confirmed final participation.'});
  outcome(h,{reference:'SYN-SHARED-PHONE',externalEventId:'SYN-SHARED-REAL-EVENT'});
  contact(h,{reference:'SYN-SHARED-PHONE',externalEventId:'SYN-SHARED-REAL-EVENT',summary:'Payer confirmed final participation.'});
  assert.equal(h.state.payer.followups.length,1);assert.equal(contactCount(h),1);
  assert.equal(h.state.payer.outcomes.length,1);assert.equal(app(h).status,'Active in Network');
});

test('a supported corrected future effective date preserves old/new history and supersedes obsolete clock activation',()=>{
  const h=harness();outcome(h,{effectiveAt:'2026-10-29T12:40:00Z'});
  const old=structuredClone(h.state.payer.outcomes[0]);
  h.time('2026-10-28T13:40:00Z');
  outcome(h,{occurredAt:'2026-10-28T13:40:00Z',effectiveAt:'2026-10-29T14:40:00Z',reference:'SYN-CORRECTED-DATE-REF',externalEventId:'SYN-CORRECTED-DATE-EVENT',summary:'Payer corrected the final effective date.'});
  assert.deepEqual(h.state.payer.outcomes[0],old);assert.equal(h.state.payer.outcomes.length,2);
  assert.equal(app(h).effectiveAt,'2026-10-29T14:40:00.000Z');
  h.time('2026-10-29T12:40:00Z');assert.equal(h.tick().changed,false);assert.equal(app(h).status,'Approved');
  h.time('2026-10-29T14:40:00Z');assert.equal(h.tick().changed,true);
  assert.equal(h.state.events.filter(e=>e.type==='payer.activated').length,1);assert.equal(submissionCount(h),0);
});

test('unimplemented full resend or external send commands fail closed rather than fabricating submission credit',()=>{
  const h=ready(harness());sent(h);const before=structuredClone(h.state);
  for(const type of ['payer.resubmit','payer.send-external','payer.run-production-job']){
    denies(()=>h.run({actorId:ADMIN,type,applicationId:A,occurredAt:NOW,reference:'SYN-NO-AUTHORIZATION'}),'COMMAND_DISABLED');
  }
  assert.deepEqual(h.state,before);assert.equal(submissionCount(h),1);
});

test('factual payer approval cannot be contradicted by staff denial or generic waiting status',()=>{
  const h=harness();outcome(h,{status:'Approved',basis:'document',versionId:'version-license-1',externalEventId:'SYN-APPROVED-FIRST'});
  const approved=structuredClone(h.state.payer.outcomes[0]);
  const denial={status:'Denied',basis:'document',versionId:'version-license-1',reference:'SYN-NEW-DENIAL-REF',externalEventId:'SYN-NEW-DENIAL-EVENT',reason:'New letter contradicts prior approval',summary:'Payer denial contradicts prior approval.'};
  denies(()=>outcome(h,denial),'ADMIN_APPROVAL_REQUIRED');
  denies(()=>h.run({actorId:S,type:'payer.status',applicationId:A,status:'In Review',reference:'SYN-WAITING-REGRESSION',sourceSummary:'Cannot regress approved outcome',occurredAt:NOW}),'FINAL_PROTECTED');
  outcome(h,{...denial,actorId:ADMIN,adminApprovalReason:'Reviewed contradictory payer evidence'});
  assert.deepEqual(h.state.payer.outcomes[0],approved);assert.equal(h.state.payer.outcomes[1].supersedesId,approved.id);assert.equal(app(h).status,'Denied');
});

test('approved payer decision may naturally progress to referenced final activation without an extra admin gate',()=>{
  const h=harness();outcome(h,{status:'Approved',basis:'document',versionId:'version-license-1',externalEventId:'SYN-PRELIM-APPROVAL'});
  outcome(h,{reference:'SYN-FINAL-NATURAL-REF',externalEventId:'SYN-FINAL-NATURAL-EVENT'});
  assert.equal(app(h).status,'Active in Network');assert.equal(h.state.payer.outcomes.length,2);
  assert.equal(h.state.payer.outcomes[1].adminApprovalReason,undefined);assert.equal(h.state.payer.outcomes[0].status,'Approved');
});
