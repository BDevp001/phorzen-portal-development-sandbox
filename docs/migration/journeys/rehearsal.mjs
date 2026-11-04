/** Fixed synthetic read-only presentation-contract rehearsal. No import or domain writer. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
if(process.argv.length>2)throw new Error('Arbitrary import inputs are disabled; only the adjacent fixed synthetic fixture is supported.');
const schema=JSON.parse(readFileSync(new URL('./workspace.schema.json',import.meta.url),'utf8'));
const fixture=JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url),'utf8'));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),before=hash(fixture),passed=[];
// Bounded validator for the schema vocabulary used in this fixed contract.
function validate(rule,value,path='$'){
  if('const'in rule)assert.deepEqual(value,rule.const,`${path} const`);
  if(rule.enum)assert(rule.enum.includes(value),`${path} enum`);
  if(rule.type==='object'){
    assert(value!==null&&typeof value==='object'&&!Array.isArray(value),`${path} object`);
    for(const key of rule.required??[])assert(key in value,`${path}.${key} required`);
    if(rule.additionalProperties===false)for(const key of Object.keys(value))assert(key in (rule.properties??{}),`${path}.${key} unknown`);
    for(const [key,child] of Object.entries(rule.properties??{}))if(key in value)validate(child,value[key],`${path}.${key}`);
  }
  if(rule.type==='array'){
    assert(Array.isArray(value),`${path} array`);if(rule.minItems!==undefined)assert(value.length>=rule.minItems,`${path} minItems`);if(rule.maxItems!==undefined)assert(value.length<=rule.maxItems,`${path} maxItems`);if(rule.uniqueItems)assert.equal(new Set(value.map(v=>JSON.stringify(v))).size,value.length,`${path} unique`);for(const [i,item] of value.entries())if(rule.items)validate(rule.items,item,`${path}[${i}]`);
  }
  if(rule.type==='string'){assert.equal(typeof value,'string',`${path} string`);if(rule.minLength)assert(value.length>=rule.minLength,`${path} minLength`);}
}
const check=(name,fn)=>{fn();passed.push(name);};
check('Versioned synthetic workspace example matches its bounded schema',()=>{assert.equal(fixture.synthetic,true);validate(schema,fixture.presentationExample);});
check('Presentation contract does not enable imports, real delivery or policy defaults',()=>{assert.equal(fixture.boundaries.actualImportEnabled,false);assert.equal(fixture.boundaries.outboundDeliveryEnabled,false);assert.equal(fixture.boundaries.futureTaskDistribution,false);assert.deepEqual(fixture.boundaries.newPolicyDefaults,[]);assert.equal(fixture.presentationExample.environment.realAuthentication,false);});
check('Rendering has no event or receipt effect',()=>{assert.equal(fixture.boundaries.presentationReadCreatesEvents,false);assert.equal(fixture.boundaries.presentationReadCreatesReceipts,false);});
check('Matching display names retain distinct authoritative practice identities',()=>{const [a,b]=fixture.sourceEnvelope.practices;assert.equal(a.name,b.name);assert.notEqual(a.id,b.id);assert.notEqual(a.clientId,b.clientId);assert.notEqual(a.ownerId,b.ownerId);assert.deepEqual(fixture.presentationExample.authorizedPracticeChoices.map(p=>p.id),[a.id]);});
check('Unknown legacy status/time/participation remain unconverted source observations',()=>{const app=fixture.sourceEnvelope.applications[0];assert.equal(app.status,' Legacy Custom State ');assert.equal(app.submittedAt,null);assert.equal(app.networkParticipation,null);assert.equal(fixture.sourceEnvelope.historicalEvents[0].occurredAt,null);});
check('Historical actor, totals and deadlines are preserved without recrediting',()=>{assert.deepEqual(fixture.sourceEnvelope.historicalTotals,{submissions:7,reviews:2,actorId:'synthetic-staff-a',verification:'legacy-as-stored'});assert.equal(fixture.sourceEnvelope.tasks[0].completedBy,'synthetic-staff-a');assert.equal(fixture.sourceEnvelope.tasks[0].dueAt,'2026-08-11T09:00:00.000Z');});
check('Action descriptors name only exact known local requirements and safe typed fields',()=>{for(const a of fixture.presentationExample.actions){assert(fixture.sourceEnvelope.requirements.some(r=>r.id===a.requirementId));assert.equal(a.targetId,a.requirementId);assert(!('url'in a));assert(!('token'in a));}});
check('Five unresolved gates and twelve scenarios remain explicit; fixture read is lossless',()=>{assert.deepEqual(fixture.boundaries.unresolvedGates,['N02','O03','Q06','R06','credential reveal']);assert.equal(fixture.cases.length,12);assert.equal(new Set(fixture.cases).size,12);assert.equal(hash(fixture),before);});
console.log(JSON.stringify({ok:true,checks:passed.length,passed,sourceEnvelopeHash:hash(fixture.sourceEnvelope),realImportEnabled:false,generatedEvents:[],generatedTasks:[],generatedCredit:[],outboundEffects:[],limits:'Fixed synthetic schema/fixture rehearsal only. No data copied, imported, backfilled, reattributed or sent. Runtime contract and HTTP tests are separate.'},null,2));
