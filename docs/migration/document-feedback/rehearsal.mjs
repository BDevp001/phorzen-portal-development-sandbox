// Fixed, offline inspection only. No importer, state writer or notification sink.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
if(process.argv.length>2)throw Error('Arbitrary import input is disabled.');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const fixture=read('./fixture.json'),schema=read('./feed.schema.json');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),before=hash(fixture),passed=[];
const check=(name,fn)=>{fn();passed.push(name);};
const aliases=fixture.sourceEnvelope.events.flatMap(e=>e.type==='document.received'?[{id:e.id,type:'DocumentReceived',sourceEventId:e.id}]:e.type==='document.reviewed'&&e.decision==='approved'?[{id:e.id,type:'StaffDocumentApproved',sourceEventId:e.id}]:[]);
check('Only fixed synthetic evidence inspected; import and delivery remain disabled',()=>{assert.equal(fixture.synthetic,true);assert.equal(fixture.realImportEnabled,false);assert.equal(fixture.outboundDeliveryEnabled,false);});
check('Canonical source identity reused without creating a second domain event',()=>{assert.equal(aliases.length,2);assert(aliases.every(a=>a.id===a.sourceEventId));});
check('Receipt and staff approval remain distinct for the same version',()=>{assert.deepEqual(aliases.map(a=>a.type),['DocumentReceived','StaffDocumentApproved']);assert.notEqual(aliases[0].id,aliases[1].id);assert.equal(fixture.sourceEnvelope.events[0].versionId,fixture.sourceEnvelope.events[1].versionId);});
check('Receipt has no staff credit; approval preserves its existing credit',()=>{assert.equal(fixture.sourceEnvelope.events[0].credit,null);assert.equal(fixture.sourceEnvelope.events[1].credit,'review');});
check('Unknown legacy decision/occurrence/actor remains unknown; no invented feedback',()=>{assert(!aliases.some(a=>a.id==='SYN-LEGACY-UNKNOWN'));assert.equal(fixture.sourceEnvelope.events[2].occurredAt,null);assert.deepEqual(fixture.sourceEnvelope.unknownLegacyFields,{submissionAt:null,reviewDecision:null,actor:null});});
check('Occurred-at and recorded-at stay distinct, without timestamp-based identity',()=>{assert.notEqual(fixture.sourceEnvelope.events[0].occurredAt,fixture.sourceEnvelope.events[0].recordedAt);assert.equal(aliases[0].id,'SYN-RECEIPT');});
check('Feed schema allows only scoped public fields and disables delivery/new credit',()=>{assert.equal(schema.additionalProperties,false);assert.equal(schema.properties.events.items.additionalProperties,false);assert.equal(schema.properties.delivery.const,'none');assert.equal(schema.properties.creditSource.const,false);assert(!schema.properties.events.items.properties.actorId);assert(!schema.properties.events.items.properties.details);});
check('Inspection retains the entire original envelope unchanged',()=>{assert.equal(hash(fixture),before);});
console.log(JSON.stringify({ok:true,checks:passed.length,passed,sourceEnvelopeHash:hash(fixture.sourceEnvelope),generatedDomainEvents:[],generatedCredits:[],outboundEffects:[],realImportEnabled:false,limits:'Fixed offline mapping inspection; runtime authorization and persistence tested separately.'},null,2));
