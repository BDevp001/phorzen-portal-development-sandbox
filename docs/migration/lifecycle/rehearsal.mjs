/** Fixed synthetic lifecycle mapping rehearsal. No importer or domain execution. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
if (process.argv.length > 2) throw new Error('Only the fixed adjacent synthetic fixture is supported.');
const contract=JSON.parse(readFileSync(new URL('./contract.json',import.meta.url),'utf8'));
const fixture=JSON.parse(readFileSync(new URL('./cases.json',import.meta.url),'utf8'));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const before=digest(fixture), envelope=structuredClone(fixture.legacyEnvelope), passed=[];
const check=(name,fn)=>{fn();passed.push(name);};
check('Real import, delivery and deferred distribution remain disabled',()=>{
  assert.equal(contract.mode,'synthetic-rehearsal-only');assert.equal(fixture.synthetic,true);
  assert.equal(contract.realImportEnabled,false);assert.equal(contract.outboundEffectsEnabled,false);
  assert.deepEqual(contract.defaultFlags,{realImport:false,delivery:false,taskDistribution:false,automaticExpiry:false});
  assert.deepEqual(contract.legacyInitializationEffects,[]);
});
check('Exact source fields, original date and independent participation are preserved',()=>{
  assert.deepEqual(envelope,fixture.legacyEnvelope);
  for(const app of envelope.applications)for(const field of contract.preservedLegacyFields)assert(field in app,`${app.id} lacks ${field}`);
  assert.equal(envelope.applications[0].submitted_at,'2026-06-04T10:30:00.000Z');
  assert.equal(envelope.applications[0].submission_proof_document_id,null);
  assert.equal(envelope.applications[0].network_participation,'in_network');
  assert.equal(envelope.applications[1].status,'Pending');assert.equal(envelope.applications[1].network_participation,null);
});
check('Unknown legacy status/date remain exact and history is not fabricated',()=>{
  const unknown=envelope.applications[2];assert.equal(unknown.status,' Legacy Custom State ');
  assert.equal(unknown.submitted_at,null);assert.equal(unknown.plan_id,null);
  assert.deepEqual(envelope.historicalTotals,{firstSubmissions:7,fullResubmissions:2,denials:1,verification:'legacy-as-stored'});
});
check('Same payer applications retain separate authoritative scope identities',()=>{
  assert.equal(new Set(envelope.applications.map(a=>a.id)).size,3);
  assert.equal(new Set(envelope.applications.map(a=>a.insurance_id)).size,1);
  assert.notEqual(envelope.applications[0].provider_id,envelope.applications[1].provider_id);
  assert.notEqual(envelope.applications[0].plan_id,envelope.applications[1].plan_id);
});
check('Sent version snapshot retains original version, context and digest',()=>{
  assert.deepEqual(envelope.historicSentVersions[0],{id:'synthetic-sent-v1',applicationId:'synthetic-app-a',versionId:'synthetic-document-v1',originRequirementId:'synthetic-req-original',contextAtSend:'synthetic-req-original',digest:'synthetic-digest-v1',sentAt:'2026-06-04T10:30:00.000Z'});
});
check('Phone proof and later matching letter coexist without reset or second outcome alert',()=>{
  const episode=fixture.prospectiveEpisode, after=episode.expectedAfterMatchingLetter;
  assert.notEqual(episode.finalPhone.occurredAt,episode.finalPhone.recordedAt);
  assert.equal(episode.evidence.length,3);assert.equal(after.evidenceCount,3);
  assert.equal(episode.evidence[1].reference,episode.finalPhone.reference);
  assert.equal(episode.evidence[2].effectiveAt,episode.finalPhone.effectiveAt);
  assert.equal(after.submittedAt,episode.submittedAt);assert.equal(after.networkParticipation,episode.networkParticipation);
  assert.equal(after.firstSubmissionCount,1);assert.equal(after.fullResubmissionCount,0);
  assert.equal(after.approvalAlertCount,1);assert.equal(after.newContactCreditFromLetter,0);
});
check('Exact-event dedup and quiet written-match prerequisites are explicit',()=>{
  assert.deepEqual(contract.samePayerOutcomeIdentityRequires,['same_real_payer_event','same_authoritative_application_scope','same_actual_date','same_evidence_identity']);
  assert(contract.writtenMatchRequires.includes('normally_reviewed_exact_evidence'));
  assert(contract.writtenMatchRequires.includes('no_contradiction'));
  assert(contract.activationRequires.includes('no_contradictory_hold'));
  assert(contract.forbiddenInferences.includes('missing_event_implies_first_ever'));
});
check('Fourteen required lifecycle scenarios are present and fixture remains untouched',()=>{
  assert.equal(fixture.cases.length,14);assert.equal(new Set(fixture.cases.map(c=>c.id)).size,14);
  assert(contract.approvedDecisionIds.includes('D-149'));
  assert.equal(digest(fixture),before);
});
console.log(JSON.stringify({ok:true,checks:passed.length,passed,sourceEnvelopeHash:digest(envelope),realImportEnabled:false,outboundEffects:[],limits:'Fixed synthetic contract/fixture checks only. No lifecycle domain integration, importer, database, external send, migration or first-slice QA evidence changed.'},null,2));
