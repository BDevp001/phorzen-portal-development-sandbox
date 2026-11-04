import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {FileStore} from '../server/store.mjs';
import {syntheticLifecycleSeed} from '../build/domain/lifecycle-seed.js';
const NOW='2026-10-28T12:40:00.000Z',A='app-avery-united',S='staff-maya',C='client-avery';
function fixture(t){let now=NOW,n=0;const dir=mkdtempSync(join(tmpdir(),'lifecycle-remediation-extra-')),path=join(dir,'state.json'),clock={now:()=>now,digest:v=>createHash('sha256').update(v).digest('hex')},f={store:new FileStore(path,clock,{seed:syntheticLifecycleSeed}),time:v=>now=v};f.run=c=>f.store.command({key:`independent-extra-${++n}`,...c});f.restart=()=>{f.store.close();f.store=new FileStore(path,clock,{seed:syntheticLifecycleSeed});};t.after(()=>{f.store.close();rmSync(dir,{recursive:true,force:true});});return f;}
const base={actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-EXTRA-FINAL',externalEventId:'SYN-EXTRA-FINAL-EVENT',summary:'Payer confirmed final participation.',sourceSummary:'PRIVATE_EXTRA_SOURCE',effectiveAt:'2026-10-29T12:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false};
function attach(f,o,versionId='version-license-1',at=NOW){return f.run({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:o.id,versionId,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:o.effectiveAt,occurredAt:at});}
function reviewed(f,r,content){const up=f.run({actorId:C,type:'upload',requirementId:r,source:'portal',fileName:'synthetic-extra-letter.txt',receivedAt:NOW,syntheticContent:content}).result;f.run({actorId:S,type:'review',requirementId:r,versionId:up.versionId,decision:'approved'});return up;}
test('PL2 complete normalized source facts survive restart and protect cross-key conflicts',t=>{
 const f=fixture(t),first=f.run(base).result;f.restart();const events=structuredClone(f.store.state.events);const same=f.run({...base,occurredAt:'2026-10-28T17:40:00+05:00'});assert.equal(same.result.outcomeId,first.outcomeId);assert.deepEqual(f.store.state.events,events);const before=structuredClone(f.store.state);assert.throws(()=>f.run({...base,contradictoryHold:true}),e=>e.code==='SOURCE_EVENT_CONFLICT');assert.deepEqual(f.store.state,before);
});
test('PL2 legacy outcome confirms exact persisted operation but cannot guess cross-key source flags',t=>{
 const f=fixture(t),command={...base,key:'legacy-exact-outcome-key'};f.run(command);delete f.store.state.payer.outcomes[0].sourceFacts;f.store.persist(f.store.state);f.restart();const before=structuredClone(f.store.state);assert.equal(f.run(command).replayed,true);assert.deepEqual(f.store.state,before);assert.throws(()=>f.run(base),e=>e.code==='SOURCE_EVENT_CONTEXT_REQUIRED');assert.deepEqual(f.store.state,before);
});
test('PL1 corrected proof is pending across restart and fresh explicit matching reuse closes current gate',t=>{
 const f=fixture(t);f.run(base);const old=structuredClone(f.store.state.payer.outcomes[0]);attach(f,old);const oldEvidence=structuredClone(f.store.state.payer.evidence[0]);f.time('2026-10-28T13:40:00.000Z');f.run({...base,occurredAt:'2026-10-28T13:40:00Z',effectiveAt:'2026-10-30T12:40:00Z',reference:'SYN-EXTRA-CORRECTED',externalEventId:'SYN-EXTRA-CORRECTED-EVENT'});f.restart();const current=f.store.state.payer.outcomes.at(-1),req=()=>f.store.view(C).requirements.find(r=>r.id===current.proofRequirementId);assert.notEqual(req().status,'approved');assert.equal(req().proofState,'pending-current-match');attach(f,current,'version-license-1','2026-10-28T13:40:00Z');f.restart();assert.equal(req().status,'approved');assert.equal(req().proofState,'matched-current');assert.deepEqual(f.store.state.payer.evidence[0],oldEvidence);assert.equal(f.store.state.payer.evidence.length,2);
});
test('PL3 historical statuses preserve chronology and tie protection across restart',t=>{
 const f=fixture(t),s={actorId:S,type:'payer.status',applicationId:A,sourceSummary:'PRIVATE_STATUS_SOURCE'};f.run({...s,status:'Committee Review',occurredAt:NOW,reference:'SYN-EXTRA-CURRENT'});f.run({...s,status:'In Review',occurredAt:'2026-10-28T11:00:00Z',reference:'SYN-EXTRA-HISTORICAL'});f.restart();f.run({...s,status:'Dependent On',occurredAt:'2026-10-28T11:30:00Z',reference:'SYN-EXTRA-INTERVENING'});assert.equal(f.store.state.applications.find(a=>a.id===A).status,'Committee Review');const before=structuredClone(f.store.state);assert.throws(()=>f.run({...s,status:'Panel Closed',occurredAt:'2026-10-28T11:00:00Z',reference:'SYN-EXTRA-TIE'}),e=>e.code==='STATUS_ORDER_CONFLICT');assert.deepEqual(f.store.state,before);
});
test('PL1 replacing invalidated matched proof closes the newly created current proof task after acceptance',t=>{
 const f=fixture(t);f.run(base);const o=f.store.state.payer.outcomes[0],r=o.proofRequirementId,first=reviewed(f,r,'SYNTHETIC original written confirmation');attach(f,o,first.versionId);const oldTask=o.taskId;assert.equal(f.store.state.tasks.find(t=>t.id===oldTask).status,'complete');
 f.run({actorId:S,type:'prerequisite.invalidate',requirementId:r,versionId:first.versionId,reason:'SYNTHETIC current written proof invalid for future reliance'});
 const replacement=reviewed(f,r,'SYNTHETIC replacement matching written confirmation');const currentTask=f.store.state.requirements.find(x=>x.id===r).taskId;assert.notEqual(currentTask,oldTask);attach(f,f.store.state.payer.outcomes[0],replacement.versionId);
 assert.equal(f.store.view(C).requirements.find(x=>x.id===r).status,'approved');assert.equal(f.store.state.tasks.filter(t=>t.requirementId===r&&t.status==='open').length,0,'Accepted current proof left the replacement written-proof task open');
});
