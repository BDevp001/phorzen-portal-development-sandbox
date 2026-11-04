/** Fixed synthetic, read-only mapping inspection. Not an importer or live validator. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
if(process.argv.length>2)throw new Error('Arbitrary import inputs are disabled. Only the fixed adjacent synthetic fixture is supported.');
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const contract=read('./contract.json'),cases=read('./cases.json'),fixture=read('./fixture.json');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const before=hash(fixture),preserved=structuredClone(fixture.sourceEnvelope),passed=[];
const check=(name,fn)=>{fn();passed.push(name);};
const linkIssues=preserved.actionLinks.flatMap(link=>{
  const thread=preserved.threads.find(t=>t.id===link.threadId);
  const targets=link.targetType==='requirement'?preserved.requirements:link.targetType==='task'?preserved.tasks:[];
  const target=targets.find(t=>t.id===link.targetId);
  return !thread||!target||thread.practiceId!==link.practiceId||target.practiceId!==thread.practiceId?[{linkId:link.id,issue:'unverified-or-cross-practice-target',action:'report-only'}]:[];
});
check('Fixed fixture is explicitly synthetic and imports, delivery and deferred defaults remain disabled',()=>{
  assert.equal(fixture.synthetic,true);assert.equal(cases.synthetic,true);assert.equal(contract.realImportEnabled,false);assert.equal(contract.outboundDeliveryEnabled,false);
  assert.deepEqual(contract.defaultFlags,{futureTaskDistribution:false,maintenance:false,realImport:false,outboundDelivery:false,documentExpiryAutomation:false});
});
check('Source envelope, stable IDs and original enrollment values remain unchanged',()=>{
  assert.deepEqual(preserved,fixture.sourceEnvelope);assert.equal(hash(preserved),hash(fixture.sourceEnvelope));
  assert.equal(preserved.applications[0].submittedAt,'2026-06-04T10:30:00.000Z');assert.equal(preserved.applications[0].status,'Active in Network');assert.equal(preserved.applications[0].networkParticipation,'in_network');
});
check('Historical completion actor and credits are preserved without incoming-owner inflation',()=>{
  assert.equal(preserved.tasks[2].completedBy,'synthetic-staff-original');assert.equal(preserved.tasks[2].completedAt,'2026-08-11T09:00:00.000Z');
  assert.deepEqual(preserved.historicCredits['synthetic-staff-original'],{review:7,followup:2,submission:1});assert.deepEqual(preserved.historicCredits['synthetic-staff-other'],{review:0,followup:0,submission:0});
});
check('Open responsibility deadlines and waiting support state are not rewritten by mapping',()=>{
  assert.equal(preserved.tasks[0].dueAt,'2026-11-02T09:00:00.000Z');assert.equal(preserved.tasks[1].dueAt,'2026-11-03T09:00:00.000Z');assert.equal(preserved.threads[0].status,'waiting-on-client');assert.equal(preserved.threads[0].cycle,1);
});
check('Invalid linked scope is reported without deleting or silently repairing original link',()=>{
  assert.deepEqual(linkIssues,[{linkId:'synthetic-link-cross-scope',issue:'unverified-or-cross-practice-target',action:'report-only'}]);assert.equal(preserved.actionLinks.length,2);assert.equal(preserved.actionLinks[1].targetId,'synthetic-requirement-b');
});
check('Unknown renewal timing stays unknown with no invented annual interval or staff task',()=>{
  const renewal=preserved.renewalObservations[0];assert.equal(renewal.sourceAt,null);assert.equal(renewal.cycleMonths,null);assert.equal(renewal.dueAt,null);assert.equal(renewal.taskId,null);assert.equal(renewal.dateBasis,'unknown');assert(preserved.practices.every(p=>p.maintenanceEnabled===false));
});
check('Unresolved policy gates and legacy ambiguity remain explicit and undecided',()=>{
  assert.equal(contract.unresolvedGates.length,5);for(const prefix of ['N02','O03','Q06','R06'])assert(contract.unresolvedGates.some(g=>g.startsWith(prefix)));assert(contract.unresolvedGates.includes('credential reveal'));
  assert.equal(preserved.ambiguousLegacyScope.applicationId,null);assert.equal(preserved.ambiguousLegacyScope.resolution,null);
});
check('Typed action kinds and nine acceptance groups are complete; inspection mutates no fixture',()=>{
  assert.deepEqual(contract.newActionTypes,['requirement','task']);assert.equal(cases.cases.length,9);assert.equal(new Set(cases.cases.map(c=>c.id)).size,9);assert.equal(hash(fixture),before);
});
console.log(JSON.stringify({ok:true,checks:passed.length,passed,sourceEnvelopeHash:hash(preserved),linkIssues,realImportEnabled:false,generatedTasks:[],generatedCredit:[],outboundEffects:[],limits:'Read-only fixed synthetic mapping inspection only. No actual data copied, imported, repaired, reassigned or sent. Domain/server behavior is tested separately.'},null,2));
