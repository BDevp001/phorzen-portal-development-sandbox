import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execute, view, approvedVersion } from '../build/domain/service.js';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';

const NOW='2026-10-28T12:40:00.000Z',A='app-avery-united',C='client-avery',S='staff-maya';
function harness(){let state=syntheticLifecycleSeed(),n=0,now=NOW;const rt={now:()=>now,digest:s=>createHash('sha256').update(s).digest('hex')};return {get state(){return state;},time(v){now=v;},run(c){const out=execute(state,{key:`lifecycle-remediation-${++n}`,...c},rt);state=out.state;return out;}};}
const failCode=(fn,code)=>assert.throws(fn,e=>e?.code===code);
function outcome(h,extra={}){return h.run({actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-REMEDIATION-FINAL',externalEventId:'SYN-REMEDIATION-FINAL-EVENT',summary:'Payer confirmed final participation.',sourceSummary:'SYNTHETIC exact final source context',effectiveAt:'2026-10-29T12:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false,...extra}).result;}
function latest(h){return h.state.payer.outcomes.at(-1);}
function corrected(h,extra={}){h.time('2026-10-28T13:40:00Z');return outcome(h,{occurredAt:'2026-10-28T13:40:00Z',effectiveAt:'2026-10-30T12:40:00Z',reference:'SYN-CORRECTED-REMEDIATION-FINAL',externalEventId:'SYN-CORRECTED-REMEDIATION-EVENT',summary:'Payer corrected its verified final effective date.',...extra});}
function uploaded(h,rId,extra={}){return h.run({actorId:C,type:'upload',requirementId:rId,source:'portal',fileName:'synthetic-remediation-letter.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC written confirmation with scoped effective information',...extra}).result;}
function reviewed(h,rId,extra={}){const file=uploaded(h,rId,extra);h.run({actorId:S,type:'review',requirementId:rId,versionId:file.versionId,decision:'approved'});return file;}
function attach(h,o,versionId,extra={}){return h.run({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:o.id,versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:o.effectiveAt,occurredAt:NOW,...extra}).result;}
function requirement(h,id){return view(h.state,C).requirements.find(r=>r.id===id);}
function status(h,extra={}){return h.run({actorId:S,type:'payer.status',applicationId:A,status:'Committee Review',occurredAt:NOW,reference:'SYN-STATUS-CURRENT',sourceSummary:'SYNTHETIC protected actual status source',...extra});}

test('PL2 an admin reversal duplicate cannot silently replace or ignore its recorded approval reason',()=>{
  const h=harness();outcome(h,{status:'Denied',basis:'document',versionId:'version-license-1',reason:'Actual payer denial',reference:'SYN-ADMIN-ORIGINAL',externalEventId:'SYN-ADMIN-ORIGINAL-EVENT'});
  const reversal={actorId:'admin-robin',status:'Approved',basis:'document',versionId:'version-license-1',reference:'SYN-ADMIN-REVERSAL',externalEventId:'SYN-ADMIN-REVERSAL-EVENT',adminApprovalReason:'Reviewed the actual overturning payer evidence'};
  outcome(h,reversal);const before=structuredClone(h.state);
  failCode(()=>outcome(h,{...reversal,adminApprovalReason:'Different approval rationale'}),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

for(const [label,changed] of [
  ['conditions satisfied',{conditionsSatisfied:false}],
  ['contradictory hold',{contradictoryHold:true}],
  ['final confirmation',{finalConfirmation:false}],
  ['written-proof requested',{writtenProofRequested:false}],
])test(`PL2 same real final outcome with changed ${label} fails closed and preserves original material facts`,()=>{
  const h=harness();outcome(h);const before=structuredClone(h.state);
  failCode(()=>outcome(h,changed),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

test('PL2 changing phone/document basis under identical valid evidence is a source conflict',()=>{
  const h=harness();outcome(h,{versionId:'version-license-1'});const before=structuredClone(h.state);
  failCode(()=>outcome(h,{versionId:'version-license-1',basis:'document'}),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

test('PL2 same real denial with changed reason cannot return false success or alter immutable denial',()=>{
  const h=harness(),denial={status:'Denied',basis:'document',versionId:'version-license-1',reason:'Actual original payer denial reason',summary:'Payer denied this application.'};outcome(h,denial);const before=structuredClone(h.state);
  failCode(()=>outcome(h,{...denial,reason:'Changed payer denial reason'}),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

test('PL2 same normalized source facts and offset-equivalent instants still deduplicate across keys',()=>{
  const h=harness(),first=outcome(h,{versionId:'version-license-1'}),events=structuredClone(h.state.events),tasks=structuredClone(h.state.tasks),notices=structuredClone(h.state.notices);
  const again=outcome(h,{versionId:'version-license-1',occurredAt:'2026-10-28T17:40:00+05:00',effectiveAt:'2026-10-29T17:40:00.000+05:00',summary:'  Payer confirmed final participation.  ',sourceSummary:'  SYNTHETIC exact final source context  '});
  assert.equal(again.outcomeId,first.outcomeId);assert.deepEqual(h.state.events,events);assert.deepEqual(h.state.tasks,tasks);assert.deepEqual(h.state.notices,notices);assert.equal(h.state.payer.outcomes.length,1);
});

test('PL2 source facts conflict under another entry ID even when exact payer proof identity deduplicates',()=>{
  const h=harness();outcome(h);const before=structuredClone(h.state);
  failCode(()=>outcome(h,{externalEventId:'SYN-ALTERNATE-ENTRY-ID',contradictoryHold:true}),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

test('PL1 superseded linked evidence cannot approve current corrected written-proof requirement',()=>{
  const h=harness();outcome(h);const old=structuredClone(latest(h));attach(h,old,'version-license-1');const oldTask=structuredClone(h.state.tasks.find(t=>t.id===old.taskId)),oldEvidence=structuredClone(h.state.payer.evidence),oldVersion=structuredClone(h.state.versions.find(v=>v.id==='version-license-1'));
  corrected(h);const current=latest(h),projected=requirement(h,current.proofRequirementId);
  assert.equal(current.writtenProofPending,true);assert.notEqual(projected.status,'approved');assert.equal(projected.approvedVersionId,undefined);assert.equal(approvedVersion(h.state,current.proofRequirementId),undefined);
  assert.equal(h.state.tasks.find(t=>t.id===current.taskId).status,'open');assert.deepEqual(h.state.tasks.find(t=>t.id===old.taskId),oldTask);assert.deepEqual(h.state.payer.evidence,oldEvidence);assert.deepEqual(h.state.versions.find(v=>v.id==='version-license-1'),oldVersion);
});

test('PL1 approved own-requirement historic file is not current matching proof after date correction',()=>{
  const h=harness();outcome(h);const old=structuredClone(latest(h)),letter=reviewed(h,old.proofRequirementId);attach(h,old,letter.versionId);const version=structuredClone(h.state.versions.find(v=>v.id===letter.versionId));
  corrected(h);const current=latest(h);assert.equal(current.proofRequirementId,old.proofRequirementId);assert.equal(current.writtenProofPending,true);assert.notEqual(requirement(h,current.proofRequirementId).status,'approved');assert.equal(approvedVersion(h.state,current.proofRequirementId),undefined);assert.deepEqual(h.state.versions.find(v=>v.id===letter.versionId),version);
});

test('PL1 normal upload and review approve the file without completing the current final matching gate',()=>{
  const h=harness();outcome(h);const current=latest(h),letter=reviewed(h,current.proofRequirementId);
  assert.equal(h.state.versions.find(v=>v.id===letter.versionId).status,'approved');assert.equal(current.writtenProofPending,true);
  assert.notEqual(requirement(h,current.proofRequirementId).status,'approved');assert.equal(requirement(h,current.proofRequirementId).approvedVersionId,undefined);assert.equal(approvedVersion(h.state,current.proofRequirementId),undefined);
  assert.equal(h.state.tasks.find(t=>t.id===current.taskId).status,'open');assert.equal(h.state.payer.evidence.length,0);
});

test('PL1 accepted current exact proof reuse needs no duplicate upload and does complete only the current matching gate',()=>{
  const h=harness();outcome(h);const current=latest(h),versions=h.state.versions.length;const linked=attach(h,current,'version-license-1');
  assert.equal(h.state.versions.length,versions);assert.equal(requirement(h,current.proofRequirementId).status,'approved');assert.equal(requirement(h,current.proofRequirementId).approvedVersionId,'version-license-1');assert.equal(approvedVersion(h.state,current.proofRequirementId).id,'version-license-1');assert.equal(latest(h).writtenProofPending,false);assert.equal(h.state.tasks.find(t=>t.id===current.taskId).status,'complete');
  const before=structuredClone(h.state.payer.evidence),again=attach(h,current,'version-license-1');assert.equal(again.evidenceId,linked.evidenceId);assert.deepEqual(h.state.payer.evidence,before);
});

test('PL1 corrected current outcome needs its own accepted match link even when reusing a reviewed historic version',()=>{
  const h=harness();outcome(h);const old=structuredClone(latest(h));attach(h,old,'version-license-1');corrected(h);const current=latest(h),versions=h.state.versions.length;
  assert.notEqual(requirement(h,current.proofRequirementId).status,'approved');attach(h,current,'version-license-1',{occurredAt:'2026-10-28T13:40:00Z'});
  assert.equal(h.state.versions.length,versions);assert.equal(h.state.payer.evidence.length,2);assert.equal(h.state.payer.evidence[0].outcomeId,old.id);assert.equal(h.state.payer.evidence[1].outcomeId,current.id);assert.equal(h.state.payer.evidence[1].matchedEffectiveAt,current.effectiveAt);
  assert.equal(requirement(h,current.proofRequirementId).status,'approved');assert.equal(latest(h).writtenProofPending,false);
});

test('PL1 accepted link from an old outcome ID is not current completion even when effective date is unchanged',()=>{
  const h=harness();outcome(h);const old=structuredClone(latest(h));attach(h,old,'version-license-1');corrected(h,{effectiveAt:old.effectiveAt});const current=latest(h);
  assert.notEqual(current.id,old.id);assert.equal(current.effectiveAt,old.effectiveAt);assert.equal(current.writtenProofPending,true);assert.notEqual(requirement(h,current.proofRequirementId).status,'approved');assert.equal(approvedVersion(h.state,current.proofRequirementId),undefined);
});

test('PL1 post-link authoritative scope drift cannot leave the current matching-proof requirement approved',()=>{
  const h=harness();outcome(h);const o=latest(h);attach(h,o,'version-license-1');const proof=structuredClone(h.state.payer.evidence);h.state.applications.find(a=>a.id===A).planId='synthetic-new-scope-plan';
  assert.notEqual(requirement(h,o.proofRequirementId).status,'approved');assert.equal(approvedVersion(h.state,o.proofRequirementId),undefined);assert.deepEqual(h.state.payer.evidence,proof);
});

test('PL3 late historical routine status records actual history without replacing the newer current status',()=>{
  const h=harness();status(h);const tasks=structuredClone(h.state.tasks);status(h,{status:'In Review',occurredAt:'2026-10-27T12:40:00Z',reference:'SYN-OLDER-STATUS',sourceSummary:'SYNTHETIC actual older status source'});
  assert.equal(h.state.applications.find(a=>a.id===A).status,'Committee Review');assert.deepEqual(h.state.tasks,tasks);
  const record=h.state.events.find(e=>e.type==='payer.status-recorded'&&e.reference==='SYN-OLDER-STATUS');assert(record);assert.equal(record.occurredAt,'2026-10-27T12:40:00.000Z');assert.equal(record.recordedAt,NOW);assert.equal(record.credit,null);
});

test('PL3 same actual instant with conflicting routine statuses fails closed independent of entry order',()=>{
  for(const [first,second] of [['In Review','Committee Review'],['Committee Review','In Review']]){
    const h=harness();status(h,{status:first});const before=structuredClone(h.state);
    failCode(()=>status(h,{status:second,reference:'SYN-CONFLICT-SAME-TIME',sourceSummary:'Conflicting actual same-instant status'}),'STATUS_ORDER_CONFLICT');assert.deepEqual(h.state,before);
  }
});

test('PL3 exact normalized current status duplicate creates no second status event',()=>{
  const h=harness();status(h);const events=structuredClone(h.state.events),tasks=structuredClone(h.state.tasks),app=structuredClone(h.state.applications);
  status(h,{occurredAt:'2026-10-28T17:40:00+05:00',sourceSummary:'  SYNTHETIC protected actual status source  '});assert.deepEqual(h.state.events,events);assert.deepEqual(h.state.tasks,tasks);assert.deepEqual(h.state.applications,app);
});

test('PL3 a genuine newer observation of the same status advances chronological protection',()=>{
  const h=harness();status(h,{occurredAt:'2026-10-28T11:40:00Z',reference:'SYN-FIRST-COMMITTEE'});status(h,{occurredAt:'2026-10-28T12:20:00Z',reference:'SYN-NEWER-COMMITTEE'});
  status(h,{status:'In Review',occurredAt:'2026-10-28T12:00:00Z',reference:'SYN-INTERVENING-OLDER-REVIEW'});
  assert.equal(h.state.applications.find(a=>a.id===A).status,'Committee Review');assert(h.state.events.some(e=>e.reference==='SYN-NEWER-COMMITTEE'&&e.occurredAt==='2026-10-28T12:20:00.000Z'));
});

test('PL3 routine status cannot regress a protected actual final outcome',()=>{
  const h=harness();outcome(h,{status:'Denied',basis:'document',versionId:'version-license-1',reason:'Actual denial reason'});const before=structuredClone(h.state);
  failCode(()=>status(h,{status:'In Review',occurredAt:'2026-10-27T12:40:00Z'}),'FINAL_PROTECTED');assert.deepEqual(h.state,before);
});

test('PL3 conflicting statuses at the same historical instant fail closed even behind a newer current update',()=>{
  for(const [first,second] of [['In Review','Dependent On'],['Dependent On','In Review']]){
    const h=harness();status(h);status(h,{status:first,occurredAt:'2026-10-28T11:40:00Z',reference:'SYN-HISTORICAL-TIE-FIRST'});const before=structuredClone(h.state);
    failCode(()=>status(h,{status:second,occurredAt:'2026-10-28T11:40:00Z',reference:'SYN-HISTORICAL-TIE-SECOND'}),'STATUS_ORDER_CONFLICT');assert.deepEqual(h.state,before);assert.equal(h.state.applications.find(a=>a.id===A).status,'Committee Review');
  }
});

test('PL3 explicit legacy status detail at a historical instant also protects against conflicting entry order',()=>{
  const h=harness();status(h);const historic={...structuredClone(h.state.events.at(-1)),id:'synthetic-legacy-structured-status',occurredAt:'2026-10-28T11:40:00.000Z',reference:'SYN-LEGACY-STRUCTURED-STATUS',summary:'Historical In Review observation.',details:{status:'In Review'}};h.state.events.push(historic);const before=structuredClone(h.state);
  failCode(()=>status(h,{status:'Dependent On',occurredAt:'2026-10-28T11:40:00Z',reference:'SYN-CONFLICT-LEGACY-STATUS'}),'STATUS_ORDER_CONFLICT');assert.deepEqual(h.state,before);
});

test('PL1 a saved legacy stale proof alias is masked without rewriting stored historical evidence',()=>{
  const h=harness();outcome(h);const old=structuredClone(latest(h));attach(h,old,'version-license-1');corrected(h);const current=latest(h),stored=h.state.requirements.find(r=>r.id===current.proofRequirementId);
  stored.linkedEvidenceVersionId='version-license-1';delete stored.proofOutcomeId;
  const before=structuredClone(h.state),projected=requirement(h,stored.id);
  assert.notEqual(projected.status,'approved');assert.equal(projected.approvedVersionId,undefined);assert.equal(projected.linkedEvidenceVersionId,undefined);assert.equal(approvedVersion(h.state,stored.id),undefined);
  assert.deepEqual(h.state,before);assert.equal(h.state.requirements.find(r=>r.id===stored.id).linkedEvidenceVersionId,'version-license-1');assert.equal(h.state.payer.evidence[0].outcomeId,old.id);assert.equal(latest(h).writtenProofPending,true);
});
