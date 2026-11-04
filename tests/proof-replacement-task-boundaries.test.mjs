import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {FileStore} from '../server/store.mjs';
import {syntheticLifecycleSeed} from '../build/domain/lifecycle-seed.js';
const NOW='2026-10-28T12:40:00.000Z',A='app-avery-united',S='staff-maya',C='client-avery';
function fixture(t){let n=0;const dir=mkdtempSync(join(tmpdir(),'proof-task-boundary-')),path=join(dir,'state.json'),clock={now:()=>NOW,digest:v=>createHash('sha256').update(v).digest('hex')};const f={path,store:new FileStore(path,clock,{seed:syntheticLifecycleSeed})};f.run=c=>f.store.command({key:`proof-boundary-${++n}`,...c});f.restart=()=>{f.store.close();f.store=new FileStore(path,clock,{seed:syntheticLifecycleSeed});};t.after(()=>{f.store.close();rmSync(dir,{recursive:true,force:true});});return f;}
function reviewed(f,r,content){const u=f.run({actorId:C,type:'upload',requirementId:r,source:'portal',fileName:'synthetic-proof-task.txt',receivedAt:NOW,syntheticContent:content}).result;f.run({actorId:S,type:'review',requirementId:r,versionId:u.versionId,decision:'approved'});return u.versionId;}
function attach(o,v){return {actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:o.id,versionId:v,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:o.effectiveAt,occurredAt:NOW};}
function replacement(t){const f=fixture(t);f.run({actorId:S,type:'payer.outcome',applicationId:A,occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-PROOF-TASK',externalEventId:'SYN-PROOF-TASK-EVENT',summary:'Payer confirmed future participation.',sourceSummary:'SYNTHETIC source',effectiveAt:'2026-10-29T12:40:00Z',finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false});const o=f.store.state.payer.outcomes[0],r=o.proofRequirementId,v=reviewed(f,r,'SYNTHETIC first proof');f.run(attach(o,v));const oldTask=structuredClone(f.store.state.tasks.find(x=>x.id===o.taskId)),oldEvidence=structuredClone(f.store.state.payer.evidence[0]);f.run({actorId:S,type:'prerequisite.invalidate',requirementId:r,versionId:v,reason:'SYNTHETIC invalid proof for future reliance'});const replacement=reviewed(f,r,'SYNTHETIC replacement proof');return {...f,original:f,oldTask,oldEvidence,r,replacement,command:attach(o,replacement)};}
test('replacement completion persists its current pointers, historical actor and unrelated open work across restart and retries',t=>{
 const f=replacement(t),s=()=>f.original.store.state,r=()=>s().requirements.find(x=>x.id===f.r),taskId=r().taskId;
 const unrelated=structuredClone(s().tasks.filter(x=>x.id!==taskId&&x.id!==f.oldTask.id));f.original.restart();
 const command={...f.command,actorId:'supervisor-jules',key:'replacement-durable-completion'};f.original.run(command);f.original.restart();
 const task=s().tasks.find(x=>x.id===taskId),o=s().payer.outcomes[0];assert.equal(o.taskId,taskId);assert.equal(r().taskId,taskId);assert.equal(task.status,'complete');assert.equal(task.completedBy,'supervisor-jules');assert.equal(task.sourceOutcomeId,o.id);assert.equal(task.applicationId,A);
 assert.deepEqual(s().tasks.find(x=>x.id===f.oldTask.id),f.oldTask);assert.deepEqual(s().payer.evidence[0],f.oldEvidence);assert.deepEqual(s().tasks.filter(x=>x.id!==taskId&&x.id!==f.oldTask.id),unrelated);
 assert.equal(s().payer.evidence.length,2);assert.equal(f.original.store.view(C).requirements.find(x=>x.id===f.r).proofState,'matched-current');
 const events=structuredClone(s().events),tasks=structuredClone(s().tasks);assert.equal(f.original.run(command).replayed,true);f.original.run({...command,key:'replacement-cross-key-confirmation'});assert.deepEqual(s().tasks,tasks);assert.deepEqual(s().events,events);assert.equal(s().payer.evidence.length,2);
});
for(const [name,corrupt] of [
 ['wrong requirement task',s=>{const r=s.requirements.find(x=>x.purpose==='written-proof');r.taskId=s.tasks.find(x=>x.requirementId==='req-w9').id;}],
 ['wrong application',s=>{const r=s.requirements.find(x=>x.purpose==='written-proof');s.tasks.find(x=>x.id===r.taskId).applicationId='app-jordan-aetna';}],
 ['wrong source outcome',s=>{const r=s.requirements.find(x=>x.purpose==='written-proof');s.tasks.find(x=>x.id===r.taskId).sourceOutcomeId='outcome-unrelated';}],
 ['wrong task kind',s=>{const r=s.requirements.find(x=>x.purpose==='written-proof');s.tasks.find(x=>x.id===r.taskId).kind='support';}],
 ['wrong practice',s=>{const r=s.requirements.find(x=>x.purpose==='written-proof');s.tasks.find(x=>x.id===r.taskId).practiceId='p2';}],
 ['wrong current requirement outcome',s=>{s.requirements.find(x=>x.purpose==='written-proof').proofOutcomeId='outcome-unrelated';}]
])test(`replacement refuses ${name} without closing unrelated work or saving evidence`,t=>{const f=replacement(t);corrupt(f.original.store.state);const before=structuredClone(f.original.store.state),disk=readFileSync(f.path,'utf8');assert.throws(()=>f.original.run(f.command),e=>e.code==='PROOF_TASK_CONTEXT_REQUIRED');assert.deepEqual(f.original.store.state,before);assert.equal(readFileSync(f.path,'utf8'),disk);});
test('replacement evidence and task completion roll back together on audit persistence failure, then explicit retry completes once',t=>{
 const f=replacement(t),store=f.original.store,command={...f.command,key:'replacement-audit-failure'},before=structuredClone(store.state),disk=readFileSync(f.path,'utf8');store.beforeCommit=()=>{throw new Error('SYNTHETIC commit failure');};assert.throws(()=>f.original.run(command));assert.deepEqual(store.state,before);assert.equal(readFileSync(f.path,'utf8'),disk);assert.equal(store.recover(S,command.key).state,'unknown');
 store.beforeCommit=undefined;f.original.restart();f.original.run(command);const current=f.original.store.state,req=current.requirements.find(x=>x.id===f.r);assert.equal(current.tasks.find(x=>x.id===req.taskId).status,'complete');assert.equal(current.payer.evidence.length,2);assert.deepEqual(current.tasks.find(x=>x.id===f.oldTask.id),f.oldTask);assert.equal(current.events.filter(x=>x.type==='payer.written-confirmation-received').length,2);
});
