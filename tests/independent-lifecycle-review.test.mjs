import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execute,view,advanceLocalClock} from '../build/domain/service.js';
import {syntheticLifecycleSeed} from '../build/domain/lifecycle-seed.js';
const NOW='2026-10-28T12:40:00.000Z',A='app-avery-united',B='app-jordan-aetna',S='staff-maya',C='client-avery';
function harness(){let state=syntheticLifecycleSeed(),n=0,now=NOW;const rt={now:()=>now,digest:s=>createHash('sha256').update(s).digest('hex')};return {get state(){return state;},time(t){now=t;},run(c){const o=execute(state,{key:`independent-lifecycle-${++n}`,...c},rt);state=o.state;return o.result;},tick(){const o=advanceLocalClock(state,rt);state=o.state;return o;}};}
const app=h=>h.state.applications.find(a=>a.id===A);
const final=(h,x={})=>h.run({actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-INDEPENDENT-FINAL',externalEventId:'SYN-INDEPENDENT-FINAL-EVENT',summary:'Payer confirmed final in-network participation.',sourceSummary:'PRIVATE_FINAL_SOURCE',effectiveAt:'2026-10-28T11:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false,...x});
const contact=(h,x={})=>h.run({actorId:S,type:'payer.followup.record',applicationId:A,occurredAt:NOW,channel:'phone',reference:'SYN-INDEPENDENT-CALL',externalEventId:'SYN-INDEPENDENT-CALL-EVENT',summary:'Payer review completed with a case reference.',sourceSummary:'PRIVATE_SOURCE',nextAction:'PRIVATE_NEXT_ACTION',nextFollowupAt:'2026-11-11T15:16:17.000Z',internalNote:'PRIVATE_INTERNAL_NOTE',...x});
test('PL1 allowed matching proof reuse must also satisfy the client-facing written-proof requirement',()=>{
 const h=harness(),result=final(h),o=h.state.payer.outcomes.find(o=>o.id===result.outcomeId);
 h.run({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:o.id,versionId:'version-license-1',matching:true,confirmedApplicationId:A,confirmedEffectiveAt:o.effectiveAt,occurredAt:NOW});
 assert.equal(o.writtenProofPending,true,'Old in-memory outcome reference is immutable across command snapshots');
 const current=h.state.payer.outcomes.find(x=>x.id===o.id);assert.equal(current.writtenProofPending,false);assert.equal(h.state.tasks.find(t=>t.id===current.taskId).status,'complete');
 const requirement=view(h.state,C).requirements.find(r=>r.id===current.proofRequirementId);
 assert.equal(requirement.status,'approved','Client still asked for written proof after the matching evidence was accepted and the task closed');
});
for(const [name,change] of [['conditionsSatisfied',{conditionsSatisfied:false}],['contradictoryHold',{contradictoryHold:true}],['finalConfirmation',{finalConfirmation:false}],['writtenProofRequested',{writtenProofRequested:false}]])test(`PL2 same real outcome with changed ${name} must fail closed`,()=>{
 const h=harness();final(h);const before=structuredClone(h.state);assert.throws(()=>final(h,change),e=>e.code==='SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});
test('PL2 same real denial cannot silently acknowledge a changed reason',()=>{
 const h=harness();final(h,{status:'Denied',reason:'SYNTHETIC original evidenced denial reason'});const before=structuredClone(h.state);assert.throws(()=>final(h,{status:'Denied',reason:'SYNTHETIC contradictory changed denial reason'}),e=>e.code==='SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});
test('PL3 late historical routine payer status must not replace a newer actual status',()=>{
 const h=harness();h.run({actorId:S,type:'payer.status',applicationId:A,status:'Committee Review',occurredAt:NOW,reference:'SYN-CURRENT-COMMITTEE',sourceSummary:'SYNTHETIC newer actual committee update'});
 h.run({actorId:S,type:'payer.status',applicationId:A,status:'In Review',occurredAt:'2026-10-27T12:40:00Z',reference:'SYN-OLDER-IN-REVIEW',sourceSummary:'SYNTHETIC historical update entered late'});
 assert.equal(app(h).status,'Committee Review','Entering older evidence replaced the newer current payer state');
});
test('Control: genuine future final phone confirmation activates once, keeps written proof pending and leaves siblings alone',()=>{
 const h=harness(),other=structuredClone(h.state.applications.find(a=>a.id===B));final(h,{effectiveAt:'2026-10-29T12:40:00Z'});assert.equal(app(h).status,'Approved');h.time('2026-10-29T12:40:00Z');assert.equal(h.tick().changed,true);assert.equal(h.tick().changed,false);assert.equal(app(h).status,'Active in Network');assert.equal(h.state.payer.outcomes[0].writtenProofPending,true);assert.deepEqual(h.state.applications.find(a=>a.id===B),other);assert.equal(h.state.events.filter(e=>e.type==='payer.activated').length,1);assert.equal(h.state.events.filter(e=>e.credit==='submission').length,0);
});
test('Control: client sees actual summary/reference but no source, raw note, next action or future follow-up date',()=>{
 const h=harness();contact(h);const client=JSON.stringify(view(h.state,C));for(const secret of ['PRIVATE_SOURCE','PRIVATE_INTERNAL_NOTE','PRIVATE_NEXT_ACTION','2026-11-11T15:16:17.000Z'])assert(!client.includes(secret));assert(client.includes('SYN-INDEPENDENT-CALL'));assert(client.includes(NOW));const staff=JSON.stringify(view(h.state,S));assert(staff.includes('PRIVATE_INTERNAL_NOTE'));
});
test('Control: proof snapshot does not change when its source version is invalidated and replaced',()=>{
 const h=harness();contact(h,{reference:null,versionId:'version-license-1',channel:'portal'});const snap=structuredClone(h.state.payer.followups[0].proofSnapshot);
 h.run({actorId:S,type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'SYNTHETIC future correction'});
 const r=h.run({actorId:C,type:'upload',requirementId:'req-license',source:'portal',fileName:'synthetic-new-license.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC new evidence'});h.run({actorId:S,type:'review',requirementId:'req-license',versionId:r.versionId,decision:'approved'});assert.deepEqual(h.state.payer.followups[0].proofSnapshot,snap);
});
test('Control: client and unassigned staff payer writes fail without state changes',()=>{
 for(const actorId of [C,'staff-noah']){const h=harness(),before=structuredClone(h.state);assert.throws(()=>final(h,{actorId,role:'admin'}),e=>e.code==='FORBIDDEN');assert.deepEqual(h.state,before);}
});
test('Control: identical outcome facts across new operation keys do not duplicate outcome/contact/activation/notice credit',()=>{
 const h=harness(),first=final(h),second=final(h);assert.equal(first.outcomeId,second.outcomeId);assert.equal(h.state.payer.outcomes.length,1);assert.equal(h.state.payer.followups.length,1);assert.equal(h.state.events.filter(e=>e.type==='payer.activated').length,1);assert.equal(h.state.notices.filter(n=>n.kind==='outcome').length,1);
});
test('PL1 corrected final effective date cannot reuse an old approved written-proof gate as current completion',()=>{
 const h=harness(),first=final(h,{effectiveAt:'2026-10-29T12:40:00Z'}),old=h.state.payer.outcomes.find(o=>o.id===first.outcomeId);
 h.run({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:old.id,versionId:'version-license-1',matching:true,confirmedApplicationId:A,confirmedEffectiveAt:old.effectiveAt,occurredAt:NOW});
 assert.equal(view(h.state,C).requirements.find(r=>r.id===old.proofRequirementId).status,'approved');
 h.time('2026-10-28T13:40:00.000Z');const corrected=final(h,{occurredAt:'2026-10-28T13:40:00Z',effectiveAt:'2026-10-30T12:40:00Z',reference:'SYN-INDEPENDENT-CORRECTION',externalEventId:'SYN-INDEPENDENT-CORRECTION-EVENT',summary:'Payer corrected the future final effective instant.'}),current=h.state.payer.outcomes.find(o=>o.id===corrected.outcomeId);
 assert.equal(current.writtenProofPending,true);assert.equal(h.state.tasks.find(t=>t.id===current.taskId).status,'open');assert.equal(h.state.payer.evidence.filter(e=>e.outcomeId===current.id).length,0);
 const requirement=view(h.state,C).requirements.find(r=>r.id===current.proofRequirementId);assert.notEqual(requirement.status,'approved','Superseded written proof still marks the current corrected-outcome requirement approved');
});
